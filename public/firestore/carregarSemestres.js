// firestore/carregarSemestres.js
import { auth } from "../firebase/auth.js";
import { db } from "../firebase/firestore.js";
import { functions } from "../firebase/functions.js";
import { collection, getDocsFromServer } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js";
import { createMateriaElement } from "../js/materiaForm.js";
import { operationDuration, trackEvent, trackOperationFailure } from "../firebase/analytics.js";
import { rememberLoadedSubjects } from "./mediaGlobal.js";

export const MAX_SEMESTERS = 20;

const materiasContainer = document.getElementById("materiasContainer");
const salvarBtn = document.getElementById("salvarNotasBtn");
const formControls = ["adicionarMateriaBtn", "removerMateriaBtn", "calcularAFBtn"]
  .map(id => document.getElementById(id));
const createSemester = httpsCallable(functions, "createSemester");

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
  window.calcularTudo();
  setFormLoading(false);
}

function setFormLoading(value) {
  loading = value;
  materiasContainer.inert = loading;
  for (const button of formControls) button.disabled = loading;
  updateSaveButton();
}

export function getSemesterIdForSave() {
  return activeSemester?.uid === auth.currentUser?.uid ? activeSemester?.id : null;
}

export async function getSemesters(uid) {
  const ref = collection(db, "usuarios", uid, "semestres");
  const snap = await getDocsFromServer(ref);

  return snap.docs.map(doc => ({
    id: doc.id,
    nome: doc.data().nome ?? "Semestre sem nome"
  })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export async function addSemester(nome) {
  const response = await createSemester({ nome });
  return response.data;
}

export async function initializeSemester() {
  const response = await createSemester({ initialize: true });
  return response.data;
}

export async function carregarMaterias(uid, semestreId, { preserveDraft = false, knownEmpty = false } = {}) {
  resetSemesterForm({ preserveDraft });
  setFormLoading(true);
  const version = loadVersion;
  const isCurrent = () => loadVersion === version && auth.currentUser?.uid === uid;
  const startedAt = performance.now();
  let result = "failure";

  try {
    const ref = collection(db, "usuarios", uid, "semestres", semestreId, "materias");
    const docs = knownEmpty ? [] : (await getDocsFromServer(ref)).docs;
    if (!isCurrent()) return false;
    rememberLoadedSubjects(uid, semestreId, docs.map(doc => doc.data()));

    if (docs.length > 0) {
      const sorted = [...docs].sort((a, b) => a.id.localeCompare(b.id, "pt-BR", { numeric: true }));
      const fields = sorted.map((doc, index) => {
        const element = createMateriaElement(index + 1, doc.data());
        element.dataset.materiaId = doc.id;
        return element;
      });
      materiasContainer.replaceChildren(...fields);
    }

    activeSemester = { uid, id: semestreId };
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
        duration_ms: operationDuration(startedAt), result
      });
    }
  }
}
