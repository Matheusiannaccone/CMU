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
import { getSemesterIdForSave, setSemesterSaving } from "./carregarSemestres.js";
import { operationDuration, trackEvent, trackOperationFailure } from "../firebase/analytics.js";
import {
  MateriaValidationError,
  validateMateriaElement
} from "../js/materiaForm.js";
import { semesterCompletion } from "../js/academicSummary.js";

// ---------------- ELEMENTOS ----------------
const materiasContainer = document.getElementById("materiasContainer");
const mediaGeralEl = document.getElementById("mediaGeral");
const salvarBtn = document.getElementById("salvarNotasBtn");
const DELETE_BATCH_SIZE = 450;

export function getStaleMateriaIds(existingIds, currentIds) {
  const currentIdSet = new Set(currentIds);
  return existingIds.filter(id => !currentIdSet.has(id));
}

async function commitSemesterBatches(existingDocs, currentIds, firstBatch, averageWrite) {
  const staleIds = new Set(getStaleMateriaIds(
    existingDocs.map(docSnap => docSnap.id),
    currentIds
  ));
  const staleDocs = existingDocs.filter(docSnap => staleIds.has(docSnap.id));

  for (let start = 0; start === 0 || start < staleDocs.length; start += DELETE_BATCH_SIZE) {
    const batch = start === 0 ? firstBatch : writeBatch(db);
    const chunk = staleDocs.slice(start, start + DELETE_BATCH_SIZE);

    chunk.forEach(docSnap => batch.delete(docSnap.ref));
    if (start + chunk.length === staleDocs.length) writeAverage(batch, averageWrite);
    await batch.commit();
  }
}

async function saveSemester(materiasRef, subjectWrites, averageWrite) {
  let existing = await getDocsFromServer(materiasRef);
  if (existing.empty && subjectWrites.length > 0) {
    const firstSave = await runTransaction(db, async transaction => {
      // Em um semestre novo, os clientes começam pelo mesmo ID: materia1.
      const firstSubject = await transaction.get(subjectWrites[0].ref);
      if (firstSubject.exists()) return false;

      for (const { ref, data } of subjectWrites) transaction.set(ref, data);
      writeAverage(transaction, averageWrite);
      return true;
    });
    if (firstSave) return "first_save";

    // O salvamento concorrente pode ter criado matérias que agora precisam ser removidas.
    existing = await getDocsFromServer(materiasRef);
  }

  const batch = writeBatch(db);
  for (const { ref, data } of subjectWrites) batch.set(ref, data);
  await commitSemesterBatches(existing.docs, subjectWrites.map(({ ref }) => ref.id), batch, averageWrite);
  return "update_existing";
}

function writeAverage(writer, { ref, data }) {
  if (data) writer.set(ref, data);
  else writer.delete(ref);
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
  const semestreId = getSemesterIdForSave();
  if (!semestreId) {
    alert("Selecione ou crie um semestre antes de salvar suas notas.");
    return;
  }

  try {
    const materias = materiasContainer.querySelectorAll(".materia");
    const materiasValidadas = Array.from(materias, (materia, position) => ({
      element: materia,
      data: validateMateriaElement(materia, position + 1),
    }));

    setSemesterSaving(true);
    const startedAt = performance.now();

    const materiasRef = collection(
      db,
      "usuarios",
      user.uid,
      "semestres",
      semestreId,
      "materias"
    );
    const occupiedIds = new Set(materiasValidadas.map(({ element }) => element.dataset.materiaId));
    let nextIndex = 1;
    const subjectWrites = materiasValidadas.map(({ element, data }) => {
      let id = element.dataset.materiaId;
      if (!id) {
        while (occupiedIds.has(`materia${nextIndex}`)) nextIndex++;
        id = `materia${nextIndex++}`;
      }
      return { ref: doc(materiasRef, id), data, element, id };
    });

    // ---------- SALVAR MÉDIA GERAL ----------
    const { complete, calculable } = semesterCompletion(materiasValidadas.map(({ data }) => data));
    const mediaGeral = mediaGeralEl.textContent;
    const averageWrite = {
      ref: doc(db, "usuarios", user.uid, "medias", semestreId),
      data: calculable && mediaGeral && mediaGeral !== "-"
        ? { semestre: semestreId, mediaGeral: Number(mediaGeral), completo: complete }
        : null
    };

    const saveType = await saveSemester(materiasRef, subjectWrites, averageWrite);
    for (const { element, id } of subjectWrites) element.dataset.materiaId = id;
    void trackEvent("save_grades", { save_type: saveType, duration_ms: operationDuration(startedAt) });
    if (auth.currentUser === user) {
      document.dispatchEvent(new CustomEvent("recalcularMedias", {
        detail: { user, id: semestreId, average: averageWrite.data }
      }));
      alert("Notas e média geral salvas com sucesso.");
    }
  } catch (err) {
    console.error("Erro ao salvar notas:", err);
    if (auth.currentUser !== user) return;

    if (err instanceof MateriaValidationError) {
      alert(err.message);
    } else {
      trackOperationFailure("save_semester", err);
      alert(err.message || "Não foi possível salvar as notas.");
    }
  } finally {
    setSemesterSaving(false);
  }
}
