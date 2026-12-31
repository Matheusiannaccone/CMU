//functions/index.js
const { onRequest, onCall, HttpsError } = require("firebase-functions/v2/https");
const functions = require("firebase-functions/v1");
const { onDocumentDeleted } = require("firebase-functions/firestore");
const { defineSecret } = require("firebase-functions/params");
const { FieldValue } = require("firebase-admin/firestore");
const admin = require("firebase-admin");
const { saveSemesterGrades } = require("./semesterGrades");
const { migrateLegacySemester } = require("./legacySemester");
const {
  assertAccountWritable, deletionTimeout, handleDeleteAccount, removeAccountData, syncCanonicalEmail,
} = require("./accountLifecycle");


admin.initializeApp();
const db = admin.firestore();

const isFunctionsEmulator = process.env.FUNCTIONS_EMULATOR === "true";
const academicCallableOptions = {
  region: "southamerica-east1",
  enforceAppCheck: !isFunctionsEmulator && process.env.CMU_APP_CHECK_ACADEMICO === "true",
};

exports.saveSemesterGrades = onCall(
  academicCallableOptions,
  request => saveSemesterGrades(db, request)
);


const RECAPTCHA_SECRET = defineSecret("RECAPTCHA_SECRET");

// Centraliza a criação e serializa as alterações de quantidade por usuário.
const MAX_SEMESTERS = 20;
const SEMESTER_LOOKBACK_YEARS = 10;
const semesterCalendar = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "numeric",
});

function normalizeSemesterPeriod(value) {
  if (typeof value !== "string") return null;
  const parts = /^(\d{4})\s*[/-]\s*0?([12])$/.exec(value.trim());
  return parts ? `${parts[1]}/${parts[2]}` : null;
}

function currentSemesterPeriod() {
  const parts = semesterCalendar.formatToParts(new Date());
  const year = parts.find(part => part.type === "year").value;
  const month = Number(parts.find(part => part.type === "month").value);
  return `${year}/${month <= 6 ? 1 : 2}`;
}

exports.migrateLegacySemester = onCall(
  academicCallableOptions,
  request => migrateLegacySemester(db, request, currentSemesterPeriod(), normalizeSemesterPeriod, SEMESTER_LOOKBACK_YEARS)
);

exports.createSemester = onCall(
  academicCallableOptions,
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Usuário não autenticado");
    }

    const initialize = request.data?.initialize === true;
    const currentPeriod = currentSemesterPeriod();
    const nome = initialize ? currentPeriod : normalizeSemesterPeriod(request.data?.nome);
    if (!nome) {
      throw new HttpsError("invalid-argument", 'Use o formato "aaaa/1" ou "aaaa/2".');
    }
    if (nome > currentPeriod) {
      throw new HttpsError("invalid-argument", "Não é possível cadastrar um semestre futuro.");
    }
    const minYear = Number(currentPeriod.slice(0, 4)) - SEMESTER_LOOKBACK_YEARS;
    if (Number(nome.slice(0, 4)) < minYear) {
      throw new HttpsError("invalid-argument", `Não é possível cadastrar semestres anteriores a ${minYear}.`);
    }

    const userRef = db.collection("usuarios").doc(request.auth.uid);
    const semestresRef = userRef.collection("semestres");
    const semestreRef = semestresRef.doc();

    return db.runTransaction(async (transaction) => {
      await assertAccountWritable(transaction, db, request.auth.uid);
      const userSnap = await transaction.get(userRef);
      if (!userSnap.exists) {
        throw new HttpsError("not-found", "Perfil do usuário não encontrado");
      }

      const semestresSnap = await transaction.get(semestresRef.limit(initialize ? 1 : MAX_SEMESTERS));
      if (initialize && semestresSnap.size > 0) {
        const existing = semestresSnap.docs[0];
        return { id: existing.id, nome: existing.data().nome ?? "Semestre sem nome", created: false };
      }
      if (semestresSnap.docs.some(doc => normalizeSemesterPeriod(doc.data().nome) === nome)) {
        throw new HttpsError("already-exists", "Este semestre já está cadastrado.");
      }
      if (semestresSnap.size >= MAX_SEMESTERS) {
        throw new HttpsError("resource-exhausted", "Limite de 20 semestres atingido.");
      }

      transaction.create(semestreRef, { nome, createdAt: FieldValue.serverTimestamp() });
      transaction.update(userRef, { semesterCreationRevision: FieldValue.increment(1) });
      return { id: semestreRef.id, nome, created: true };
    });
  }
);

