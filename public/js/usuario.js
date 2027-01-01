// js/usuario.js
import { auth } from "../firebase/auth.js";
import { db } from "../firebase/firestore.js";
import { app, emulatorHost, isLocalhost } from "../firebase/app.js";
import { completionPage, syncEmail } from "./accountProfile.js";
import {
  verifyBeforeUpdateEmail,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";
import { trackEvent, trackOperationFailure } from "../firebase/analytics.js";
import { pendingLogout } from "./script.js";
import { nativeRecaptchaErrorMessage } from "./recaptcha.js";

const usuarioNomeInfo = document.getElementById("usuarioNomeInfo");
const nomeUsuario = document.getElementById("nomeUsuario");
const sobrenomeUsuario = document.getElementById("sobrenomeUsuario");
const cursoUsuario = document.getElementById("cursoUsuario");
const mediaMinima = document.getElementById("mediaMinima");
const userForm = document.getElementById("userForm");
const profileMessage = document.getElementById("profileMessage");

const alterarEmailBtn = document.getElementById("alterarEmailBtn");
const alterarSenhaBtn = document.getElementById("alterarSenhaBtn");
const reauthModal = document.getElementById("reauthModal");
const reauthForm = document.getElementById("reauthForm");
const reauthTitle = document.getElementById("reauthTitle");
const reauthMessage = document.getElementById("reauthMessage");
const novoEmailCampo = document.getElementById("novoEmailCampo");
const novoEmailInput = document.getElementById("novoEmail");
const emailAtualUsuario = document.getElementById("emailAtualUsuario");
const emailChangeNotice = document.getElementById("emailChangeNotice");
const senhaAtualInput = document.getElementById("senhaAtual");
const confirmarReauthBtn = document.getElementById("confirmarReauthBtn");
const cancelarReauthBtn = document.getElementById("cancelarReauthBtn");

let acaoSeguranca = null;
let modalOpener = null;
let savedMinimum = null;
let savedProfile = {};
let profileUser = null;
let profileSaving = false;

const CURSOS = {
  eng_civil: "Engenharia Civil",
  eng_computacao: "Engenharia da Computação",
  eng_eletrica: "Engenharia Elétrica",
  eng_mecanica: "Engenharia Mecânica",
  eng_mecatronica: "Engenharia Mecatrônica",
  eng_producao: "Engenharia de Produção",
  eng_quimica: "Engenharia Química",
  eng_agronomica: "Engenharia Agronômica",
  arq_urbanismo: "Arquitetura e Urbanismo",
  tec_jogos: "Tecnologia em Jogos Digitais",
  tec_sistemas: "Análise e Desenvolvimento de Sistemas",
  tec_gestao: "Gestão da Tecnologia da Informação",
  medicina: "Medicina",
  odonto: "Odontologia",
  biomedicina: "Biomedicina",
  psicologia: "Psicologia",
  enfermagem: "Enfermagem",
  med_veterinaria: "Medicina Veterinária"
};

function abrirModalSeguranca(acao) {
  acaoSeguranca = acao;
  modalOpener = document.activeElement;
  senhaAtualInput.value = "";
  novoEmailInput.value = "";
  reauthMessage.textContent = "";
  novoEmailCampo.hidden = acao !== "email";
  reauthTitle.textContent = acao === "email" ? "Alterar e-mail" : "Confirme sua senha";
  confirmarReauthBtn.textContent = acao === "email" ? "Solicitar link" : "Confirmar";
  reauthModal.showModal();
  (acao === "email" ? novoEmailInput : senhaAtualInput).focus();
}

function fecharModalSeguranca() {
  if (reauthModal.open) reauthModal.close();
  acaoSeguranca = null;
}

reauthModal.addEventListener("close", () => {
  senhaAtualInput.value = "";
  novoEmailInput.value = "";
  acaoSeguranca = null;
  modalOpener?.focus();
  modalOpener = null;
});

reauthModal.addEventListener("cancel", event => {
  if (acaoSeguranca === "email" && confirmarReauthBtn.disabled) event.preventDefault();
});

function mostrarStatusPerfil(texto, erro = false) {
  profileMessage.textContent = texto;
  profileMessage.dataset.state = erro ? "error" : "success";
}

async function reautenticarUsuario(senha) {
  const user = auth.currentUser;
  if (!user) throw new Error("Usuário não autenticado");

  const credential = EmailAuthProvider.credential(user.email, senha);
  await reauthenticateWithCredential(user, credential);
}

async function carregarDadosUsuario(user) {
  const userRef = doc(db, "usuarios", user.uid);
  const userSnap = await getDoc(userRef);

  if (auth.currentUser !== user) return;
  if (!userSnap.exists()) {
    try {
      await syncEmail({});
      if (auth.currentUser === user) location.replace(completionPage);
    } catch (error) {
      mostrarStatusPerfil(error.code === "functions/permission-denied"
        ? "A exclusão está pendente. Use Excluir conta para continuar."
        : "O perfil está indisponível. Tente novamente mais tarde.", true);
    }
    return;
  }

  const data = userSnap.data();

  usuarioNomeInfo.textContent = data.nome ?? "";
  nomeUsuario.value = data.nome ?? "";
  sobrenomeUsuario.value = data.sobrenome ?? "";
  cursoUsuario.value = data.curso
    ? CURSOS[data.curso] ?? "Curso não definido"
    : "Curso não definido";
  mediaMinima.value = data.mediaMinima ?? "5";
  savedMinimum = Number(data.mediaMinima ?? 5);
  savedProfile = { nome: data.nome, sobrenome: data.sobrenome, mediaMinima: savedMinimum };
  profileUser = user;
}

auth.onAuthStateChanged(async (user) => {
  profileUser = null;
  emailAtualUsuario.textContent = user?.email ?? "";
  if (!user) {
    if (pendingLogout) await pendingLogout;
    window.location.href = "login.html";
    return;
  }

  await carregarDadosUsuario(user);
});

userForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const user = auth.currentUser;
  if (!user || user !== profileUser || profileSaving) return;
  void trackEvent("profile_update_attempt");

  if (!nomeUsuario.value.trim() || !sobrenomeUsuario.value.trim() || !cursoUsuario.value.trim()) {
    mostrarStatusPerfil("Nome, sobrenome e curso são obrigatórios!", true);
    (nomeUsuario.value.trim() ? sobrenomeUsuario : nomeUsuario).focus();
    return;
  }

  if (!mediaMinima.value.trim()) {
    mostrarStatusPerfil("Informe a média mínima", true);
    mediaMinima.focus();
    return;
  }

  const novaMediaMinima = parseFloat(mediaMinima.value);
  if (!Number.isFinite(novaMediaMinima) || novaMediaMinima < 4.76 || novaMediaMinima > 10) {
    mostrarStatusPerfil("A média mínima deve estar entre 4.76 e 10", true);
    mediaMinima.focus();
    return;
  }

  profileSaving = true;
  try {
    const userRef = doc(db, "usuarios", user.uid);
    const payload = {
      nome: nomeUsuario.value.trim(),
      sobrenome: sobrenomeUsuario.value.trim(),
      mediaMinima: Number(novaMediaMinima.toFixed(2))
    };

    const changes = Object.fromEntries(Object.entries(payload).filter(([key, value]) => savedProfile[key] !== value));
    if (Object.keys(changes).length) await setDoc(userRef, changes, { merge: true });
    savedProfile = payload;
    usuarioNomeInfo.textContent = payload.nome;
    void trackEvent("update_profile");
    if (Number.isFinite(savedMinimum) && savedMinimum !== payload.mediaMinima) {
      void trackEvent("minimum_grade_preference_changed");
    }
    savedMinimum = payload.mediaMinima;
    mostrarStatusPerfil("Informações atualizadas com sucesso!");
  } catch (err) {
    console.error("Erro ao atualizar dados:", err);
    trackOperationFailure("update_profile", err);
    mostrarStatusPerfil("Não foi possível atualizar os dados.", true);
  } finally {
    profileSaving = false;
  }
});

