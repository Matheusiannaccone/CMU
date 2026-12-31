const { HttpsError } = require("firebase-functions/v2/https");
const { assertAccountWritable } = require("./accountLifecycle");

const gradeFields = ["ac1", "ac2", "af", "ag", "as"];
const subjectFields = ["nome", ...gradeFields];
const maxSubjects = 12;
const maxExistingSubjects = 450;
const conflictMessage = "Este semestre foi atualizado em outra sessão. Recarregue os dados antes de salvar novamente.";

function hasExactKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validDocumentId(id) {
  return typeof id === "string" && id.length > 0 && Buffer.byteLength(id) <= 1500
    && !id.includes("/") && id !== "." && id !== ".." && !/^__.*__$/s.test(id);
}

function validateSave(data) {
  const invalid = () => new HttpsError("invalid-argument", "Dados de salvamento inválidos.");
  if (!hasExactKeys(data, ["semesterId", "revision", "requestId", "subjects"])
    || !validDocumentId(data.semesterId)
    || !Number.isSafeInteger(data.revision) || data.revision < 0
    || typeof data.requestId !== "string" || !/^[0-9a-f-]{36}$/.test(data.requestId)
    || !Array.isArray(data.subjects)) throw invalid();

  if (data.subjects.length > maxSubjects) {
    throw new HttpsError("invalid-argument", "Reduza o semestre para até 12 matérias antes de salvar.");
  }

  const subjects = new Map();
  for (const entry of data.subjects) {
    if (!hasExactKeys(entry, ["id", ...subjectFields]) || !validDocumentId(entry.id)
      || subjects.has(entry.id) || typeof entry.nome !== "string"
      || entry.nome.length > 50 || !entry.nome.trim()
      || !gradeFields.every(field => entry[field] === null
        || (Number.isFinite(entry[field]) && entry[field] >= 0 && entry[field] <= 10))) {
      throw invalid();
    }
    const { id, ...subject } = entry;
    subjects.set(id, subject);
  }
  return subjects;
}

// Keep the operation order and rounding of calcularTudo in public/js/index.js.
function calculateSemesterAverage(semesterId, subjects) {
  const weights = { ac1: 0.15, ac2: 0.30, af: 0.45, ag: 0.10 };
  let sum = 0;
  let count = 0;
  let complete = true;
  for (const subject of subjects) {
    const filled = Object.keys(weights).filter(field => subject[field] !== null);
    if (filled.length < 4) complete = false;
    if (!filled.length) continue;
    let base = 0;
    for (const field of filled) base += subject[field] * weights[field];
    let best = base;
    if (subject.as !== null) {
      for (const field of filled) {
        best = Math.max(best, base - subject[field] * weights[field] + subject.as * weights[field]);
      }
    }
    sum += best;
    count++;
  }
  return count ? { semestre: semesterId, mediaGeral: Number((sum / count).toFixed(2)), completo: complete } : null;
}

async function saveSemesterGrades(db, request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Usuário não autenticado.");
  const subjects = validateSave(request.data);
  const { semesterId, revision, requestId } = request.data;
  const user = db.collection("usuarios").doc(request.auth.uid);
  const semester = user.collection("semestres").doc(semesterId);
  const subjectCollection = semester.collection("materias");
  const averageRef = user.collection("medias").doc(semesterId);
  const average = calculateSemesterAverage(semesterId, subjects.values());

  return db.runTransaction(async transaction => {
    await assertAccountWritable(transaction, db, request.auth.uid);
    const snapshot = await transaction.get(semester);
    if (!snapshot.exists) throw new HttpsError("not-found", "Semestre não encontrado.");
    const metadata = snapshot.data();
    const currentRevision = metadata.gradesRevision ?? 0;
    const replay = currentRevision === revision + 1 && metadata.lastGradesSave?.id === requestId;
    if (revision !== currentRevision && !replay) throw new HttpsError("failed-precondition", conflictMessage);

    const existing = await transaction.get(subjectCollection.limit(maxExistingSubjects + 1));
    if (existing.size > maxExistingSubjects) {
      throw new HttpsError("resource-exhausted", "Este semestre excede a capacidade de ajuste em um único salvamento.");
    }
    const storedAverage = await transaction.get(averageRef);

    const previous = new Map(existing.docs.map(doc => [doc.id, doc]));
    const removed = existing.docs.filter(doc => !subjects.has(doc.id));
    const modified = [...subjects].filter(([id, subject]) => {
      const old = previous.get(id)?.data();
      return !old || subjectFields.some(field => (old[field] ?? null) !== subject[field]);
    });
    const oldAverage = storedAverage.data();
    const averageChanged = average
      ? !oldAverage || Object.keys(average).some(field => oldAverage[field] !== average[field])
      : storedAverage.exists;
    const changed = Boolean(removed.length || modified.length || averageChanged);
    if (replay && changed) throw new HttpsError("failed-precondition", conflictMessage);
    if (replay) return { revision: currentRevision, average, changed: true, saveType: metadata.lastGradesSave.type };
    if (!changed) return { revision: currentRevision, average, changed: false, saveType: "update_existing" };

    const saveType = existing.empty && subjects.size ? "first_save" : "update_existing";
    for (const [id, subject] of modified) transaction.set(subjectCollection.doc(id), subject, { merge: true });
    for (const doc of removed) transaction.delete(doc.ref);
    if (averageChanged) {
      if (average) transaction.set(averageRef, average, { merge: true });
      else transaction.delete(averageRef);
    }
    const nextRevision = currentRevision + 1;
    transaction.update(semester, { gradesRevision: nextRevision, lastGradesSave: { id: requestId, type: saveType } });
    return { revision: nextRevision, average, changed: true, saveType };
  });
}

module.exports = { saveSemesterGrades, calculateSemesterAverage, validDocumentId };