// Verificação do reCAPTCHA v3
exports.verifyRecaptcha = onCall(
  { 
    secrets: [RECAPTCHA_SECRET],
    region: "southamerica-east1"
  }, 
  async (request) => {
  const { token, action } = request.data;

  if (isFunctionsEmulator) {
    return {
      success: true,
      score: 1,
    };
  }

  const response = await fetch(
    "https://www.google.com/recaptcha/api/siteverify",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: `secret=${RECAPTCHA_SECRET.value()}&response=${token}`,
    }
  );

  const result = await response.json();

  if (!result.success) {
    throw new HttpsError(
      "permission-denied",
      "Falha na verificação do reCAPTCHA"
    );
  }

  if (result.action !== action ) {
    throw new HttpsError(
      "permission-denied",
      "Ação inválida"
    );
  }

  if (result.score < 0.7) {
    throw new HttpsError(
      "permission-denied",
      "Atividade suspeita detectada"
    );
  }

  return {
    success: true,
    score: result.score
  }
});

exports.syncEmail = onCall({
  region: "southamerica-east1",
  enforceAppCheck: !isFunctionsEmulator && process.env.CMU_APP_CHECK_PERFIL === "true",
}, async request => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Usuário não autenticado.");
  const data = request.data ?? {};
  if (typeof data !== "object" || Array.isArray(data)
    || Object.keys(data).some(key => key !== "email" && key !== "checkProfile")
    || ("email" in data && (typeof data.email !== "string" || !data.email.trim() || data.email.length > 254))
    || ("checkProfile" in data && typeof data.checkProfile !== "boolean")) {
    throw new HttpsError("invalid-argument", "Dados de sincronização inválidos.");
  }
  try {
    return await syncCanonicalEmail(db, admin.auth(), request.auth.uid, data);
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    if (error.code === "auth/user-not-found") throw new HttpsError("unauthenticated", "Conta não encontrada.");
    console.error("Falha na sincronização de e-mail", error.code ?? "internal");
    throw new HttpsError("unavailable", "A sincronização não foi concluída. Tente novamente.");
  }
});

exports.onUserCreated = functions.region("southamerica-east1").auth.user().onCreate(async user => {
  if (!user.email) return;
  try {
    await syncCanonicalEmail(db, admin.auth(), user.uid);
  } catch (error) {
    if (!["auth/user-not-found", "permission-denied"].includes(error.code)) {
      console.error("Falha na inicialização do perfil privado", error.code ?? "internal");
    }
  }
});

exports.deleteAccount = onRequest({
  region: "southamerica-east1",
  timeoutSeconds: deletionTimeout,
  cors: [/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/, /^https:\/\/calculadora-medias-universitarias(?:-[a-z0-9-]+)?\.vercel\.app$/],
}, (req, res) => handleDeleteAccount(db, admin.auth(), req, res));

exports.deleteUserData = onDocumentDeleted(
  { document: "usuarios/{uid}", region: "southamerica-east1", timeoutSeconds: deletionTimeout, retry: true },
  async event => {
    if (!event.data?.data()?.accountDeleting) {
      await removeAccountData(db, admin.auth(), event.params.uid, "profile");
    }
  }
);

exports.onUserDeleted = functions.region("southamerica-east1")
  .runWith({ timeoutSeconds: deletionTimeout, failurePolicy: true })
  .auth.user().onDelete(user => removeAccountData(db, admin.auth(), user.uid, "auth"));
