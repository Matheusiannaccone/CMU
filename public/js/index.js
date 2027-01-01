// js/index.js
// ---------------- FIREBASE (CDN) ----------------
import { auth } from "../firebase/auth.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import {
  getSemesters,
  addSemester,
  initializeSemester,
  carregarMaterias,
  MAX_SEMESTERS,
  resetSemesterForm
} from "../firestore/carregarSemestres.js";
import { calcularAF } from "./calcularAF.js";
import { createMateriaElement } from "./materiaForm.js";
import { updateGradesStatus } from "./gradesFeedback.js";
import { trackEvent } from "../firebase/analytics.js";
import { ANONYMOUS_SUBJECT_LIMIT, AUTHENTICATED_SUBJECT_LIMIT } from "./config.js";
import { initialSemester, normalizeSemesterPeriod } from "./academicSummary.js";
import { setGlobalSemesters, startGlobalAverage } from "../firestore/mediaGlobal.js";
import { closeLegacyDialog, openLegacyDialog } from "./legacySemesterDialog.js";

let msgTimeout = null;
let activeMsgEl = null;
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
const semesterAccessMsg = document.getElementById("semesterAccessMsg");
const globalAverageAccessMsg = document.getElementById("globalAverageAccessMsg");
const retrySemestersBtn = document.getElementById("retrySemestersBtn");
const legacyNotice = document.getElementById("legacySemesterNotice");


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
      if (minimumMode) void trackEvent("calculate_af", { minimum_mode: minimumMode });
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
let sessionVersion = 0;
let semesters = [];
let selectedSemesterId = "";
let selectionVersion = 0;
let sessionUid = null;
let authReady = false;

onAuthStateChanged(auth, async (user) => {
  closeLegacyDialog();
  authReady = true;
  startGlobalAverage(user, () => {
    if (!auth.currentUser) void trackEvent("account_feature_blocked", { feature: "global_average" });
    mostrarMensagem(
      "Entre ou crie uma conta gratuita para acompanhar sua média global ao longo da graduação.",
      true,
      globalAverageAccessMsg
    );
  });
  const session = ++sessionVersion;
  selectionVersion++;
  semesters = [];
  selectedSemesterId = "";
  resetSemesterForm({ preserveDraft: sessionUid === null });
  sessionUid = user?.uid ?? null;
  limparMensagem();
  semestreSelect.disabled = Boolean(user);
  retrySemestersBtn.hidden = true;
  renderSemesters();
  if (user) await loadUserSemesters(session, user.uid);
});

retrySemestersBtn.addEventListener("click", () => {
  if (auth.currentUser) void loadUserSemesters(sessionVersion, auth.currentUser.uid);
});

async function loadUserSemesters(session, uid) {
  retrySemestersBtn.hidden = true;
  limparMensagem();
  let list;
  try {
    list = await getSemesters(uid);
  } catch (error) {
    if (!isCurrentSession(session, uid)) return;
    console.error("Erro ao carregar semestres:", error);
    setGlobalSemesters(uid, null);
    mostrarMensagem("Não foi possível consultar seus semestres. Tente novamente.", true);
    retrySemestersBtn.hidden = false;
    return;
  }
  if (!isCurrentSession(session, uid)) return;

  const existing = initialSemester(list);
  if (existing) {
    semesters = list;
    semestreSelect.disabled = false;
    await selectSemester(uid, existing.id, { preserveDraft: true, loadSource: "initial" });
    if (isCurrentSession(session, uid)) {
      setGlobalSemesters(uid, semesters);
      offerLegacyIdentification();
    }
    return;
  }

  setGlobalSemesters(uid, []);
  try {
    const first = await initializeSemester();
    if (!isCurrentSession(session, uid)) return;
    if (first.created === true) {
      void trackEvent("semester_created", { creation_mode: "automatic", semester_count_band: "one" });
    }

    semesters = [first];
    setGlobalSemesters(uid, semesters);
    await selectSemester(uid, first.id, {
      preserveDraft: true, knownEmpty: first.created, loadSource: first.created ? "after_create" : "initial"
    });
    if (isCurrentSession(session, uid)) {
      semestreSelect.disabled = false;
      offerLegacyIdentification();
    }
  } catch (error) {
    if (!isCurrentSession(session, uid)) return;
    if (error.code === "functions/not-found") {
      location.href = "cadastro.html?completar=1";
      return;
    }
    console.error("Erro ao criar o primeiro semestre:", error);
    mostrarMensagem("Não foi possível criar o primeiro semestre. Tente novamente.", true);
    retrySemestersBtn.hidden = false;
  }
}

