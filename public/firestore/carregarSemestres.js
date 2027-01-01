// firestore/carregarSemestres.js
import { auth } from "../firebase/auth.js";
import { db } from "../firebase/firestore.js";
import { functions } from "../firebase/functions.js";
import { collection, doc, getDocFromServer, getDocsFromServer } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js";
import { createMateriaElement } from "../js/materiaForm.js";
import { operationDuration, trackEvent, trackOperationFailure } from "../firebase/analytics.js";
import { rememberLoadedSubjects } from "./mediaGlobal.js";
import { setGradesContext } from "../js/gradesFeedback.js";

export const MAX_SEMESTERS = 20;

const materiasContainer = document.getElementById("materiasContainer");
const salvarBtn = document.getElementById("salvarNotasBtn");
const formControls = ["adicionarMateriaBtn", "removerMateriaBtn", "calcularAFBtn"]
  .map(id => document.getElementById(id));
const createSemester = httpsCallable(functions, "createSemester");
const migrateLegacy = httpsCallable(functions, "migrateLegacySemester");

let loadVersion = 0;
let activeSemester = null;
let saving = false;
let loading = false;

function updateSaveButton() {
  salvarBtn.disabled = saving || loading;
}

export function setSemesterSaving(value) {
  saving = value;
  updateSaveButton();
}

export function resetSemesterForm({ preserveDraft = false } = {}) {
  loadVersion++;
  activeSemester = null;
  if (!preserveDraft) materiasContainer.replaceChildren(createMateriaElement(1));
  setGradesContext(null);
  window.calcularTudo();
  setFormLoading(false);
}

function setFormLoading(value) {
  loading = value;
  materiasContainer.inert = loading;
  for (const button of formControls) button.disabled = loading;
  updateSaveButton();
}

export function getSemesterForSave() {
  return activeSemester?.uid === auth.currentUser?.uid ? activeSemester : null;
}

export async function getSemesters(uid) {
  const ref = collection(db, "usuarios", uid, "semestres");
  const snap = await getDocsFromServer(ref);

  return snap.docs.map(doc => {
    const data = doc.data();
    return {
      id: doc.id,
      nome: typeof data.nome === "string" ? data.nome : "Semestre sem nome",
      createdAt: typeof data.createdAt?.toDate === "function" ? data.createdAt.toDate() : undefined,
      deferred: data.legacyIdentificationDeferred === true
    };
  }).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export async function migrateLegacySemester(data) {
  return (await migrateLegacy(data)).data;
}

export async function addSemester(nome) {
  const response = await createSemester({ nome });
  return response.data;
}

export async function initializeSemester() {
  const response = await createSemester({ initialize: true });
  return response.data;
}

async function readSemesterGrades(uid, id, isCurrent) {
  const ref = doc(db, "usuarios", uid, "semestres", id);
  const subjects = collection(ref, "materias");
  // The save transaction changes the revision together with the subjects.
  // Matching reads around the query tie the form to the revision it loaded.
  let before = await getDocFromServer(ref);
  for (let attempt = 0; attempt < 3 && isCurrent(); attempt++) {
    if (!before.exists()) throw new Error("Semestre não encontrado.");
    const revision = before.data().gradesRevision ?? 0;
    const { docs } = await getDocsFromServer(subjects);
    if (!isCurrent()) return null;
    const after = await getDocFromServer(ref);
    if (after.exists() && revision === (after.data().gradesRevision ?? 0)) return { docs, revision };
    before = after;
  }
  if (isCurrent()) throw new Error("O semestre foi atualizado durante o carregamento. Tente novamente.");
  return null;
}

export async function carregarMaterias(uid, semestreId, {
  preserveDraft = false, knownEmpty = false, replaceEmpty = false, loadSource
} = {}) {
  resetSemesterForm({ preserveDraft });
  setFormLoading(true);
  const version = loadVersion;
  const isCurrent = () => loadVersion === version && auth.currentUser?.uid === uid;
  const startedAt = performance.now();
  let result = "failure";

  try {
    const loaded = knownEmpty ? { docs: [], revision: 0 } : await readSemesterGrades(uid, semestreId, isCurrent);
    if (!isCurrent()) return false;
    const { docs, revision } = loaded;
    rememberLoadedSubjects(uid, semestreId, docs.map(doc => doc.data()));

    if (docs.length > 0) {
      const sorted = [...docs].sort((a, b) => a.id.localeCompare(b.id, "pt-BR", { numeric: true }));
      const fields = sorted.map((doc, index) => {
        const element = createMateriaElement(index + 1, doc.data());
        element.dataset.materiaId = doc.id;
        return element;
      });
      materiasContainer.replaceChildren(...fields);
    } else if (replaceEmpty) {
      materiasContainer.replaceChildren(createMateriaElement(1));
    }

    activeSemester = { uid, id: semestreId, revision };
    setGradesContext(activeSemester, docs.length > 0);
    window.calcularTudo();
    result = "success";
    return true;
  } catch (error) {
    if (!isCurrent()) return false;
    trackOperationFailure("load_semester", error);
    throw error;
  } finally {
    if (isCurrent()) {
      setFormLoading(false);
      void trackEvent("semester_load_performance", {
        duration_ms: operationDuration(startedAt), result, load_source: loadSource
      });
    }
  }
}
