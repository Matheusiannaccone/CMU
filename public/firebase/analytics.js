import { app, isDev, isProd, isLocalhost } from "./app.js";
import {
  initializeAnalytics,
  isSupported,
  logEvent,
  setAnalyticsCollectionEnabled
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-analytics.js";

const OPT_OUT_KEY = "cmu_analytics_opt_out";
const LEGACY_KEY = "cmu_analytics_consent";
const NOTICE_KEY = "cmu_analytics_notice_dismissed";
const COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
const isPreview = /^calculadora-medias-universitarias-[a-z0-9-]+\.vercel\.app$/
  .test(window.location.hostname);
const allowed = isProd || (isDev && (isLocalhost || isPreview));

const pageTitles = {
  "/index.html": "Início",
  "/cadastro.html": "Criar conta",
  "/login.html": "Entrar",
  "/usuario.html": "Perfil",
  "/sobre.html": "Sobre",
  "/contato.html": "Contato",
  "/privacidade.html": "Política de Privacidade",
  "/404.html": "Página não encontrada"
};
const requestedPath = window.location.pathname === "/" ? "/index.html" : window.location.pathname;
const pagePath = Object.hasOwn(pageTitles, requestedPath) ? requestedPath : "/404.html";
const pageContext = {
  page_title: pageTitles[pagePath],
  page_location: window.location.origin + pagePath,
  page_referrer: "",
  page_path: pagePath
};

const eventParameters = {
  sign_up: { method: "email" },
  login: { method: "email" },
  calculate_af: {},
  save_grades: {},
  update_profile: {}
};

let analyticsPromise;
let analytics;
let preferenceForThisPage;
let pageViewSent = false;
let refreshPanel;

function isOptedOut() {
  if (preferenceForThisPage !== undefined) return preferenceForThisPage;
  try {
    const preference = localStorage.getItem(OPT_OUT_KEY);
    if (preference !== null) return preference !== "false";
    if (localStorage.getItem(LEGACY_KEY) !== "denied") return false;
    localStorage.setItem(OPT_OUT_KEY, "true");
    return true;
  } catch {
    return true;
  }
}

function removeAnalyticsCookies() {
  const streamCookie = app.options.measurementId?.replace(/^G-/, "_ga_");
  for (const name of ["_ga", streamCookie].filter(Boolean)) {
    const expiry = `${name}=; Max-Age=0; Path=/`;
    document.cookie = expiry;
    document.cookie = `${expiry}; Domain=${window.location.hostname}`;
  }
}

function stopCollection() {
  // Também cobre uma configuração do Google tag ainda pendente no SDK.
  window[`ga-disable-${app.options.measurementId}`] = true;
  if (analytics) setAnalyticsCollectionEnabled(analytics, false);
  try {
    removeAnalyticsCookies();
  } catch {
    // Alguns navegadores também bloqueiam a escrita de cookies.
  }
  pageViewSent = false;
}

async function startCollection() {
  if (!allowed || isOptedOut()) return null;

  analyticsPromise ??= isSupported()
    .then(supported => {
      if (!supported || isOptedOut()) return null;
      window[`ga-disable-${app.options.measurementId}`] = false;
      return initializeAnalytics(app, {
        config: {
          ...pageContext,
          send_page_view: false,
          allow_google_signals: false,
          allow_ad_personalization_signals: false,
          cookie_domain: "none",
          cookie_expires: COOKIE_MAX_AGE,
          cookie_update: false
        }
      });
    })
    .catch(() => null);

  analytics = await analyticsPromise;
  if (!analytics) {
    analyticsPromise = undefined;
    return null;
  }
  if (isOptedOut()) {
    stopCollection();
    return null;
  }

  setAnalyticsCollectionEnabled(analytics, true);
  if (!pageViewSent) {
    pageViewSent = true;
    logEvent(analytics, "page_view", pageContext);
  }
  return analytics;
}

export async function trackEvent(eventName) {
  if (!Object.hasOwn(eventParameters, eventName)) return;
  try {
    const instance = await startCollection();
    if (instance && !isOptedOut()) {
      logEvent(instance, eventName, { ...pageContext, ...eventParameters[eventName] });
    }
  } catch {
    // A medição é opcional para a aplicação.
  }
}

function applyPreference() {
  if (isOptedOut()) stopCollection();
  else void startCollection().catch(() => {});
  refreshPanel?.();
}

function setPreference(optOut) {
  preferenceForThisPage = optOut;
  let saved = false;
  try {
    localStorage.setItem(OPT_OUT_KEY, String(optOut));
    preferenceForThisPage = undefined;
    saved = true;
  } catch {
    // A oposição continua valendo nesta página se não for possível gravá-la.
  }
  applyPreference();
  return saved;
}

function noticeDismissed() {
  try {
    return localStorage.getItem(NOTICE_KEY) === "true";
  } catch {
    return false;
  }
}

function showAnalyticsPreferences(opener) {
  const existing = document.getElementById("cmuAnalyticsBanner");
  if (existing) {
    if (!opener) return;
    existing.remove();
  }

  const banner = document.createElement("section");
  banner.id = "cmuAnalyticsBanner";
  banner.className = "cmu-analytics-banner";
  banner.setAttribute("aria-labelledby", "cmuAnalyticsBannerTitle");
  banner.innerHTML = `
    <div class="cmu-analytics-banner__content">
      <strong id="cmuAnalyticsBannerTitle">Análise de uso do CMU</strong>
      <p>Usamos o Google Analytics para medir como o CMU é utilizado e melhorar a plataforma.
        Você pode usar a calculadora com a análise desativada e mudar sua preferência a qualquer momento.</p>
      <p role="status" data-analytics-status></p>
      <a href="/privacidade.html#google-analytics">Política de Privacidade</a>
    </div>
    <div class="cmu-analytics-banner__actions">
      <button type="button" data-analytics-toggle></button>
      <button type="button" data-analytics-close>Fechar aviso</button>
    </div>
  `;

  const toggle = banner.querySelector("[data-analytics-toggle]");
  const close = banner.querySelector("[data-analytics-close]");
  const status = banner.querySelector("[data-analytics-status]");
  let persistenceFailed = false;

  refreshPanel = () => {
    const optedOut = isOptedOut();
    status.textContent = (optedOut ? "Preferência atual: análise desativada." :
      "Preferência atual: análise habilitada.") + (persistenceFailed
      ? " O navegador não salvou a alteração. Ela vale apenas nesta página."
      : "");
    toggle.textContent = optedOut ? "Reativar análise" : "Desativar análise";
  };

  toggle.addEventListener("click", () => {
    persistenceFailed = !setPreference(!isOptedOut());
    refreshPanel();
  });

  const dismiss = () => {
    try {
      localStorage.setItem(NOTICE_KEY, "true");
    } catch {
      // Fechar o aviso funciona mesmo sem armazenamento.
    }
    banner.remove();
    refreshPanel = undefined;
    opener?.focus();
  };

  close.addEventListener("click", dismiss);
  banner.addEventListener("keydown", event => {
    if (event.key === "Escape") dismiss();
  });

  refreshPanel();
  document.body.appendChild(banner);
  if (opener) {
    close.textContent = "Fechar preferências";
    toggle.focus();
  }
}

function initialize() {
  if (!allowed) return;
  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = "/styles/analytics-consent.css";
  document.head.appendChild(stylesheet);

  for (const button of document.querySelectorAll("[data-analytics-preferences]")) {
    button.hidden = false;
    button.addEventListener("click", () => showAnalyticsPreferences(button));
  }

  applyPreference();
  if (!noticeDismissed() && !isOptedOut()) showAnalyticsPreferences();

  window.addEventListener("storage", event => {
    if (event.key === OPT_OUT_KEY || event.key === LEGACY_KEY || event.key === null) {
      applyPreference();
    }
  });
  window.addEventListener("pageshow", applyPreference);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initialize, { once: true });
} else {
  initialize();
}