function isCurrentSession(session, uid) {
  return session === sessionVersion && auth.currentUser?.uid === uid;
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
    if (input instanceof HTMLInputElement && !input.readOnly) updateGradesStatus(input);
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
  if (!authReady || adicionarMateriaBtn.disabled) return;

  const materias = materiasContainer.querySelectorAll(".materia");
  const authenticated = Boolean(auth.currentUser);
  const limit = authenticated ? AUTHENTICATED_SUBJECT_LIMIT : ANONYMOUS_SUBJECT_LIMIT;
  const limitType = authenticated ? "subjects_signed_in" : "subjects_guest";
  if (materias.length >= limit) {
    void trackEvent("academic_limit_reached", { limit_type: limitType, result: "blocked" });
    const message = authenticated
      ? `Limite máximo de ${limit} matérias atingido.`
      : `Você atingiu o limite de ${limit} matérias. Crie uma conta gratuita para adicionar até ${AUTHENTICATED_SUBJECT_LIMIT} matérias por semestre.`;
    mostrarMensagem(message, true);
    return;
  }

  const index = materias.length + 1;

  const div = createMateriaElement(index);

  materiasContainer.appendChild(div);
  updateGradesStatus();
  trackCalculatorStart();
  void trackEvent("subject_add");
  if (index === limit) void trackEvent("academic_limit_reached", { limit_type: limitType, result: "reached" });
  mostrarMensagem(`Matéria ${index} adicionada.`);
}

function removerMateria() {
  const materias = materiasContainer.querySelectorAll(".materia");
  
  if (materias.length <= 1) {
   mostrarMensagem("É obrigatório ter pelo menos 1 matéria.", true);
   return;
  }

  materias[materias.length - 1].remove();
  updateGradesStatus();
  trackCalculatorStart();
  void trackEvent("subject_remove");
  mostrarMensagem("Matéria removida.");
  calcularTudo();
}

function limparMensagem() {
  clearTimeout(msgTimeout);
  msgTimeout = null;
  if (!activeMsgEl) return;

  activeMsgEl.textContent = "";
  activeMsgEl.classList.remove("visible");
  activeMsgEl = null;
}

function mostrarMensagem(texto, erro = false, target = msgEl) {
  limparMensagem();
  activeMsgEl = target;
  target.textContent = texto;
  target.dataset.state = erro ? "error" : "success";
  target.classList.add("visible");
  msgTimeout = setTimeout(limparMensagem, 3000);
}

function renderSemesters() {
  semestreSelect.replaceChildren(new Option("Selecione o semestre", ""));
  const selected = semesters.find(semester => semester.id === selectedSemesterId);
  legacyNotice.hidden = !selected || Boolean(normalizeSemesterPeriod(selected.nome));
  if (!auth.currentUser) return;
  semestreSelect.options[0].disabled = true;

  for (const semester of semesters) {
    const label = normalizeSemesterPeriod(semester.nome) ? semester.nome : "⚠ Semestre não identificado";
    semestreSelect.add(new Option(label, semester.id));
  }

  const atLimit = semesters.length >= MAX_SEMESTERS;
  const addOption = new Option(atLimit ? "Limite de 20 semestres atingido" : "➕ Adicionar semestre", "add");
  // IDs novos são gerados pelo Firestore. Use a identidade da opção mesmo para IDs legados.
  addOption.dataset.action = "add";
  addOption.disabled = atLimit;
  semestreSelect.add(addOption);
  semestreSelect.value = selectedSemesterId;
}

function offerLegacyIdentification() {
  const semester = semesters.find(item => !item.deferred && !normalizeSemesterPeriod(item.nome));
  if (semester) identifyLegacySemester(semester, "initial_prompt");
}

function identifyLegacySemester(semester, source) {
  const user = auth.currentUser;
  const session = sessionVersion;
  if (!user || !semester || normalizeSemesterPeriod(semester.nome)) return;
  openLegacyDialog(semester, semesters, source, data => {
    if (!isCurrentSession(session, user.uid)) return;
    if (data.deferred) semester.deferred = true;
    else {
      semester.nome = data.nome;
      semesters.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
      document.dispatchEvent(new CustomEvent("recalcularMedias", {
        detail: { user, id: semester.id, average: data.average }
      }));
      setGlobalSemesters(user.uid, semesters);
    }
    renderSemesters();
    document.getElementById(legacyNotice.hidden ? "semestreSelect" : "nameLegacySemester").focus();
    if (source === "initial_prompt") offerLegacyIdentification();
  });
}

