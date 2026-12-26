// firestore/carregarSemestres.js
import { auth } from "../firebase/auth.js";
import { db } from "../firebase/firestore.js";
import { functions } from "../firebase/functions.js";
import { collection, getDocs, getDocsFromServer } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js";
import { createMateriaElement } from "../js/materiaForm.js";
import { operationDuration, trackEvent, trackOperationFailure } from "../firebase/analytics.js";

export const MAX_SEMESTERS = 20;

const materiasContainer = document.getElementById("materiasContainer");
const salvarBtn = document.getElementById("salvarNotasBtn");
const formControls = ["adicionarMateriaBtn", "removerMateriaBtn", "calcularAFBtn"]
  .map(id => document.getElementById(id));
const createSemester = httpsCallable(functions, "createSemester");

let loadVersion = 0;
let activeSemester = null;
let saving = false;

function updateSaveButton() {
  salvarBtn.disabled = saving || (Boolean(auth.currentUser) && !getSemesterIdForSave());
}

export function setSemesterSaving(value) {
  saving = value;
  updateSaveButton();
}

export function resetSemesterForm() {
  loadVersion++;
  activeSemester = null;
  materiasContainer.replaceChildren(createMateriaElement(1));
  window.calcularTudo();
  setFormLoading(false);
  updateSaveButton();
}

function setFormLoading(loading) {
  materiasContainer.inert = loading;
  for (const button of formControls) button.disabled = loading;
}

export function getSemesterIdForSave() {
  return activeSemester?.uid === auth.currentUser?.uid ? activeSemester?.id : null;
}

export async function getSemesters(uid) {
  const ref = collection(db, "usuarios", uid, "semestres");
  const snap = await getDocs(ref);

  return snap.docs.map(doc => ({
    id: doc.id,
    nome: doc.data().nome ?? "Semestre sem nome"
  })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export async function addSemester(nome) {
  const response = await createSemester({ nome });
  return response.data;
}

export async function carregarMaterias(uid, semestreId) {
  resetSemesterForm();
  setFormLoading(true);
  const version = loadVersion;
  const isCurrent = () => loadVersion === version && auth.currentUser?.uid === uid;
  const startedAt = performance.now();
  let result = "failure";

  try {
    const ref = collection(db, "usuarios", uid, "semestres", semestreId, "materias");
    const snap = await getDocsFromServer(ref);
    if (!isCurrent()) return false;

    const docs = [...snap.docs].sort((a, b) => a.id.localeCompare(b.id, "pt-BR", { numeric: true }));
    if (docs.length > 0) {
      const fields = docs.map((doc, index) => {
        const element = createMateriaElement(index + 1, doc.data());
        element.dataset.materiaId = doc.id;
        return element;
      });
      materiasContainer.replaceChildren(...fields);
    }

    activeSemester = { uid, id: semestreId };
    window.calcularTudo();
    updateSaveButton();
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
