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

const organicSources = {
  "google.com": "google",
  "google.com.br": "google",
  "bing.com": "bing",
  "duckduckgo.com": "duckduckgo",
  "search.yahoo.com": "yahoo"
};
const socialSources = {
  "facebook.com": "facebook",
  "instagram.com": "instagram",
  "linkedin.com": "linkedin",
  "t.co": "twitter",
  "x.com": "twitter"
};
const campaignSources = {
  instagram: "social",
  facebook: "social",
  linkedin: "social",
  newsletter: "email",
  parceiro: "referral"
};

function getAcquisitionConfig() {
  const query = new URLSearchParams(window.location.search);
  const source = query.get("utm_source");
  const medium = query.get("utm_medium");
  if (query.get("utm_campaign") === "cmu_divulgacao" &&
      Object.hasOwn(campaignSources, source) && campaignSources[source] === medium) {
    return {
      campaign_name: "cmu_divulgacao",
      campaign_source: source,
      campaign_medium: campaignSources[source]
    };
  }

  if (!document.referrer) return {};
  let referrer;
  try {
    referrer = new URL(document.referrer);
  } catch {
    return {};
  }
  if (!["http:", "https:"].includes(referrer.protocol) ||
      referrer.hostname === window.location.hostname) return {};

  const host = referrer.hostname.replace(/^(www\.|m\.|l\.|lm\.)/, "");
  if (Object.hasOwn(organicSources, host)) {
    return { campaign_source: organicSources[host], campaign_medium: "organic" };
  }
  if (Object.hasOwn(socialSources, host)) {
    return { campaign_source: socialSources[host], campaign_medium: "social" };
  }
  // Agrupa os demais links sem revelar o domínio de origem.
  return { campaign_source: "external", campaign_medium: "referral" };
}

const navigationDestinations = {
  "/": "home",
  "/index.html": "home",
  "/sobre.html": "about",
  "/contato.html": "contact",
  "/privacidade.html": "privacy",
  "/login.html": "login",
  "/cadastro.html": "signup",
  "/usuario.html": "user"
};
const navigationAreas = {
  header: ["login", "signup", "user"],
  auth: ["login", "signup"],
  main_menu: ["home", "about", "contact", "privacy"],
  footer: ["about", "contact", "privacy"],
  calculator_help: ["about"]
};

const eventParameters = {
  sign_up: { method: "email" },
  update_profile: {},
  sign_up_start: {},
  sign_up_attempt: {},
  sign_up_validation_error: {},
  login_start: {},
  login_attempt: {},
  not_found_recovery_click: {},
  logout: {},
  logout_failure: {},
  save_grades_attempt: {},
  save_grades_unauthenticated: {},
  profile_update_attempt: {},
  minimum_grade_preference_changed: {},
  calculator_start: {},
  subject_add: {},
  subject_remove: {},
  as_calculation_used: {},
  af_config_load_failure: {},
  legacy_semester_prompt_view: {},
  legacy_semester_warning_view: {},
  legacy_semester_deferred: {},
  legacy_semester_identify_attempt: {}
};

const networkOperations = ["login", "signup", "load_semester", "save_semester", "update_profile"];
const firestoreOperations = ["load_semester", "save_semester", "update_profile"];
const isDuration = value => Number.isSafeInteger(value) && value >= 100 && value % 100 === 0;

