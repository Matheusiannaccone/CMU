// firestore/salvarNotas.js
import { auth } from "../firebase/auth.js";
import { db } from "../firebase/firestore.js";
import {
  collection,
  doc,
  getDocsFromServer,
  runTransaction,
  writeBatch
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";
import { getSemesterIdForSave } from "./carregarSemestres.js";
import { operationDuration, trackEvent, trackOperationFailure } from "../firebase/analytics.js";
import {
  MateriaValidationError,
  validateMateriaElement
} from "../js/materiaForm.js";

// ---------------- ELEMENTOS ----------------
const materiasContainer = document.getElementById("materiasContainer");
const mediaGeralEl = document.getElementById("mediaGeral");
const salvarBtn = document.getElementById("salvarNotasBtn");
const DELETE_BATCH_SIZE = 450;

export function getStaleMateriaIds(existingIds, currentIds) {
  const currentIdSet = new Set(currentIds);
  return existingIds.filter(id => !currentIdSet.has(id));
}

async function commitSemesterBatches(existingDocs, currentIds, firstBatch) {
  const staleIds = new Set(getStaleMateriaIds(
    existingDocs.map(docSnap => docSnap.id),
    currentIds
  ));
  const staleDocs = existingDocs.filter(docSnap => staleIds.has(docSnap.id));

  for (let start = 0; start === 0 || start < staleDocs.length; start += DELETE_BATCH_SIZE) {
    const batch = start === 0 ? firstBatch : writeBatch(db);
    const chunk = staleDocs.slice(start, start + DELETE_BATCH_SIZE);

    chunk.forEach(docSnap => batch.delete(docSnap.ref));
    await batch.commit();
  }
}

async function saveSemester(materiasRef, subjectWrites, averageWrite) {
  let existing = await getDocsFromServer(materiasRef);
  const writes = averageWrite ? [...subjectWrites, averageWrite] : subjectWrites;

  if (existing.empty) {
    const firstSave = await runTransaction(db, async transaction => {
      // Todo salvamento contém materia1. Sua criação arbitra o primeiro salvamento.
      const firstSubject = await transaction.get(subjectWrites[0].ref);
      if (firstSubject.exists()) return false;

      for (const { ref, data } of writes) transaction.set(ref, data);
      return true;
    });
    if (firstSave) return "first_save";

    // O salvamento concorrente pode ter criado matérias que agora precisam ser removidas.
    existing = await getDocsFromServer(materiasRef);
  }

  const batch = writeBatch(db);
  for (const { ref, data } of writes) batch.set(ref, data);
  await commitSemesterBatches(existing.docs, subjectWrites.map(({ ref }) => ref.id), batch);
  return "update_existing";
}

// ---------------- EVENTO ----------------
if (salvarBtn) {
  salvarBtn.addEventListener("click", salvarNotas);
}

// ---------------- FUNÇÃO PRINCIPAL ----------------
async function salvarNotas() {
  if (salvarBtn.disabled) return;
  void trackEvent("save_grades_attempt");
  const user = auth.currentUser;
  if (!user) {
    void trackEvent("save_grades_unauthenticated");
    alert("Você precisa estar logado para salvar.");
    return;
  }

  try {
    const materias = materiasContainer.querySelectorAll(".materia");
    if (materias.length === 0) return;
    const materiasValidadas = Array.from(materias, (materia, position) => ({
      index: position + 1,
      data: validateMateriaElement(materia, position + 1),
    }));

    salvarBtn.disabled = true;
    const startedAt = performance.now();

    const semestreId = await getSemesterIdForSave();
    const materiasRef = collection(
      db,
      "usuarios",
      user.uid,
      "semestres",
      semestreId,
      "materias"
    );
    const subjectWrites = materiasValidadas.map(({ index, data }) => ({
      ref: doc(materiasRef, `materia${index}`),
      data
    }));

    // ---------- SALVAR MÉDIA GERAL ----------
    const mediaGeral = mediaGeralEl.textContent;
    const averageWrite = mediaGeral && mediaGeral !== "-" ? {
      ref: doc(db, "usuarios", user.uid, "medias", semestreId),
      data: { semestre: semestreId, mediaGeral: Number(mediaGeral) }
    } : null;

    const saveType = await saveSemester(materiasRef, subjectWrites, averageWrite);
    void trackEvent("save_grades", { save_type: saveType, duration_ms: operationDuration(startedAt) });
    alert("Notas e média geral salvas com sucesso.");
  } catch (err) {
    console.error("Erro ao salvar notas:", err);

    if (err instanceof MateriaValidationError) {
      alert(err.message);
    } else if (err.code === "functions/failed-precondition") {
      alert("Esta conta possui mais de um semestre e requer revisão antes de salvar.");
    } else {
      trackOperationFailure("save_semester", err);
      alert(err.message || "Não foi possível salvar as notas.");
    }
  } finally {
    salvarBtn.disabled = false;
  }
}
