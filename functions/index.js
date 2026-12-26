//functions/index.js
const { onRequest, onCall, HttpsError } = require("firebase-functions/v2/https");
const functions = require("firebase-functions/v1");
const { onDocumentDeleted } = require("firebase-functions/firestore");
const { defineSecret } = require("firebase-functions/params");
const { FieldValue } = require("firebase-admin/firestore");
const admin = require("firebase-admin");


admin.initializeApp();
const db = admin.firestore();


const RECAPTCHA_SECRET = defineSecret("RECAPTCHA_SECRET");
const isFunctionsEmulator = process.env.FUNCTIONS_EMULATOR === "true";

async function deleteUserAcademicData(uid) {
  const userRef = db.collection("usuarios").doc(uid);
  await db.recursiveDelete(userRef);
}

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

exports.createSemester = onCall(
  { region: "southamerica-east1" },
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

exports.syncEmail = onCall(
  { region: "southamerica-east1" },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Usuário não autenticado");
    }

    const requestedEmail = request.data?.email;

    if (typeof requestedEmail !== "string" || !requestedEmail.trim()) {
      throw new HttpsError("invalid-argument", "Email é obrigatório");
    }

    try {
      const uid = request.auth.uid;
      const userRecord = await admin.auth().getUser(uid);
      const authEmail = userRecord.email;

      if (!authEmail) {
        throw new HttpsError(
          "internal",
          "A conta autenticada não possui email"
        );
      }

      if (requestedEmail.trim().toLowerCase() !== authEmail.toLowerCase()) {
        throw new HttpsError(
          "invalid-argument",
          "O email informado não corresponde à conta autenticada"
        );
      }

      await db.collection("usuarios_priv").doc(uid).set(
        {
          email: authEmail,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return { success: true };
    } catch (error) {
      if (error instanceof HttpsError) {
        throw error;
      }

      console.error("Erro ao sincronizar email:", error);
      throw new HttpsError("internal", "Erro ao sincronizar email");
    }
  }
);

exports.onUserCreated = functions
  .region("southamerica-east1")
  .auth.user()
  .onCreate(async (user) => {
    const { uid, email } = user;

    if (!email) return;

    try{
      await db.collection("usuarios_priv").doc(uid).set({
        email: email,
        createdAt: FieldValue.serverTimestamp(),
      });

      console.log("Usuário privado criado:", uid);
    } catch (error) {
      console.error("Erro ao criar usuário privado:", error);
    }
  }
);


exports.deleteAccount = onRequest(
  { region: "southamerica-east1" },
  async (req, res) => {
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith("Bearer ")) {
      return res.status(401).send("Não autorizado");
    }

    try {
      const idToken = authHeader.split("Bearer ")[1];
      const decodedToken = await admin.auth().verifyIdToken(idToken);
      const uid = decodedToken.uid;

      await deleteUserAcademicData(uid);

      await admin.auth().deleteUser(uid);

      res.send("Conta deletada com sucesso");
    } catch (err) {
      console.error("Erro ao deletar conta:", err);
      res.status(500).send("Erro ao deletar conta");
    }
  }
)

exports.deleteUserData = onDocumentDeleted(
  { document: "usuarios/{uid}", region: "southamerica-east1" },
  async (event) => {
    const uid = event.params.uid;
    
    if (!uid) {
      throw new Error("invalid-argument", "UID é obrigatório");
    }
    
    // Também cobre exclusões do documento feitas fora de deleteAccount.
    await deleteUserAcademicData(uid);

    await db.collection("usuarios_priv").doc(uid).delete();
  }
);
