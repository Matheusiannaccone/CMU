import { trackEvent } from "../firebase/analytics.js";

const RECAPTCHA_LOAD_TIMEOUT_MS = 15_000;

class RecaptchaLoadError extends Error {
  constructor(failureType) {
    super("Não foi possível carregar a verificação de segurança.");
    this.failureType = failureType;
  }
}

function waitForRecaptchaApi() {
  return new Promise((resolve, reject) => {
    let timeoutId = null;
    const script = document.querySelector("script[data-recaptcha-api]");

    const cleanup = () => {
      if (timeoutId !== null) clearTimeout(timeoutId);
      script?.removeEventListener("load", handleLoad);
      script?.removeEventListener("error", handleError);
    };

    const handleReady = () => {
      try {
        globalThis.grecaptcha.ready(() => {
          cleanup();
          resolve();
        });
      } catch (error) {
        cleanup();
        reject(error);
      }
    };

    function handleLoad() {
      if (typeof globalThis.grecaptcha === "undefined") {
        handleError();
        return;
      }

      handleReady();
    }

    function handleError() {
      cleanup();
      reject(new RecaptchaLoadError("unavailable"));
    }

    timeoutId = setTimeout(() => {
      cleanup();
      reject(new RecaptchaLoadError("timeout"));
    }, RECAPTCHA_LOAD_TIMEOUT_MS);

    if (typeof globalThis.grecaptcha !== "undefined") {
      handleReady();
      return;
    }

    if (!script) {
      handleError();
      return;
    }

    script.addEventListener("load", handleLoad, { once: true });
    script.addEventListener("error", handleError, { once: true });
  });
}

export async function executeRecaptcha(siteKey, action) {
  await waitForRecaptchaApi();
  return globalThis.grecaptcha.execute(siteKey, { action });
}

export async function verifyRecaptchaAttempt(siteKey, operation, verify) {
  try {
    const token = await executeRecaptcha(siteKey, operation);
    await verify({ token, action: operation });
  } catch (error) {
    let failureType = "unknown";
    if (error instanceof RecaptchaLoadError) failureType = error.failureType;
    else if (error?.code === "functions/permission-denied") failureType = "rejected";
    else if (error?.code === "functions/deadline-exceeded" || error?.name === "TimeoutError") {
      failureType = "timeout";
    } else if (error?.code === "functions/unavailable") failureType = "unavailable";
    void trackEvent("recaptcha_failure", { operation, failure_type: failureType });
    throw error;
  }
}

export function nativeRecaptchaErrorMessage(error, operation) {
  const code = error?.code;
  const rejected = ["auth/captcha-check-failed", "auth/invalid-recaptcha-token", "auth/invalid-recaptcha-action"].includes(code);
  const unavailable = ["auth/recaptcha-not-enabled", "auth/missing-recaptcha-token"].includes(code);
  if (!rejected && !unavailable) return undefined;

  if (operation) void trackEvent("recaptcha_failure", { operation, failure_type: rejected ? "rejected" : "unavailable" });
  return "Não foi possível concluir a verificação de segurança. Tente novamente.";
}
