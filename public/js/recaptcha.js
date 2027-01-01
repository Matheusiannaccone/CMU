import { trackEvent } from "../firebase/analytics.js";

export function nativeRecaptchaErrorMessage(error, operation) {
  const code = error?.code;
  const rejected = ["auth/captcha-check-failed", "auth/invalid-recaptcha-token", "auth/invalid-recaptcha-action"].includes(code);
  const unavailable = ["auth/recaptcha-not-enabled", "auth/missing-recaptcha-token"].includes(code);
  if (!rejected && !unavailable) return undefined;

  if (operation) void trackEvent("recaptcha_failure", { operation, failure_type: rejected ? "rejected" : "unavailable" });
  return "Não foi possível concluir a verificação de segurança. Tente novamente.";
}