const featureEventParameters = {
  login: { method: ["email"], duration_ms: isDuration },
  login_failure: { duration_ms: isDuration },
  recaptcha_failure: {
    operation: ["signup", "login"],
    failure_type: ["rejected", "timeout", "unavailable", "unknown"]
  },
  firestore_permission_denied: { operation: firestoreOperations },
  network_failure: {
    operation: networkOperations,
    failure_type: ["offline", "timeout", "connection", "unknown"]
  },
  javascript_action_failure: { operation: [...networkOperations, "calculate_af"] },
  semester_load_performance: {
    duration_ms: isDuration, result: ["success", "failure"],
    load_source: value => value === undefined || ["initial", "manual_switch", "after_create"].includes(value)
  },
  sign_up_failure: { failure_stage: ["account_creation", "profile_creation"] },
  auth_page_switch: { from_page: ["login", "signup"], to_page: ["login", "signup"] },
  save_grades: {
    save_type: ["first_save", "update_existing"], duration_ms: isDuration,
    save_result: ["changed", "unchanged"], subject_count_band: ["up_to_8", "9_to_11", "12"]
  },
  save_grades_failure: { save_failure_reason: ["no_semester", "validation", "conflict", "technical"] },
  account_feature_blocked: { feature: ["semester_selector", "global_average"] },
  academic_limit_reached: {
    limit_type: ["subjects_guest", "subjects_signed_in", "semesters_signed_in"], result: ["reached", "blocked"]
  },
  semester_created: {
    creation_mode: ["automatic", "manual"],
    semester_count_band: value => value === undefined || ["one", "multiple"].includes(value)
  },
  global_average_mode_changed: { mode: ["complete_only", "include_current"] },
  legacy_semester_identified: { migration_source: ["initial_prompt", "warning_return", "semester_selector"] },
  grade_field_used: { field_name: ["ac1", "ac2", "af", "ag", "as"] },
  calculate_af: { minimum_mode: ["default", "custom"] },
  theme_change: {
    theme_name: ["default", "gold", "blue-tech", "green", "rose", "crimson", "midnight", "cyber"]
  },
  theme_mode_change: { mode: ["light", "dark"] }
};

let analyticsPromise;
let analytics;
let preferenceForThisPage;
let refreshPanel;
const documentEvents = new Set();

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
}

