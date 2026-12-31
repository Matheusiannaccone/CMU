const { test: base, expect } = require("@playwright/test");
const { createRequire } = require("node:module");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const PROJECT = "testes-3f44e";
const MEASUREMENT = "G-M12HXN869H";
const SDK = "https://www.gstatic.com/firebasejs/11.0.1/";
// Never inherit an administrator's real-service endpoint.
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
const admin = createRequire(path.resolve(__dirname, "../../../functions/package.json"))("firebase-admin");
const app = admin.apps.find(app => app.name === "analytics-e2e") ||
  admin.initializeApp({ projectId: PROJECT }, "analytics-e2e");
const db = app.firestore();
const auth = app.auth();

const schema = {
  navigation_click: { navigation_area: ["header", "auth", "main_menu", "footer", "calculator_help"], destination: ["home", "about", "contact", "privacy", "login", "signup", "user"] },
  calculator_start: {}, subject_add: {}, subject_remove: {},
  grade_field_used: { field_name: ["ac1", "ac2", "af", "ag", "as"] },
  as_calculation_used: {}, calculate_af: { minimum_mode: ["default", "custom"] },
  af_config_load_failure: {},
  theme_change: { theme_name: ["default", "gold", "blue-tech", "green", "rose", "crimson", "midnight", "cyber"] },
  theme_mode_change: { mode: ["light", "dark"] },
  sign_up_start: {}, sign_up_attempt: {}, sign_up: { method: ["email"] },
  sign_up_validation_error: {}, sign_up_failure: { failure_stage: ["account_creation", "profile_creation"] },
  login_start: {}, login_attempt: {}, login: { method: ["email"], duration_ms: "duration" },
  login_failure: { duration_ms: "duration" },
  auth_page_switch: { from_page: ["login", "signup"], to_page: ["login", "signup"] },
  logout: {}, logout_failure: {}, save_grades_attempt: {}, save_grades_unauthenticated: {},
  save_grades: {
    save_type: ["first_save", "update_existing"], duration_ms: "duration",
    save_result: ["changed", "unchanged"], subject_count_band: ["up_to_8", "9_to_11", "12"],
  },
  save_grades_failure: { save_failure_reason: ["no_semester", "validation", "conflict", "technical"] },
  account_feature_blocked: { feature: ["semester_selector", "global_average"] },
  academic_limit_reached: {
    limit_type: ["subjects_guest", "subjects_signed_in", "semesters_signed_in"], result: ["reached", "blocked"],
  },
  semester_created: { creation_mode: ["automatic", "manual"], semester_count_band: ["one", "multiple", undefined] },
  global_average_mode_changed: { mode: ["complete_only", "include_current"] },
  legacy_semester_prompt_view: {}, legacy_semester_warning_view: {},
  legacy_semester_deferred: {}, legacy_semester_identify_attempt: {},
  legacy_semester_identified: { migration_source: ["initial_prompt", "warning_return", "semester_selector"] },
  profile_update_attempt: {}, update_profile: {}, minimum_grade_preference_changed: {},
  not_found_recovery_click: {},
  recaptcha_failure: { operation: ["login", "signup"], failure_type: ["rejected", "timeout", "unavailable", "unknown"] },
  firestore_permission_denied: { operation: ["load_semester", "save_semester", "update_profile"] },
  network_failure: { operation: ["login", "signup", "load_semester", "save_semester", "update_profile"], failure_type: ["offline", "timeout", "connection", "unknown"] },
  javascript_action_failure: { operation: ["login", "signup", "load_semester", "save_semester", "update_profile", "calculate_af"] },
  semester_load_performance: {
    duration_ms: "duration", result: ["success", "failure"],
    load_source: ["initial", "manual_switch", "after_create", undefined],
  },
};
const titles = {
  "/index.html": "Início", "/sobre.html": "Sobre", "/contato.html": "Contato",
  "/privacidade.html": "Política de Privacidade", "/cadastro.html": "Criar conta",
  "/login.html": "Entrar", "/usuario.html": "Perfil", "/404.html": "Página não encontrada",
};
const visitorIds = new Set();

