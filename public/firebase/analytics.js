import { app, isDev, isProd, isLocalhost } from "./app.js";
import {
  getAnalytics,
  isSupported,
  logEvent,
  setAnalyticsCollectionEnabled
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-analytics.js";

const CONSENT_KEY = "cmu_analytics_consent";
const isVercel = window.location.hostname.endsWith(".vercel.app") && !isProd;

let analyticsPromise = null;
let analyticsInstance = null;

function isAnalyticsAllowed() {
  return (isProd || (isDev && (isLocalhost || isVercel)));
}

function readConsent() {
  try {
    return window.localStorage.getItem(CONSENT_KEY);
  } catch {
    return null;
  }
}

async function getAnalyticsInstance() {
  if (!isAnalyticsAllowed() || readConsent() !== "granted") {
    return null;
  }

  if (!analyticsPromise) {
    analyticsPromise = isSupported()
      .then((supported) => (supported ? getAnalytics(app) : null))
      .catch((error) => {
        console.warn("CMU Analytics indisponível:", error);
        return null;
      });
  }

  analyticsInstance = await analyticsPromise;

  if (!analyticsInstance) {
    return null;
  }

  if (readConsent() !== "granted") {
    setAnalyticsCollectionEnabled(analyticsInstance, false);
    return null;
  }

  setAnalyticsCollectionEnabled(analyticsInstance, true);
  return analyticsInstance;
}

export async function trackEvent(eventName, eventParams = {}) {
  if (
    typeof eventName !== "string" ||
    !eventName ||
    !isAnalyticsAllowed() ||
    readConsent() !== "granted"
  ) {
    return;
  }

  try {
    const analytics = await getAnalyticsInstance();

    if (!analytics || readConsent() !== "granted") {
      return;
    }

    logEvent(analytics, eventName, eventParams);
  } catch (error) {
    console.warn("Falha ao registrar evento no Analytics:", error);
  }
}

function storeConsent(value) {
  try {
    window.localStorage.setItem(CONSENT_KEY, value);
    return true;
  } catch {
    return false;
  }
}

function ensureStylesheet() {
  if (document.querySelector("link[data-cmu-analytics-styles]")) {
    return;
  }

  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = "/styles/analytics-consent.css";
  stylesheet.dataset.cmuAnalyticsStyles = "true";
  document.head.appendChild(stylesheet);
}

function showAnalyticsPreferences() {
  if (!isAnalyticsAllowed()) {
    return;
  }

  if (document.getElementById("cmuAnalyticsBanner")) {
    return;
  }

  const banner = document.createElement("section");
  banner.id = "cmuAnalyticsBanner";
  banner.className = "cmu-analytics-banner";
  banner.setAttribute("role", "dialog");
  banner.setAttribute("aria-labelledby", "cmuAnalyticsBannerTitle");
  banner.innerHTML = `
    <div class="cmu-analytics-banner__content">
      <strong id="cmuAnalyticsBannerTitle">Ajude a melhorar o CMU</strong>
      <p>
        Podemos usar o Google Analytics para entender quais páginas e recursos
        são mais utilizados. A análise é opcional e não é necessária para usar
        a calculadora. Não enviamos nomes, e-mails, senhas ou notas ao Analytics.
      </p>
      <a href="/privacidade.html">Leia a Política de Privacidade</a>
    </div>
    <div class="cmu-analytics-banner__actions">
      <button type="button" data-analytics-consent="denied">Recusar</button>
      <button type="button" data-analytics-consent="granted">Aceitar análise</button>
    </div>
  `;

  document.body.appendChild(banner);

  banner
    .querySelector('[data-analytics-consent="granted"]')
    .addEventListener("click", async () => {
      const wasInitialized = Boolean(analyticsInstance);
      storeConsent("granted");
      banner.remove();

      const analytics = await getAnalyticsInstance();

      // getAnalytics envia a visualização inicial ao ser inicializado.
      // Se a coleta já existia e foi reativada, registramos a visualização atual.
      if (wasInitialized && analytics) {
        logEvent(analytics, "page_view", {
          page_title: document.title,
          page_location: window.location.href,
          page_path: window.location.pathname
        });
      }
    });

  banner
    .querySelector('[data-analytics-consent="denied"]')
    .addEventListener("click", () => {
      storeConsent("denied");

      if (analyticsInstance) {
        setAnalyticsCollectionEnabled(analyticsInstance, false);
      }

      banner.remove();
    });
}

function initializeAnalytics() {
  if (!isAnalyticsAllowed()) {
    return;
  }

  document
    .getElementById("analyticsPreferencesBtn")
    ?.addEventListener("click", showAnalyticsPreferences);

  const consent = readConsent();

  if (consent === "granted") {
    void getAnalyticsInstance();
  } else if (consent !== "denied") {
    showAnalyticsPreferences();
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeAnalytics, {
    once: true
  });
} else {
  initializeAnalytics();
}