async function startCollection() {
  if (!allowed || isOptedOut()) return null;

  analyticsPromise ??= isSupported()
    .then(supported => {
      if (!supported || isOptedOut()) return null;
      const config = {
        ...pageContext,
        ...getAcquisitionConfig(),
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        cookie_domain: "none",
        cookie_expires: COOKIE_MAX_AGE,
        cookie_update: false
      };

      // O primeiro page_view da tag pode sair antes do config do Firebase.
      // Define o contexto antes de carregar a tag e deixa a visualização a cargo dela.
      window.dataLayer ??= [];
      function gtag() {
        window.dataLayer.push(arguments);
      }
      gtag("set", config);

      window[`ga-disable-${app.options.measurementId}`] = false;
      return initializeAnalytics(app, { config: { ...config, send_page_view: true } });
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
  return analytics;
}

export async function trackEvent(eventName, parameters = {}) {
  if (typeof eventName !== "string") return;
  let payload;
  if (eventName === "navigation_click") {
    const { navigation_area, destination } = parameters ?? {};
    if (typeof navigation_area !== "string" || !Object.hasOwn(navigationAreas, navigation_area) ||
        !navigationAreas[navigation_area].includes(destination)) return;
    payload = { navigation_area, destination };
  } else if (Object.hasOwn(featureEventParameters, eventName)) {
    payload = {};
    for (const [key, rule] of Object.entries(featureEventParameters[eventName])) {
      const value = parameters?.[key];
      if (!(typeof rule === "function" ? rule(value) : rule.includes(value))) return;
      if (value !== undefined) payload[key] = value;
    }
    if (eventName === "auth_page_switch" && payload.from_page === payload.to_page) return;
  } else {
    if (!Object.hasOwn(eventParameters, eventName)) return;
    payload = eventParameters[eventName];
  }
  const once = eventName === "account_feature_blocked" || eventName === "academic_limit_reached";
  const key = once ? JSON.stringify([eventName, payload]) : null;
  if (once && (!allowed || isOptedOut() || documentEvents.has(key))) return;
  if (once) documentEvents.add(key);
  let sent = false;
  try {
    const instance = await startCollection();
    if (instance && !isOptedOut()) {
      logEvent(instance, eventName, { ...pageContext, ...payload });
      sent = true;
    }
  } catch {
    // A medição é opcional para a aplicação.
  } finally {
    if (once && !sent) documentEvents.delete(key);
  }
}

export function operationDuration(startedAt) {
  return Math.max(100, Math.round((performance.now() - startedAt) / 100) * 100);
}

export function trackOperationFailure(operation, error) {
  const code = error?.code;
  if ((firestoreOperations.includes(operation) &&
      (code === "permission-denied" || code === "firestore/permission-denied")) ||
      (operation === "save_semester" && code === "functions/permission-denied")) {
    void trackEvent("firestore_permission_denied", { operation });
    return;
  }

  let failureType;
  if (["deadline-exceeded", "firestore/deadline-exceeded", "functions/deadline-exceeded", "auth/timeout"]
    .includes(code) || error?.name === "TimeoutError") {
    failureType = "timeout";
  } else if (["auth/network-request-failed", "unavailable", "firestore/unavailable", "functions/unavailable"]
    .includes(code) || error?.name === "NetworkError") {
    failureType = navigator.onLine === false ? "offline"
      : code === "auth/network-request-failed" || error?.name === "NetworkError" ? "connection"
      : "unknown";
  }

  if (failureType && networkOperations.includes(operation)) {
    void trackEvent("network_failure", { operation, failure_type: failureType });
  } else if (!code && (error instanceof TypeError || error instanceof ReferenceError ||
    error instanceof RangeError || error instanceof SyntaxError || error instanceof URIError ||
    error instanceof EvalError)) {
    void trackEvent("javascript_action_failure", { operation });
  }
}

export function trackAuthFormStart(form, eventName) {
  function onInput(event) {
    if (!event.isTrusted || !event.target.value?.length) return;
    form.removeEventListener("input", onInput);
    form.removeEventListener("change", onInput);
    void trackEvent(eventName);
  }
  form.addEventListener("input", onInput);
  form.addEventListener("change", onInput);
}

function trackAuthPageArrival() {
  const toPage = navigationDestinations[pagePath];
  if (toPage !== "login" && toPage !== "signup") return;
  if (!document.referrer || performance.getEntriesByType("navigation")[0]?.type !== "navigate") return;

  const referrer = new URL(document.referrer);
  if (referrer.origin !== window.location.origin) return;
  const fromPage = navigationDestinations[referrer.pathname];
  if (fromPage !== "login" && fromPage !== "signup") return;
  void trackEvent("auth_page_switch", { from_page: fromPage, to_page: toPage });
}

function trackNavigation(event) {
  if (event.defaultPrevented || !(event.target instanceof Element)) return;
  const link = event.target.closest("a[href]");
  if (!link || link.hidden || link.hasAttribute("download")) return;
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin ||
      !Object.hasOwn(navigationDestinations, url.pathname)) return;
  const destination = navigationDestinations[url.pathname];
  if (pagePath === "/404.html" && destination === "home" &&
      link.matches(".pagina-404 a.voltar-inicio")) {
    void trackEvent("not_found_recovery_click");
    return;
  }

  let navigation_area;
  if (link.matches(".barra-superior a#loginBtn, .barra-superior a#signupBtn")) {
    navigation_area = "header";
  } else if (link.matches(".auth-container .link a")) {
    navigation_area = "auth";
  } else if (link.closest(".site-nav")) {
    navigation_area = "main_menu";
  } else if (link.closest(".site-footer-links")) {
    navigation_area = "footer";
  } else if (pagePath === "/index.html" && destination === "about" && url.hash === "#como-calculamos") {
    navigation_area = "calculator_help";
  } else {
    return;
  }

  void trackEvent("navigation_click", {
    navigation_area,
    destination
  });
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
  trackAuthPageArrival();
  document.addEventListener("click", trackNavigation);
  document.addEventListener("auxclick", event => {
    if (event.button === 1) trackNavigation(event);
  });
  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = "/styles/analytics-consent.css";
  document.head.appendChild(stylesheet);

  for (const button of document.querySelectorAll("[data-analytics-preferences]")) {
    button.hidden = false;
    button.addEventListener("click", () => showAnalyticsPreferences(button));
  }

  applyPreference();
  //if (!noticeDismissed() && !isOptedOut()) showAnalyticsPreferences();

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