document.getElementById("nameLegacySemester").addEventListener("click", () => {
  identifyLegacySemester(semesters.find(item => item.id === selectedSemesterId), "semester_selector");
});

function interceptGuestSemesterInteraction(event, showMessage = true) {
  if (!authReady || auth.currentUser) return;
  event.preventDefault();
  if (showMessage) {
    void trackEvent("account_feature_blocked", { feature: "semester_selector" });
    mostrarMensagem(
      `Entre ou crie uma conta gratuita para salvar e gerenciar até ${MAX_SEMESTERS} semestres.`,
      true,
      semesterAccessMsg
    );
  }
}

semestreSelect.addEventListener("pointerdown", event => {
  if (event.button === 0) interceptGuestSemesterInteraction(event);
});

semestreSelect.addEventListener("click", event => {
  // Activation without a pointer (for example, assistive technology).
  interceptGuestSemesterInteraction(event, event.detail === 0);
});

semestreSelect.addEventListener("keydown", event => {
  const selectionKeys = ["Enter", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "F4"];
  const typeAhead = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
  if (selectionKeys.includes(event.key) || typeAhead) interceptGuestSemesterInteraction(event);
});

async function selectSemester(uid, id, loadOptions) {
  const selection = ++selectionVersion;
  selectedSemesterId = id;
  renderSemesters();
  if (!id) return;

  try {
    await carregarMaterias(uid, id, loadOptions);
  } catch (error) {
    if (selection !== selectionVersion || auth.currentUser?.uid !== uid) return;
    selectedSemesterId = "";
    renderSemesters();
    console.error("Erro ao carregar matérias:", error);
    mostrarMensagem("Não foi possível carregar as matérias. Selecione o semestre novamente.", true);
  }
}

semestreSelect.addEventListener("change", async () => {
  const user = auth.currentUser;
  if (!user) return;

  if (semestreSelect.selectedOptions[0]?.dataset.action !== "add") {
    const id = semestreSelect.value;
    await selectSemester(user.uid, id, { loadSource: id === selectedSemesterId ? undefined : "manual_switch" });
    return;
  }

  semestreSelect.value = selectedSemesterId;
  if (semesters.length >= MAX_SEMESTERS) {
    void trackEvent("academic_limit_reached", { limit_type: "semesters_signed_in", result: "blocked" });
    return;
  }

  const input = prompt('Digite o semestre no formato aaaa/s:')?.trim();
  if (!input) return;
  const nome = normalizeSemesterPeriod(input);
  if (!nome) {
    mostrarMensagem('Formato inválido. Use "aaaa/1" ou "aaaa/2".', true);
    return;
  }
  if (semesters.some(semester => normalizeSemesterPeriod(semester.nome) === nome)) {
    mostrarMensagem("Este semestre já está cadastrado.", true);
    return;
  }

  const session = sessionVersion;
  semestreSelect.disabled = true;
  try {
    const created = await addSemester(nome);
    if (!isCurrentSession(session, user.uid)) return;
    if (created.created === true) {
      void trackEvent("semester_created", {
        creation_mode: "manual", semester_count_band: semesters.length ? "multiple" : undefined
      });
    }

    semesters = [...semesters, created].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    setGlobalSemesters(user.uid, semesters);
    if (created.created === true && semesters.length === MAX_SEMESTERS) {
      void trackEvent("academic_limit_reached", { limit_type: "semesters_signed_in", result: "reached" });
    }
    await selectSemester(user.uid, created.id, { loadSource: created.created === true ? "after_create" : undefined });
  } catch (error) {
    if (isCurrentSession(session, user.uid)) {
      if (error.code === "functions/resource-exhausted") {
        void trackEvent("academic_limit_reached", { limit_type: "semesters_signed_in", result: "blocked" });
      }
      mostrarMensagem(error.message || "Erro ao adicionar semestre.", true);
    }
  } finally {
    if (isCurrentSession(session, user.uid)) semestreSelect.disabled = false;
  }
});
