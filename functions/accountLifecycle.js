const { HttpsError } = require("firebase-functions/v2/https");
const { FieldValue } = require("firebase-admin/firestore");
const { randomUUID } = require("node:crypto");

const deletionTimeout = 120;
const deletionLeaseMs = (deletionTimeout + 30) * 1000;

function deletionRef(db, uid) {
  return db.collection("accountDeletions").doc(uid);
}

async function assertAccountWritable(transaction, db, uid) {
  if ((await transaction.get(deletionRef(db, uid))).exists) {
    throw new HttpsError("permission-denied", "A conta está em processo de exclusão.");
  }
}

async function syncCanonicalEmail(db, accounts, uid, { email, checkProfile = false } = {}) {
  return db.runTransaction(async transaction => {
    await assertAccountWritable(transaction, db, uid);
    const ref = db.collection("usuarios_priv").doc(uid);
    const stored = await transaction.get(ref);
    const profile = checkProfile ? await transaction.get(db.collection("usuarios").doc(uid)) : null;
    // Read Auth after locking the private record. A retry or late event uses the current email.
    const { email: canonical } = await accounts.getUser(uid);
    if (!canonical || (email !== undefined && canonical.toLowerCase() !== email.trim().toLowerCase())) {
      throw new HttpsError("invalid-argument", "O e-mail informado não corresponde à conta autenticada.");
    }
    const changed = stored.data()?.email !== canonical;
    if (changed) {
      const data = { email: canonical, updatedAt: FieldValue.serverTimestamp() };
      if (!stored.exists) data.createdAt = FieldValue.serverTimestamp();
      transaction.set(ref, data, { merge: true });
    }
    const data = profile?.data();
    const needsProfile = profile ? ["nome", "sobrenome", "nascimento", "curso"].some(
      key => typeof data?.[key] !== "string" || !data[key].trim()
    ) : undefined;
    return { success: true, changed, ...(checkProfile ? { needsProfile } : {}) };
  });
}

async function releaseLease(db, ref, owner) {
  await db.runTransaction(async transaction => {
    const state = (await transaction.get(ref)).data();
    if (state?.owner === owner) transaction.update(ref, { owner: null, until: 0 });
  });
}

async function removeAccountData(db, accounts, uid, source) {
  const ref = deletionRef(db, uid);
  const profile = db.collection("usuarios").doc(uid);
  const privateProfile = db.collection("usuarios_priv").doc(uid);
  const owner = randomUUID();
  const state = await db.runTransaction(async transaction => {
    const existing = (await transaction.get(ref)).data();
    if (source === "auth" && existing?.cleared) {
      transaction.delete(ref);
      return "skip";
    }
    if (existing?.until > Date.now()) {
      // Background owners already have retries. An Auth delete that races an
      // HTTP owner must still retry if the HTTP request cannot complete.
      return source === "request" || (source === "auth" && existing.source === "request")
        ? "busy" : "skip";
    }
    // A profile event can arrive after the owner has legitimately recovered the profile.
    if (source === "profile" && (await transaction.get(profile)).exists) return "skip";
    const cleared = existing?.cleared === true;
    const removeAuth = source === "request" || existing?.removeAuth === true;
    transaction.set(ref, { owner, source, until: Date.now() + deletionLeaseMs, cleared, removeAuth });
    return { cleared, removeAuth };
  });
  if (state === "skip") return;
  if (state === "busy") {
    if (source === "request") throw new HttpsError("aborted", "A exclusão está em andamento. Tente novamente em instantes.");
    throw new Error("Account cleanup already in progress");
  }

  try {
    if (!state.cleared) {
      const publicProfile = await profile.get();
      if (publicProfile.exists) await profile.update({ accountDeleting: true });
      await db.recursiveDelete(profile);
      await db.runTransaction(async transaction => {
        transaction.delete(privateProfile);
        transaction.update(ref, { cleared: true });
      });
    }

    if (state.removeAuth && source !== "auth") {
      // Keep Auth available until the data has been erased. The Auth event can
      // finish cleanup if the process stops immediately after deleting the user.
      try {
        await accounts.deleteUser(uid);
      } catch (error) {
        if (error.code !== "auth/user-not-found") throw error;
      }
      if (source === "request") {
        await releaseLease(db, ref, owner);
        return;
      }
    }
    await ref.delete();
  } catch (error) {
    await releaseLease(db, ref, owner);
    throw error;
  }
}

async function handleDeleteAccount(db, accounts, req, res) {
  if (req.method !== "POST") {
    res.set("Allow", "POST");
    return res.status(405).send("Método não permitido.");
  }
  const token = /^Bearer ([^\s]+)$/.exec(req.headers.authorization ?? "")?.[1];
  if (!token) return res.status(401).send("Não autorizado.");
  if (req.body && (typeof req.body !== "object" || Array.isArray(req.body) || Object.keys(req.body).length)) {
    return res.status(400).send("Requisição inválida.");
  }

  let claims;
  try {
    claims = await accounts.verifyIdToken(token, true);
  } catch {
    return res.status(401).send("Sessão inválida. Entre novamente.");
  }
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(claims.auth_time) || claims.auth_time > now || now - claims.auth_time > 300) {
    return res.status(403).send("Confirme sua senha novamente para excluir a conta.");
  }
  try {
    await removeAccountData(db, accounts, claims.uid, "request");
    return res.status(200).send("Conta excluída com sucesso.");
  } catch (error) {
    if (error.code === "aborted") return res.status(409).send(error.message);
    console.error("Falha na exclusão de conta", error.code ?? "internal");
    return res.status(503).send("Não foi possível concluir a exclusão agora. Tente novamente.");
  }
}

module.exports = {
  assertAccountWritable, deletionTimeout, handleDeleteAccount, removeAccountData, syncCanonicalEmail,
};
