// js/cadastro.js
import { auth } from "../firebase/auth.js";
import { db } from "../firebase/firestore.js";
import { functions } from "../firebase/functions.js";
import { createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { doc, getDocFromServer } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js";
import { nativeRecaptchaErrorMessage, verifyRecaptchaAttempt } from "./recaptcha.js";
import { trackAuthFormStart, trackEvent, trackOperationFailure } from "../firebase/analytics.js";
import { completeProfile } from "./accountProfile.js";

const registerBtn = document.getElementById("registerBtn");
const cadastroForm = document.getElementById("cadastroForm");
const msg = document.getElementById("cadastroMessage");

const SITE_KEY = "6Lc0Vz8sAAAAAOUH3njQ74YzthLcezzX1K_y4gi8";

const areaSelect = document.getElementById("area");
const cursoSelect = document.getElementById("curso");
const nasc = document.getElementById("nascimento");

const cursosPorArea = {
  engenharias: [
    { id: "eng_civil", nome: "Engenharia Civil" },
    { id: "eng_computacao", nome: "Engenharia da Computação" },
    { id: "eng_eletrica", nome: "Engenharia Elétrica" },
    { id: "eng_mecanica", nome: "Engenharia Mecânica" },
    { id: "eng_mecatronica", nome: "Engenharia Mecatrônica" },
    { id: "eng_producao", nome: "Engenharia de Produção" },
    { id: "eng_quimica", nome: "Engenharia Química" },
    { id: "eng_agronomica", nome: "Engenharia Agronômica" }
  ],
  tecnologos: [
    { id: "tec_jogos", nome: "Tecnologia em Jogos Digitais" },
    { id: "tec_sistemas", nome: "Análise e Desenvolvimento de Sistemas" },
    { id: "tec_gestao", nome: "Gestão da Tecnologia da Informação" }
  ],
  saude: [
    { id: "medicina", nome: "Medicina" },
    { id: "odonto", nome: "Odontologia" },
    { id: "biomedicina", nome: "Biomedicina" },
    { id: "psicologia", nome: "Psicologia" },
    { id: "enfermagem", nome: "Enfermagem" },
    { id: "med_veterinaria", nome: "Medicina Veterinária" }
  ]
};

areaSelect.addEventListener("change", () => {
  const area = areaSelect.value;
  
  cursoSelect.innerHTML = `<option value="">Selecione o curso</option>`;
  cursoSelect.disabled = !area;
  
  if (!area) return;
  
  cursosPorArea[area].forEach(curso => {
    const option = document.createElement("option");
    option.value = curso.id;
    option.textContent = curso.nome;
    cursoSelect.appendChild(option);
  });
});

function dataLimite(idade){
  const hoje = new Date();
  return new Date(hoje.getFullYear() - idade, hoje.getMonth(), hoje.getDate());
}

const dataMax = dataLimite(18);
const DataMin = dataLimite(60);

nasc.max = dataMax.toISOString().split("T")[0];
nasc.min = DataMin.toISOString().split("T")[0];

trackAuthFormStart(cadastroForm, "sign_up_start");
let registrationCompleted = false;
let recoveryUser = null;
const fields = ["nome", "sobrenome", "nascimento", "curso"];

async function showRecovery(user) {
  recoveryUser = user;
  registerBtn.disabled = true;
  document.querySelector("h1").textContent = "Complete seu cadastro";
  for (const id of ["email", "senha"]) {
    document.getElementById(id).hidden = true;
    document.querySelector(`label[for="${id}"]`).hidden = true;
  }
  registerBtn.textContent = "Concluir cadastro";
  try {
    const data = (await getDocFromServer(doc(db, "usuarios", user.uid))).data();
    for (const field of fields) {
      if (typeof data?.[field] !== "string" || !data[field].trim()) continue;
      const input = document.getElementById(field);
      if (field === "curso") {
        const course = Object.values(cursosPorArea).flat().find(item => item.id === data.curso);
        input.add(new Option(course?.nome ?? "Curso cadastrado", data.curso));
        areaSelect.disabled = true;
      }
      input.value = data[field];
      input.disabled = true;
    }
  } catch {
    msg.textContent = "Não foi possível consultar o cadastro. Recarregue a página se precisar tentar novamente.";
  } finally {
    registerBtn.disabled = false;
  }
}

if (new URLSearchParams(location.search).has("completar")) {
  registerBtn.disabled = true;
  void auth.authStateReady().then(() => {
    if (auth.currentUser) return showRecovery(auth.currentUser);
    location.replace("login.html");
  });
}

cadastroForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (registerBtn.disabled || registrationCompleted) return;
  void trackEvent("sign_up_attempt");
  
  const nome = document.getElementById("nome").value.trim();
  const sobrenome = document.getElementById("sobrenome").value.trim();
  const nasc = document.getElementById("nascimento").value;
  const curso = document.getElementById("curso").value.trim();
  const email = document.getElementById("email").value.trim();
  const senha = document.getElementById("senha").value.trim();

  const profile = { nome, sobrenome, nascimento: nasc, curso };
  for (const field of fields) {
    if (field === "curso" ? areaSelect.disabled : document.getElementById(field).disabled) delete profile[field];
  }
  if (Object.values(profile).some(value => !value) || (!recoveryUser && (!email || !senha))) {
    void trackEvent("sign_up_validation_error");
    msg.textContent = "Preencha todos os campos.";
    msg.dataset.state = "error";
    return;
  }
  if (profile.nome?.length > 80 || profile.sobrenome?.length > 80) {
    void trackEvent("sign_up_validation_error");
    msg.textContent = "Nome e sobrenome devem ter até 80 caracteres.";
    msg.dataset.state = "error";
    return;
  }

  function calcularIdade(dataNascimento) {
    const hoje = new Date();
    const nascimento = new Date(dataNascimento);

    let idade = hoje.getFullYear() - nascimento.getFullYear();
    const mes = hoje.getMonth() - nascimento.getMonth();

    if (mes < 0 || (mes === 0 && hoje.getDate() < nascimento.getDate())) {
      idade--;
    }

    return idade;
  }

  const idade = calcularIdade(nasc);

  if (profile.nascimento && (!Number.isFinite(idade) || idade < 18 || idade > 60)) {
    void trackEvent("sign_up_validation_error");
    msg.textContent = "Você deve ter entre 18 e 60 anos para se cadastrar.";
    msg.dataset.state = "error";
    return;
  }

  registerBtn.disabled = true;
  let failureStage;

  try {
    if (!recoveryUser) {
      const verifyRecaptcha = httpsCallable(functions, 'verifyRecaptcha');
      await verifyRecaptchaAttempt(SITE_KEY, "signup", verifyRecaptcha);
      failureStage = "account_creation";
      recoveryUser = (await createUserWithEmailAndPassword(auth, email, senha)).user;
    }
    failureStage = "profile_creation";
    if (auth.currentUser !== recoveryUser) throw new Error("Entre novamente para concluir o cadastro.");
    const changed = await completeProfile(recoveryUser, profile);

    failureStage = undefined;
    registrationCompleted = true;
    if (changed) await trackEvent("sign_up", { method: "email" });
    msg.textContent = "Cadastro realizado com sucesso!";
    msg.dataset.state = "success";

    setTimeout(() => {
      window.location.href = "index.html";
    }, 1500);

  } catch (error) {
    if (failureStage) {
      void trackEvent("sign_up_failure", { failure_stage: failureStage });
      trackOperationFailure("signup", error);
    }
    const securityMessage = failureStage === "account_creation" ? nativeRecaptchaErrorMessage(error, "signup") : undefined;
    msg.textContent = securityMessage ?? error.message;
    msg.dataset.state = "error";
  } finally {
    if (recoveryUser && !registrationCompleted) await showRecovery(recoveryUser);
    else registerBtn.disabled = false;
  }
});
