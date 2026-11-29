// js/usuario.js
import { auth } from "../firebase/auth.js";
import { db } from "../firebase/firestore.js";
import {
  updateEmail,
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
const senhaAtualInput = document.getElementById("senhaAtual");
const confirmarReauthBtn = document.getElementById("confirmarReauthBtn");
const cancelarReauthBtn = document.getElementById("cancelarReauthBtn");

let acaoSeguranca = null;
let modalOpener = null;
let savedMinimum = null;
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
  reauthModal.showModal();
  senhaAtualInput.focus();
}

function fecharModalSeguranca() {
  if (reauthModal.open) reauthModal.close();
  acaoSeguranca = null;
}

reauthModal.addEventListener("close", () => {
  acaoSeguranca = null;
  modalOpener?.focus();
  modalOpener = null;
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

  if (!userSnap.exists()) return;

  const data = userSnap.data();

  usuarioNomeInfo.textContent = data.nome ?? "";
  nomeUsuario.value = data.nome ?? "";
  sobrenomeUsuario.value = data.sobrenome ?? "";
  cursoUsuario.value = data.curso
    ? CURSOS[data.curso] ?? "Curso não definido"
    : "Curso não definido";
  mediaMinima.value = data.mediaMinima ?? "5";
  savedMinimum = Number(data.mediaMinima ?? 5);
}

auth.onAuthStateChanged(async (user) => {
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
  if (!user || profileSaving) return;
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
  if (novaMediaMinima < 4.76 || novaMediaMinima > 10) {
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

    await setDoc(userRef, payload, { merge: true });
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

cancelarReauthBtn?.addEventListener("click", fecharModalSeguranca);

confirmarReauthBtn?.addEventListener("click", async () => {
  const senha = senhaAtualInput.value;

  if (!senha) {
    alert("Por favor, insira sua senha atual.");
    return;
  }

  try {
    const user = auth.currentUser;

    if (!user) {
      alert("Usuário não autenticado");
      fecharModalSeguranca();
      return;
    }

    await reautenticarUsuario(senha);

    if (acaoSeguranca === "email") {
      const novoEmail = prompt("Digite seu novo email:");
      if (!novoEmail) {
        fecharModalSeguranca();
        return;
      }

      await updateEmail(user, novoEmail);

      const [{ functions }, { httpsCallable }] = await Promise.all([
        import("../firebase/functions.js"),
        import("https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js")
      ]);
      const syncEmail = httpsCallable(functions, "syncEmail");
      await syncEmail({ email: novoEmail });

      alert("Email atualizado com sucesso!");
    }

    if (acaoSeguranca === "senha") {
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

    fecharModalSeguranca();
  } catch (err) {
    console.error(err);

    if (err.code === "auth/wrong-password") {
      alert("Senha incorreta");
    } else if (err.code === "auth/requires-recent-login") {
      alert("Faça login novamente por segurança");
    } else if (err.code === "auth/invalid-email") {
      alert("Email inválido");
    } else if (err.code === "auth/email-already-in-use") {
      alert("Este email já está em uso");
    } else {
      alert(`${err.code || ""} ${err.message || err}`);
    }
  }
});
