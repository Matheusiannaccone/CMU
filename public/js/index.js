// js/index.js
// ---------------- FIREBASE (CDN) ----------------
import { auth } from "../firebase/auth.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import {
  getSemesters,
  addSemester,
  hasMultiSemesterAccess,
  initializeSingleSemester
} from "../firestore/carregarSemestres.js";
import { calcularAF } from "./calcularAF.js";
import { createMateriaElement } from "./materiaForm.js";
import { trackEvent } from "../firebase/analytics.js";

let msgTimeout = null;
let calculatorStarted = false;
let afInProgress = false;
let asUseTracked = false;
const usedGradeFields = new Set();
const gradeFields = ["ac1", "ac2", "af", "ag", "as"];

// ---------------- ELEMENTOS ----------------
const mediaGeralEl = document.getElementById("mediaGeral");
const materiasContainer = document.getElementById("materiasContainer");
const adicionarMateriaBtn = document.getElementById("adicionarMateriaBtn");
const removerMateriaBtn = document.getElementById("removerMateriaBtn");
const calcularAFBtn = document.getElementById("calcularAFBtn");
const msgEl = document.getElementById("msg");
const semestreSelect = document.getElementById("semestreSelect");


if (adicionarMateriaBtn) {
  adicionarMateriaBtn.addEventListener("click", adicionarMateria);
}
if (removerMateriaBtn) {
  removerMateriaBtn.addEventListener("click", removerMateria);
}
if (calcularAFBtn) {
  calcularAFBtn.addEventListener("click", async () => {
    if (afInProgress) return;
    afInProgress = true;
    trackCalculatorStart();
    try {
      const minimumMode = await calcularAF();
      void trackEvent("calculate_af", { minimum_mode: minimumMode });
    } catch (error) {
      console.error("Erro ao calcular AF:", error);
    } finally {
      afInProgress = false;
    }
  });
}

function trackCalculatorStart() {
  if (calculatorStarted) return;
  calculatorStarted = true;
  void trackEvent("calculator_start");
}

// ---------------- AUTH STATE ----------------
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    hideSemesterUI();
    return;
  }

  try {
    if (await hasMultiSemesterAccess(user, true)) {
      showSemesterUI();
      await carregarSemestres();
    } else {
      hideSemesterUI();
      await initializeSingleSemester();
    }
  } catch (err) {
    console.error("Erro ao configurar semestres:", err);
    hideSemesterUI();

    if (err.code === "functions/failed-precondition") {
      mostrarMensagem(
        "Esta conta possui mais de um semestre e requer revisão antes de continuar.",
        true
      );
    } else {
      mostrarMensagem("Não foi possível carregar os dados salvos.", true);
    }
  }
});

function hideSemesterUI() {
  if (!semestreSelect) return;

  semestreSelect.hidden = true;
  semestreSelect.disabled = true;
}

function showSemesterUI() {
  if (!semestreSelect) return;

  semestreSelect.hidden = false;
  semestreSelect.disabled = false;
}


// ================= CÁLCULO COM PESOS + AS =================

if (materiasContainer) {
  materiasContainer.addEventListener("input", event => {
    const input = event.target;
    let editedSubject = null;
    if (event.isTrusted && input instanceof HTMLInputElement) {
      const grade = /^materia\d+_nota([1-5])$/.exec(input.name);
      if (grade) {
        editedSubject = input.closest(".materia");
        if (Number.isFinite(input.valueAsNumber) && input.validity.valid) {
          trackCalculatorStart();
          const field = gradeFields[Number(grade[1]) - 1];
          if (!usedGradeFields.has(field)) {
            usedGradeFields.add(field);
            void trackEvent("grade_field_used", { field_name: field });
          }
        }
      } else if (/^materia\d+_nome$/.test(input.name) && input.value.trim()) {
        trackCalculatorStart();
      }
    }
    calcularTudo(editedSubject);
  });
}