function proxyModule(kind) {
  const methods = kind === "auth" ? ["signInWithEmailAndPassword", "createUserWithEmailAndPassword", "signOut"] :
    ["getDoc", "setDoc", "getDocs", "getDocsFromServer", "runTransaction"];
  return `export * from '${SDK}firebase-${kind}.js';
    import * as sdk from '${SDK}firebase-${kind}.js';
    ${methods.map(method => `export async function ${method}(...args) {
      const fault = window.__analyticsFault;
      if (fault?.method === '${method}') {
        delete window.__analyticsFault;
        if (fault.delay) await new Promise(resolve => setTimeout(resolve, fault.delay));
        if (fault.type === 'TypeError') throw new TypeError('CMU_PRIVATE_ERROR_CANARY');
        throw Object.assign(new Error('CMU_PRIVATE_ERROR_CANARY'), {code: fault.code});
      }
      return sdk.${method}(...args);
    }`).join("\n")}`;
}

const test = base.extend({
  analytics: [async ({ context, page }, use, info) => {
    const events = [], sdkEvents = [], forbidden = [], errors = [], emails = [], uids = [], faults = [];
    const run = randomUUID().slice(0, 8);
    const credentials = { email: `cmu-analytics-${run}@example.test`, password: "CmuE2e!12345" };
    emails.push(credentials.email);
    await context.exposeBinding("__captureAnalyticsEvent", (_, name, payload) => sdkEvents.push({ name, payload }));
    // No global reset: clean only accounts created by this test, even on failure.
    for (const url of ["http://127.0.0.1:5000/index.html", "http://127.0.0.1:9099/", "http://127.0.0.1:8080/"]) {
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      expect(response.ok, `Emulador local: ${url}`).toBeTruthy();
    }
    await context.addInitScript(() => {
      try { localStorage.setItem("cmu_analytics_notice_dismissed", "true"); } catch { /* about:blank has no storage */ }
      window.grecaptcha = { ready: callback => callback(), execute: async () => "CMU_PRIVATE_RECAPTCHA_CANARY" };
    });
    page.on("pageerror", error => errors.push(error.message));
    context.on("page", other => other.on("pageerror", error => errors.push(error.message)));
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      const local = ["127.0.0.1", "localhost"].includes(url.hostname);
      if (/\/g\/collect$/.test(url.pathname)) {
        const baseParams = Object.fromEntries(url.searchParams);
        
        const lines = (request.postData() || "").split(/\r?\n/);

        for (const line of lines) {
          const data = { ...baseParams, ...Object.fromEntries(new URLSearchParams(line)) };
          if (data.en) events.push(data);
        }

        const allowedHosts = [
          "www.google-analytics.com",
          "region1.google-analytics.com"
        ];

        if (!allowedHosts.includes(url.hostname)  || baseParams.tid !== MEASUREMENT) {
          forbidden.push(`${url.origin}${url.pathname} (tid=${baseParams.tid || "ausente"})`);

          await route.abort();
        } else {
          // Observe the SDK payload without sending synthetic events to Google.
          await route.fulfill({ status: 204 });
        }
      } else if (url.hostname === "firebase.googleapis.com") {
        await route.fulfill({ json: { appId: "1:833565327154:web:58eee68ac5b81fdb71612b", measurementId: MEASUREMENT } });
      } else if (url.hostname === "firebaseinstallations.googleapis.com") {
        const body = request.postDataJSON();
        await route.fulfill({ json: { fid: body?.fid, refreshToken: "e2e-local-refresh", authToken: { token: "e2e-local-token", expiresIn: "604800s" } } });
      } else if (local && url.pathname.startsWith("/__analytics_e2e__/")) {
        const kind = url.pathname.endsWith("/analytics.js") ? "analytics" : url.pathname.endsWith("/firestore.js") ? "firestore" : "auth";
        const body = kind === "analytics" ? `export * from '${SDK}firebase-analytics.js';
          import * as sdk from '${SDK}firebase-analytics.js';
          export function logEvent(instance, name, payload) {
            void window.__captureAnalyticsEvent(name, payload);
            return sdk.logEvent(instance, name, payload);
          }` : proxyModule(kind);
        await route.fulfill({ contentType: "text/javascript", body });
      } else if (local && /\/(js|firestore|firebase)\/.*\.js$/.test(url.pathname)) {
        const response = await route.fetch({ maxRetries: 3 });
        let source = await response.text();
        for (const kind of ["auth", "firestore", "analytics"]) source = source.replaceAll(`${SDK}firebase-${kind}.js`, `/__analytics_e2e__/${kind}.js`);
        await route.fulfill({ response, body: source });
      } else if (local) {
        if (![5000, 5001, 8080, 9099].includes(Number(url.port))) {
          forbidden.push(url.origin); await route.abort();
        } else await route.continue();
      } else if (request.method() === "GET" &&
        ["www.gstatic.com", "www.googletagmanager.com", "fonts.googleapis.com", "fonts.gstatic.com"].includes(url.hostname)) {
        await route.continue();
      } else if (["www.google.com", "www.recaptcha.net"].includes(url.hostname) && url.pathname.includes("recaptcha")) {
        await route.fulfill({ contentType: "text/javascript", body: "/* reCAPTCHA simulated locally */" });
      } else if (url.hostname === "pagead2.googlesyndication.com" && url.pathname === "/pagead/js/adsbygoogle.js") {
        // Existing independent advertising script is outside the Analytics audit.
        await route.fulfill({ contentType: "text/javascript", body: "/* ads disabled in E2E */" });
      } else {
        forbidden.push(url.origin + url.pathname); await route.abort();
      }
    });
    const harness = {
      events, sdkEvents, credentials, emails, uids, faults,
      count: name => events.filter(event => event.en === name).length,
      async wait(name, count = 1) { 
        const timeout = name === "save_grades" ? 45_000 : 15_000;
        await expect.poll(() => harness.count(name), { message: `Evento ${name} (${count})`, timeout }).toBeGreaterThanOrEqual(count); },
      async fault(method, code, type) {
        faults.push({ method, code, type });
        await page.evaluate(fault => { window.__analyticsFault = fault; }, { method, code, type });
      },
      async goto(url, options) {
        const count = harness.count("page_view");
        await page.goto(url, options);
        await harness.wait("page_view", count + 1);
        await expect(page.locator("body")).toBeVisible();
        const environment = await page.evaluate(async () => {
          const { app, environment } = await import("/firebase/app.js");
          return { environment, project: app.options.projectId, measurement: app.options.measurementId };
        });
        expect(environment).toEqual({ environment: "development", project: PROJECT, measurement: MEASUREMENT });
      },
      async one(name, action, params = {}, requireTransport = true) {
        const diagnostics = ["recaptcha_failure", "firestore_permission_denied", "network_failure", "javascript_action_failure", "af_config_load_failure"];
        const diagnosticCounts = Object.fromEntries(diagnostics.map(key => [key, sdkEvents.filter(e => e.name === key).length]));
        if (!requireTransport || ["navigation_click", "not_found_recovery_click", "sign_up", "login", "logout"].includes(name)) {
          const before = sdkEvents.filter(e => e.name === name).length;
          await action();
          await expect.poll(() => sdkEvents.filter(e => e.name === name).length).toBe(before + 1);
          const event = sdkEvents.filter(e => e.name === name).at(-1);
          expect(event.payload).toMatchObject(params);
          return event;
        }
        const before = harness.count(name);
        await action();
        await harness.wait(name, before + 1);
        await expect.poll(() => harness.count(name)).toBe(before + 1);
        const event = events.filter(e => e.en === name).at(-1);
        if (diagnostics.includes(name)) {
          for (const other of diagnostics.filter(key => key !== name)) {
            expect(sdkEvents.filter(e => e.name === other).length, `Sem duplicar ${name} com ${other}`).toBe(diagnosticCounts[other]);
          }
        }
        for (const [key, value] of Object.entries(params)) expect(event[`ep.${key}`] ?? event[`epn.${key}`]).toBe(String(value));
        return event;
      },
      async snapshotAccount() {
        const user = await auth.getUserByEmail(credentials.email); uids.push(user.uid); return user;
      },
    };
    try {
      await use(harness);
      expect(forbidden, "Nenhum endpoint de dados externo ou produção").toEqual([]);
      expect(errors, "Nenhum erro JavaScript não tratado").toEqual([]);
      validatePayloads(events, [...emails, ...uids]);
      for (const { payload } of sdkEvents) {
        if (Object.hasOwn(payload, "duration_ms")) expect(typeof payload.duration_ms).toBe("number");
      }
      const firstView = events.find(event => event.en === "page_view");
      expect(firstView._fv).toBe("1");
      expect(firstView._ss).toBe("1");
      expect(visitorIds.has(firstView.cid), "Navegador independente por pessoa").toBeFalsy();
      visitorIds.add(firstView.cid);
      expect(firstView.sr).toMatch(/^\d+x\d+$/);
      expect(firstView.uap).toBeTruthy();
      expect(firstView.uafvl).toBeTruthy();
      validatePayloads(sdkEvents.map(({ name, payload }) => ({
        en: name, tid: MEASUREMENT, dl: payload.page_location, dt: payload.page_title,
        dr: payload.page_referrer,
        ...Object.fromEntries(Object.entries(payload).map(([key, value]) => [`ep.${key}`, String(value)])),
      })), [...emails, ...uids]);
      const missingDelivery = Object.keys(schema).map(name => ({
        event: name, sdk: sdkEvents.filter(e => e.name === name).length,
        network: events.filter(e => e.en === name).length,
      })).filter(row => row.sdk > row.network);
      await info.attach("analytics-delivery", { body: JSON.stringify(missingDelivery, null, 2), contentType: "application/json" });
      if (missingDelivery.length) info.annotations.push({ type: "limitação de entrega", description: JSON.stringify(missingDelivery) });
      if (process.env.CMU_ANALYTICS_STRICT_DELIVERY === "1") expect(missingDelivery).toEqual([]);
    } finally {
      await info.attach("analytics-local-payloads", { body: JSON.stringify({ events, sdkEvents, injectedFaults: faults }, null, 2), contentType: "application/json" });
      for (const email of new Set(emails)) {
        let user;
        try { user = await auth.getUserByEmail(email); } catch (error) { if (error.code !== "auth/user-not-found") throw error; }
        if (user) {
          await db.recursiveDelete(db.collection("usuarios").doc(user.uid));
          await db.collection("usuarios_priv").doc(user.uid).delete();
          await auth.deleteUser(user.uid);
        }
      }
    }
  }, { auto: true }],
});