alterarEmailBtn?.addEventListener("click", () => {
  abrirModalSeguranca("email");
});

alterarSenhaBtn?.addEventListener("click", () => {
  abrirModalSeguranca("senha");
});

document.getElementById("excluirContaBtn").addEventListener("click", () => {
  if (confirm("Excluir sua conta e todos os seus dados acadêmicos? Essa ação é permanente.")) {
    abrirModalSeguranca("excluir");
  }
});

cancelarReauthBtn?.addEventListener("click", fecharModalSeguranca);

reauthForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (confirmarReauthBtn.disabled) return;
  const senha = senhaAtualInput.value;
  const action = acaoSeguranca;
  const user = auth.currentUser;
  const newEmail = novoEmailInput.value.trim();
  reauthMessage.textContent = "";

  if (action === "email" && (!novoEmailInput.validity.valid || newEmail.toLowerCase() === user?.email?.toLowerCase())) {
    reauthMessage.textContent = "Informe um novo e-mail válido e diferente do atual.";
    novoEmailInput.focus();
    return;
  }

  if (!senha) {
    reauthMessage.textContent = "Informe sua senha atual.";
    senhaAtualInput.focus();
    return;
  }

  confirmarReauthBtn.disabled = true;
  cancelarReauthBtn.disabled = action === "email";
  let reauthenticated = false;
  try {
    if (!user) {
      fecharModalSeguranca();
      return;
    }

    await reautenticarUsuario(senha);
    if (auth.currentUser !== user || acaoSeguranca !== action) return;
    reauthenticated = true;

    if (action === "email") {
      auth.languageCode = "pt-BR";
      await verifyBeforeUpdateEmail(user, newEmail, { url: new URL("/login.html", location.origin).href }).catch(error => {
        if (error.code !== "auth/email-already-in-use") throw error;
      });
      if (auth.currentUser !== user) return;
      const title = document.createElement("strong");
      title.textContent = "Confirme seu novo e-mail";
      const detail = document.createElement("p");
      detail.textContent = "Se o endereço puder ser usado, você receberá um link de confirmação. Seu e-mail atual continua válido até a confirmação. Depois, entre novamente com o novo e-mail. Se o link expirar, solicite outro pelo perfil.";
      emailChangeNotice.replaceChildren(title, detail);
    }

    if (action === "senha") {
      const novaSenha = prompt("Digite sua nova senha:");
      if (!novaSenha) {
        fecharModalSeguranca();
        return;
      }

      if (novaSenha.length < 6) {
        alert("Senha não pode ser vazia e deve ter pelo menos 6 caracteres.");
        return;
      }

      await updatePassword(user, novaSenha);
      alert("Senha atualizada com sucesso!");
    }

    if (action === "excluir") {
      const { projectId } = app.options;
      const base = isLocalhost
        ? `http://${emulatorHost}:5001/${projectId}/southamerica-east1`
        : `https://southamerica-east1-${projectId}.cloudfunctions.net`;
      const token = await user.getIdToken(true);
      const response = await fetch(`${base}/deleteAccount`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        alert(response.status === 409
          ? "A exclusão está em andamento. Tente novamente em instantes."
          : "Não foi possível concluir a exclusão. Entre novamente ou tente mais tarde.");
        return;
      }
      if (auth.currentUser === user) await auth.signOut();
      return;
    }

    fecharModalSeguranca();
  } catch (err) {
    if (action === "email") {
      if (auth.currentUser !== user) return;
      if (["auth/user-token-expired", "auth/invalid-user-token"].includes(err.code)) {
        await auth.signOut();
        return;
      }
      reauthMessage.textContent = nativeRecaptchaErrorMessage(err) ?? (
        err.code === "auth/requires-recent-login" ? "Entre novamente para solicitar a alteração do e-mail."
          : err.code === "auth/too-many-requests" ? "Aguarde alguns minutos antes de tentar novamente."
          : err.code === "auth/invalid-email" ? "Informe um novo e-mail válido."
          : reauthenticated ? "Não foi possível solicitar a confirmação. Revise os dados e tente novamente."
          : "Não foi possível confirmar sua identidade. Confira sua senha e tente novamente."
      );
      return;
    }

    if (err.code === "auth/wrong-password") {
      alert("Senha incorreta");
    } else if (err.code === "auth/requires-recent-login") {
      alert("Faça login novamente por segurança");
    } else if (err.code === "auth/invalid-email") {
      alert("Email inválido");
    } else {
      alert(nativeRecaptchaErrorMessage(err) ?? "Não foi possível concluir a operação. Tente novamente.");
    }
  } finally {
    confirmarReauthBtn.disabled = false;
    cancelarReauthBtn.disabled = false;
  }
});
