const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../../public/firebase/analytics.js"), "utf8")
  .replace(/^import[\s\S]*?;\r?\n/gm, "")
  .replace(/^export /gm, "");

function setup() {
  const events = [];
  const collectionChanges = [];
  const listeners = {};
  const context = {
    app: { options: { measurementId: "G-DEV-FIXTURE" } },
    isProd: false,
    isDev: true,
    isLocalhost: true,
    window: {
      location: new URL("http://localhost:5000/index.html"),
      addEventListener: (name, callback) => { listeners[name] = callback; }
    },
    document: {
      readyState: "loading", referrer: "", addEventListener() {},
      createElement: () => ({}), querySelectorAll: () => [], head: { appendChild() {} }
    },
    localStorage: { getItem: () => null },
    navigator: { onLine: true },
    performance: { now: () => 260 },
    URL,
    URLSearchParams,
    TypeError,
    isSupported: async () => true,
    initializeAnalytics: () => ({}),
    setAnalyticsCollectionEnabled: (_instance, enabled) => collectionChanges.push(enabled),
    logEvent: (_, name, data) => events.push({ name, ...data })
  };

  vm.runInNewContext(source, context);
  return { context, events, listeners, collectionChanges };
}

test("quality diagnostics classify failures without reporting expected rejections twice", async () => {
  const { context, events } = setup();
  const report = context.trackOperationFailure;

  report("save_semester", { code: "permission-denied", message: "private" });
  report("load_semester", { code: "functions/deadline-exceeded" });
  report("login", { code: "auth/network-request-failed" });
  context.navigator.onLine = false;
  report("signup", { code: "auth/network-request-failed" });
  report("login", { code: "auth/invalid-credential" });
  report("load_semester", { code: "functions/permission-denied" });
  report("update_profile", new TypeError("private"));
  await context.trackEvent("login_failure", { duration_ms: 300 });
  await new Promise(resolve => setImmediate(resolve));

  assert.deepEqual(events.map(({ name, operation, failure_type }) => [name, operation, failure_type]), [
    ["firestore_permission_denied", "save_semester", undefined],
    ["network_failure", "load_semester", "timeout"],
    ["network_failure", "login", "connection"],
    ["network_failure", "signup", "offline"],
    ["javascript_action_failure", "update_profile", undefined],
    ["login_failure", undefined, undefined]
  ]);
  assert.ok(!JSON.stringify(events).includes("private"));
});

test("duration and quality parameters accept only the approved ranges and fields", async () => {
  const { context, events } = setup();
  assert.equal(context.operationDuration(245), 100);
  assert.equal(context.operationDuration(0), 300);
  for (const duration_ms of ["200", 0, 201, Infinity]) {
    await context.trackEvent("save_grades", {
      save_type: "first_save", duration_ms, save_result: "changed", subject_count_band: "12"
    });
  }
  await context.trackEvent("recaptcha_failure", { operation: "save_semester", failure_type: "timeout" });
  await context.trackEvent("semester_load_performance", { result: "success", duration_ms: 300, uid: "private" });
  assert.equal(events.length, 1);
  assert.equal(events[0].name, "semester_load_performance");
  assert.equal(events[0].duration_ms, 300);
  assert.equal(events[0].result, "success");
  assert.ok(!Object.hasOwn(events[0], "uid"));
});

test("categorical events deduplicate concurrently, respect opposition and strip private fields", async () => {
  const { context, events } = setup();
  const send = context.trackEvent;
  context.localStorage.getItem = () => "true";
  await send("account_feature_blocked", { feature: "global_average" });
  assert.equal(events.length, 0);
  context.localStorage.getItem = () => "false";
  await Promise.all([1, 2, 3].map(() => send("account_feature_blocked", { feature: "global_average", uid: "private" })));
  await send("account_feature_blocked", { feature: "semester_selector" });
  await send("academic_limit_reached", { limit_type: "subjects_guest", result: "reached" });
  await send("academic_limit_reached", { limit_type: "subjects_guest", result: "blocked" });
  await send("academic_limit_reached", { limit_type: "subjects_guest", result: "blocked" });
  await send("semester_created", { creation_mode: "manual", semesterId: "private" });
  await send("semester_load_performance", { load_source: "private", duration_ms: 100, result: "success" });
  await send("save_grades", { save_type: "update_existing", save_result: "unchanged", duration_ms: 100, subject_count_band: "13" });
  await send("save_grades_failure", { save_failure_reason: "conflict", requestId: "private" });
  assert.deepEqual(events.map(event => event.name), [
    "account_feature_blocked", "account_feature_blocked", "academic_limit_reached",
    "academic_limit_reached", "semester_created", "save_grades_failure",
  ]);
  assert.ok(!JSON.stringify(events).includes("private"));
  assert.ok(!Object.hasOwn(events[4], "semester_count_band"));
});

test("a preference change in one tab stops new catalogue events in another tab", async () => {
  const key = "cmu_analytics_opt_out";
  const values = new Map();
  const tabs = [setup(), setup()];
  for (const { context } of tabs) {
    context.localStorage = {
      getItem: name => values.get(name) ?? null,
      setItem: (name, value) => values.set(name, value)
    };
    context.initialize();
  }
  const [first, second] = tabs;
  const emit = () => second.context.trackEvent("global_average_mode_changed", { mode: "include_current" });
  await emit();
  first.context.setPreference(true);
  second.listeners.storage({ key });
  assert.equal(second.context.window["ga-disable-G-DEV-FIXTURE"], true);
  await emit();
  assert.equal(second.events.length, 1);
  first.context.setPreference(false);
  second.listeners.storage({ key });
  await emit();
  assert.equal(second.collectionChanges.at(-1), true);
  assert.equal(second.events.length, 2);
});
