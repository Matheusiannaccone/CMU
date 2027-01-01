const { HttpsError } = require("firebase-functions/v2/https");
const { FieldValue } = require("firebase-admin/firestore");
const { assertAccountWritable } = require("./accountLifecycle");
const { calculateSemesterAverage, validDocumentId } = require("./semesterGrades");

const grades = ["ac1", "ac2", "af", "ag", "as"];

function savedGrades(subject) {
  return Object.fromEntries(grades.map(field => {
    const value = subject[field];
    return [field, Number.isFinite(value) && value >= 0 && value <= 10 ? value : null];
  }));
}

async function migrateLegacySemester(db, request, current, normalize, lookback) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Usuário não autenticado.");
  const { semesterId, action, period } = request.data ?? {};
  if (!validDocumentId(semesterId) || !["identify", "defer"].includes(action)) {
    throw new HttpsError("invalid-argument", "Dados de identificação inválidos.");
  }
  const nome = action === "identify" ? normalize(period) : null;
  if (action === "identify" && !nome) throw new HttpsError("invalid-argument", "Selecione um período válido.");

  const uid = request.auth.uid;
  const user = db.collection("usuarios").doc(uid);
  const semesters = user.collection("semestres");
  const semester = semesters.doc(semesterId);
  const averageRef = user.collection("medias").doc(semesterId);

  return db.runTransaction(async transaction => {
    await assertAccountWritable(transaction, db, uid);
    const snapshot = await transaction.get(semester);
    if (!snapshot.exists) throw new HttpsError("not-found", "Semestre não encontrado.");
    const data = snapshot.data();
    const existingPeriod = normalize(data.nome);
    if (existingPeriod) {
      if (action === "identify" && existingPeriod === nome && data.legacyIdentified === true) {
        const saved = (await transaction.get(averageRef)).data();
        const average = saved?.mediaGeral == null ? null : {
          semestre: semesterId, mediaGeral: saved.mediaGeral, completo: saved.completo,
        };
        return { nome: data.nome, average, changed: false };
      }
      throw new HttpsError("failed-precondition", "Este semestre já foi identificado. Atualize a página.");
    }
    if (action === "defer") {
      if (data.legacyIdentificationDeferred !== true) transaction.update(semester, { legacyIdentificationDeferred: true });
      return { deferred: true, changed: data.legacyIdentificationDeferred !== true };
    }
    if (nome > current || Number(nome.slice(0, 4)) < Number(current.slice(0, 4)) - lookback) {
      throw new HttpsError("invalid-argument", "O período está fora do intervalo permitido.");
    }
    // Creation reads and updates the same profile revision. Serialize both operations.
    const profile = await transaction.get(user);
    if (!profile.exists) throw new HttpsError("not-found", "Perfil do usuário não encontrado.");
    const list = await transaction.get(semesters);
    if (list.docs.some(doc => doc.id !== semesterId && normalize(doc.data().nome) === nome)) {
      throw new HttpsError("already-exists", "Este período já foi cadastrado. Selecione outro.");
    }
    const subjects = await transaction.get(semester.collection("materias"));
    const stored = await transaction.get(averageRef);
    const old = stored.data();
    const average = calculateSemesterAverage(semesterId, subjects.docs.map(doc => savedGrades(doc.data())));
    if (average || stored.exists) {
      const canonical = average ?? { semestre: semesterId, mediaGeral: null, completo: false };
      if (Object.keys(canonical).some(key => canonical[key] !== old?.[key])) {
        const archive = old?.mediaGeral != null && old.mediaGeral !== canonical.mediaGeral
          && !Object.hasOwn(old, "mediaGeralLegada") ? { mediaGeralLegada: old.mediaGeral } : {};
        transaction.set(averageRef, { ...canonical, ...archive }, { merge: true });
      }
    }
    transaction.update(semester, { nome, legacyIdentified: true });
    transaction.update(user, { semesterCreationRevision: FieldValue.increment(1) });
    return { nome, average, changed: true };
  });
}

module.exports = { migrateLegacySemester };