function validatePayloads(events, privateValues) {
  expect(events.length).toBeGreaterThan(0);
  const pageViews = events.filter(event => event.en === "page_view");
  expect(new Set(pageViews.map(event => `${event._p}:${event.dl}`)).size, "Uma visualização por documento").toBe(pageViews.length);
  const forbidden = [...privateValues, "CMU_PRIVATE_ERROR_CANARY", "CMU_PRIVATE_RECAPTCHA_CANARY", "CMU_PRIVATE_SUBJECT_CANARY", "CMU_PRIVATE_NAME_CANARY", "eng_computacao", "2000-01-01", "CmuE2e!12345"];
  for (const data of events) {
    expect([...Object.keys(schema), "page_view", "first_visit", "session_start", "user_engagement"]).toContain(data.en);
    expect(data.tid).toBe(MEASUREMENT);
    expect(JSON.stringify(data)).not.toContain("G-T8E85KH615");
    const url = new URL(data.dl);
    expect(url.origin).toBe("http://127.0.0.1:5000");
    expect(url.search + url.hash).toBe("");
    expect(data.dt).toBe(titles[url.pathname]);
    expect(data.dr || "").toBe("");
    expect(data.uid).toBeUndefined();
    for (const value of forbidden) expect(JSON.stringify(data)).not.toContain(value);
    if (!schema[data.en]) continue; // Native GA4 fields are inspected separately.
    for (const [key, rule] of Object.entries(schema[data.en])) {
      const value = data[`ep.${key}`] ?? data[`epn.${key}`];
      if (rule === "duration") {
        expect(Number.isSafeInteger(Number(value))).toBeTruthy();
        expect(Number(value)).toBeGreaterThanOrEqual(100);
        expect(Number(value) % 100).toBe(0);
      } else expect(rule).toContain(value);
    }
    const common = ["page_path", "page_title", "page_location", "page_referrer"];
    for (const key of Object.keys(data).filter(key => /^epn?\./.test(key))) {
      expect([...common, ...Object.keys(schema[data.en])]).toContain(key.replace(/^epn?\./, ""));
    }
  }
}

module.exports = { test, expect, schema, db, auth, MEASUREMENT };
