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
  const context = {
    app: { options: { measurementId: "G-DEV-FIXTURE" } },
    isProd: false,
    isDev: true,
    isLocalhost: true,
    window: { location: new URL("http://localhost:5000/index.html") },
    document: { readyState: "loading", referrer: "", addEventListener() {} },
    localStorage: { getItem: () => null },
    navigator: { onLine: true },
    performance: { now: () => 260 },
    URL,
    URLSearchParams,
    TypeError,
    isSupported: async () => true,
    initializeAnalytics: () => ({}),
    setAnalyticsCollectionEnabled() {},
    logEvent: (_, name, data) => events.push({ name, ...data })
  };

  vm.runInNewContext(source, context);
  return { context, events };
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
    await context.trackEvent("save_grades", { save_type: "first_save", duration_ms });
  }
  await context.trackEvent("recaptcha_failure", { operation: "save_semester", failure_type: "timeout" });
  await context.trackEvent("semester_load_performance", { result: "success", duration_ms: 300, uid: "private" });
  assert.equal(events.length, 1);
  assert.equal(events[0].name, "semester_load_performance");
  assert.equal(events[0].duration_ms, 300);
  assert.equal(events[0].result, "success");
  assert.ok(!Object.hasOwn(events[0], "uid"));
});