function calcularTudo(editedSubject = null) {
  const materias = document.querySelectorAll(".materia");
  let somaMedias = 0;
  let qtdMedias = 0;

  materias.forEach((materia, index) => {
    const i = index + 1;

    const ac1 = getNota(materia, `materia${i}_nota1`);
    const ac2 = getNota(materia, `materia${i}_nota2`);
    const af  = getNota(materia, `materia${i}_nota3`);
    const ag  = getNota(materia, `materia${i}_nota4`);
    const as  = getNota(materia, `materia${i}_nota5`);

    // pesos fixos
    const pesos = {
      ac1: 0.15,
      ac2: 0.30,
      af:  0.45,
      ag:  0.10
    };

    // valores atuais
    const notas = {
      ac1,
      ac2,
      af,
      ag
    };

    // --- média base ---
    let mediaBase = 0;
    let existeNota = false;

    for (const k in notas) {
      if (notas[k] !== null) {
        mediaBase += notas[k] * pesos[k];
        existeNota = true;
      }
    }

    let melhorMedia = existeNota ? mediaBase : NaN;

    // --- aplica AS ---
    if (as !== null && existeNota) {
      for (const k in notas) {
        const notaAtual = notas[k];
        if (notaAtual === null) continue;

        const mediaComAS =
          mediaBase -
          notaAtual * pesos[k] +
          as * pesos[k];

        if (mediaComAS > melhorMedia) {
          melhorMedia = mediaComAS;
          if (materia === editedSubject && as > notaAtual && !asUseTracked) {
            asUseTracked = true;
            void trackEvent("as_calculation_used");
          }
        }
      }
    }

    const mediaInput = materia.querySelector(
      `input[name="materia${i}_media"]`
    );

    if (mediaInput) {
      mediaInput.value = Number.isFinite(melhorMedia)
        ? melhorMedia.toFixed(2)
        : "";
    }

    if (Number.isFinite(melhorMedia)) {
      somaMedias += melhorMedia;
      qtdMedias++;
    }
  });

  mediaGeralEl.textContent =
    qtdMedias > 0 ? (somaMedias / qtdMedias).toFixed(2) : "-";
}
window.calcularTudo = calcularTudo;


// ---------------- UTIL ----------------
function getNota(container, name) {
  const v = container.querySelector(`input[name="${name}"]`)?.value;
  if (v === "" || v === undefined) return null;
  const n = parseFloat(v);
  return isNaN(n) ? null : n;
}

function adicionarMateria() {
  const materias = materiasContainer.querySelectorAll(".materia");

    if (Number(materias.length) >= 8) {
    mostrarMensagem("Limite máximo de 8 matérias atingido.", true);
    return;
    }

  const index = materias.length + 1;

  const div = createMateriaElement(index);

  materiasContainer.appendChild(div);
  trackCalculatorStart();
  void trackEvent("subject_add");
  mostrarMensagem(`Matéria ${index} adicionada.`);
}

function removerMateria() {
  const materias = materiasContainer.querySelectorAll(".materia");
  
  if (materias.length <= 1) {
   mostrarMensagem("É obrigatório ter pelo menos 1 matéria.", true);
   return;
  }

  materias[materias.length - 1].remove();
  trackCalculatorStart();
  void trackEvent("subject_remove");
  mostrarMensagem("Matéria removida.");
  calcularTudo();
}

function mostrarMensagem(texto, erro = false) {
  if (!msgEl) return;

  // cancela timeout anterior
  if (msgTimeout) {
    clearTimeout(msgTimeout);
    msgTimeout = null;
  }

  msgEl.textContent = texto;
  msgEl.dataset.state = erro ? "error" : "success";
  msgEl.classList.add("visible");

  msgTimeout = setTimeout(() => {
    msgEl.textContent = "";
    msgEl.classList.remove("visible");
    msgTimeout = null;
  }, 3000);
}

async function carregarSemestres(selectedId = null) {
  semestreSelect.innerHTML = `
    <option value="" disabled selected>Selecione o semestre</option>
    <option value="add">➕ Adicionar semestre</option>
  `;

  try {
    const semestres = await getSemesters();

    semestres.forEach(s => {
      const opt = document.createElement("option");
      opt.value = s.id;
      opt.textContent = s.nome;
      semestreSelect.appendChild(opt);
    });

    if (selectedId) {
      semestreSelect.value = selectedId;
    }
  } catch (err) {
    console.error(err);
    mostrarMensagem("Erro ao carregar semestres.", true);
  }
}

if(semestreSelect){
  semestreSelect.addEventListener("change", async () => {
    if (semestreSelect.value !== "add") return;

    // 🔁 reset imediato para permitir novo clique
    semestreSelect.value = "";

    if (!auth.currentUser) {
      mostrarMensagem("Você precisa estar logado.", true);
      return;
    }

    if (!await hasMultiSemesterAccess(auth.currentUser)) {
      hideSemesterUI();
      mostrarMensagem("Conta sem autorização para múltiplos semestres.", true);
      return;
    }

    const entrada = prompt(
      'Digite o semestre no formato aaaa/s (ex: 2025/1):'
    );

    if (!entrada) return;

    const semestre = entrada.trim();
    const regex = /^\d{4}\/[12]$/;

    if (!regex.test(semestre)) {
      mostrarMensagem(
        'Formato inválido. Use "aaaa/1" ou "aaaa/2".',
        true
      );
      return;
    }

    try {
      const id = await addSemester(semestre);
      await carregarSemestres(id);
      mostrarMensagem("Semestre adicionado com sucesso.");
    } catch (err) {
      mostrarMensagem(err.message || "Erro ao adicionar semestre.", true);
    }
  });
}
