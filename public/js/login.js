// js/login.js
import { auth } from "../firebase/auth.js";
import { functions } from "../firebase/functions.js";
import { signInWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js";
import { nativeRecaptchaErrorMessage, verifyRecaptchaAttempt } from "./recaptcha.js";
import { operationDuration, trackAuthFormStart, trackEvent, trackOperationFailure } from "../firebase/analytics.js";
import { completionPage, syncEmail } from "./accountProfile.js";

const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const loginBtn = document.getElementById("loginBtn");
const loginForm = document.getElementById("loginForm");
const message = document.getElementById("message");
let loginCompleted = false;

const SITE_KEY = "6Lc0Vz8sAAAAAOUH3njQ74YzthLcezzX1K_y4gi8";

trackAuthFormStart(loginForm, "login_start");

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (loginBtn.disabled || loginCompleted) return;
  const startedAt = performance.now();
  void trackEvent("login_attempt");
  const email = emailInput.value.trim();
  const password = passwordInput.value.trim();

  if (!email || !password) {
    message.textContent = "Preencha todos os campos.";
    message.dataset.state = "error";
    return;
  }

  loginBtn.disabled = true;
  let authenticating = false;

  try {
    const verifyRecaptcha = httpsCallable(functions, 'verifyRecaptcha');
    await verifyRecaptchaAttempt(SITE_KEY, "login", verifyRecaptcha);

    authenticating = true;
    await signInWithEmailAndPassword(auth, email, password);
    authenticating = false;
    loginCompleted = true;
    await trackEvent("login", { method: "email", duration_ms: operationDuration(startedAt) });
    message.textContent = "Login realizado com sucesso!";
    message.dataset.state = "success";

    const account = await syncEmail({ checkProfile: true }).catch(() => null);
    setTimeout(() => {
      window.location.href = account?.data.needsProfile ? completionPage : "index.html";
    }, 1000);

  } catch (error) {
    if (authenticating) {
      void trackEvent("login_failure", { duration_ms: operationDuration(startedAt) });
      trackOperationFailure("login", error);
    }
    const securityMessage = authenticating ? nativeRecaptchaErrorMessage(error, "login") : undefined;
    message.textContent = securityMessage ?? error.message;
    message.dataset.state = "error";
  } finally {
    loginBtn.disabled = false;
  }
});
