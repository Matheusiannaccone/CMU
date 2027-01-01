import { db } from "../firebase/firestore.js";
import { functions } from "../firebase/functions.js";
import { doc, runTransaction } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js";

export const syncEmail = httpsCallable(functions, "syncEmail");
export const completionPage = "cadastro.html?completar=1";

export async function completeProfile(user, profile) {
  await syncEmail({});
  const ref = doc(db, "usuarios", user.uid);
  return runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) {
      transaction.set(ref, { ...profile, mediaMinima: "5" });
      return true;
    }
    const existing = snapshot.data();
    const missing = Object.fromEntries(Object.entries(profile).filter(([key]) =>
      typeof existing[key] !== "string" || !existing[key].trim()));
    if (!Object.keys(missing).length) return false;
    transaction.update(ref, missing);
    return true;
  });
}
