// js/cadastro.js
import { auth } from "../firebase/auth.js";
import { db } from "../firebase/firestore.js";
import { functions } from "../firebase/functions.js";
import { createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { doc, setDoc } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js";
import { verifyRecaptchaAttempt } from "./recaptcha.js";
import { trackAuthFormStart, trackEvent, trackOperationFailure } from "../firebase/analytics.js";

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

  if (!nome || !sobrenome || !nasc || !curso || !email || !senha) {
    void trackEvent("sign_up_validation_error");
    msg.textContent = "Preencha todos os campos.";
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

  if (idade < 18 || idade > 60) {
    void trackEvent("sign_up_validation_error");
    msg.textContent = "Você deve ter entre 18 e 60 anos para se cadastrar.";
    msg.dataset.state = "error";
    return;
  }

  registerBtn.disabled = true;
  let failureStage;

  try {
    const verifyRecaptcha = httpsCallable(functions, 'verifyRecaptcha');
    await verifyRecaptchaAttempt(SITE_KEY, "signup", verifyRecaptcha);
  
    failureStage = "account_creation";
    const cred = await createUserWithEmailAndPassword(auth, email, senha);
    failureStage = "profile_creation";

    await setDoc(doc(db, "usuarios", cred.user.uid), {
      nome,
      sobrenome,
      nascimento: nasc,
      curso,
      mediaMinima: "5",
    });

    failureStage = undefined;
    registrationCompleted = true;
    await trackEvent("sign_up", { method: "email" });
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
    msg.textContent = error.message;
    msg.dataset.state = "error";
  } finally {
    registerBtn.disabled = false;
  }
});
