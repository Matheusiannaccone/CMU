const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const summary = require("../../public/js/academicSummary.js");

const source = fs.readFileSync(path.join(__dirname, "../../public/firestore/mediaGlobal.js"), "utf8")
  .replace(/^import .*;\r?\n/gm, "")
  .replace(/^export /gm, "");
const docs = entries => ({ docs: Object.entries(entries).map(([id, data]) => ({ id, data: () => data })) });
const settle = () => new Promise(setImmediate);

function createGlobal(getDocsFromServer) {
  const handlers = {};
  const element = () => ({ addEventListener: (name, fn) => { handlers[name] = fn; } });
  const elements = { mediaGlobal: element(), globalAverageStatus: element() };
  const mode = {
    value: "complete",
    reset(available) { this.value = "complete"; this.available = available; },
  };
  const auth = {};
  const context = {
    ...summary, auth, db: {},
    getDocsFromServer,
    createGlobalAverageMenu(onChange, canOpen) {
      handlers.change = onChange;
      handlers.canOpen = canOpen;
      return mode;
    },
    collection: (_db, ...segments) => segments.join("/"),
    document: { getElementById: id => elements[id], addEventListener: (name, fn) => { handlers[name] = fn; } },
    setInterval() {}, clearInterval() {}, console: { error() {} },
  };
  vm.runInNewContext(source + "\nglobalThis.api = { startGlobalAverage, setGlobalSemesters, rememberLoadedSubjects };", context);
  return {
    elements, handlers, mode, ...context.api,
    switchUser(user, notifyGuest) {
      auth.currentUser = user;
      context.api.startGlobalAverage(user, notifyGuest);
    },
  };
}

test("ignores an old account's response after switching and clears the previous mode", async () => {
  let finishRead;
  const global = createGlobal(() => new Promise(resolve => { finishRead = resolve; }));
  global.switchUser({ uid: "old" });
  global.setGlobalSemesters("old", [{ id: "a", nome: "2025/1" }]);
  global.mode.value = "include-current";
  global.switchUser({ uid: "new" });
  global.setGlobalSemesters("new", []);
  finishRead(docs({ a: { mediaGeral: 9, completo: true } }));
  await settle();
  assert.equal(global.elements.mediaGlobal.textContent, "-");
  assert.equal(global.mode.value, "complete");
  global.switchUser(null);
  assert.equal(global.mode.available, false);
  assert.equal(global.elements.mediaGlobal.textContent, "-");
});

test("only an authenticated session can open the menu and every guest attempt notifies", () => {
  const global = createGlobal(() => assert.fail("The menu cannot query Firestore"));
  let notices = 0;
  const notify = () => { notices++; };
  global.switchUser(null, notify);
  assert.equal(global.handlers.canOpen(), false);
  assert.equal(global.handlers.canOpen(), false);
  assert.equal(notices, 2);
  global.switchUser({ uid: "account" }, notify);
  assert.equal(global.handlers.canOpen(), true);
  assert.equal(notices, 2);
  global.switchUser(null, notify);
  assert.equal(global.handlers.canOpen(), false);
  assert.equal(notices, 3);
});

test("a confirmed save or removal takes precedence over a pending initial read", async () => {
  let finishRead;
  const global = createGlobal(() => new Promise(resolve => { finishRead = resolve; }));
  const user = { uid: "account" };
  global.switchUser(user);
  global.setGlobalSemesters(user.uid, [{ id: "a", nome: "2025/1" }, { id: "b", nome: "2025/2" }]);
  global.handlers.recalcularMedias({ detail: { user, id: "a", average: { mediaGeral: 0, completo: true } } });
  global.handlers.recalcularMedias({ detail: { user, id: "b", average: null } });
  finishRead(docs({
    a: { mediaGeral: 9, completo: true }, b: { mediaGeral: 8, completo: true },
  }));
  await settle();
  assert.equal(global.elements.mediaGlobal.textContent, "0.00");
});

test("an unverified legacy semester never counts and can be resolved by loading its saved subjects", async () => {
  let reads = 0;
  const global = createGlobal(async ref => {
    reads++;
    if (ref.endsWith("/medias")) return docs({ old: { mediaGeral: 6 } });
    throw new Error("Unavailable");
  });
  global.switchUser({ uid: "account" });
  global.setGlobalSemesters("account", [{ id: "old", nome: summary.currentSemesterPeriod() }]);
  await settle();
  global.mode.value = "include-current";
  global.handlers.change();
  assert.equal(global.elements.mediaGlobal.textContent, "-");
  assert.match(global.elements.globalAverageStatus.textContent, /não puderam ser verificados/);
  global.rememberLoadedSubjects("account", "old", [{ ac1: 0, ac2: 8, af: 6, ag: 8 }]);
  assert.equal(global.elements.mediaGlobal.textContent, "6.00");
  assert.equal(global.elements.globalAverageStatus.hidden, true);
  assert.equal(reads, 2);
});

test("undated semesters never count and identification uses only the confirmed average", async () => {
  let reads = 0;
  const global = createGlobal(async () => {
    reads++;
    return docs({ legacy: { mediaGeral: 7, completo: true }, prior: { mediaGeral: 8, completo: true } });
  });
  const user = { uid: "account" };
  const legacy = { id: "legacy", nome: "Semestre atual" };
  const list = [legacy, { id: "prior", nome: "2020/1" }];
  global.switchUser(user);
  global.setGlobalSemesters(user.uid, list);
  await settle();
  assert.equal(global.elements.mediaGlobal.textContent, "8.00");
  global.mode.value = "include-current";
  global.handlers.change();
  assert.equal(global.elements.mediaGlobal.textContent, "8.00");
  global.handlers.recalcularMedias({ detail: { user, id: "legacy", average: { mediaGeral: 0, completo: false } } });
  assert.equal(global.elements.mediaGlobal.textContent, "8.00");
  legacy.nome = summary.currentSemesterPeriod();
  global.setGlobalSemesters(user.uid, list);
  assert.equal(global.elements.mediaGlobal.textContent, "4.00");
  global.mode.value = "complete";
  global.handlers.change();
  assert.equal(global.elements.mediaGlobal.textContent, "8.00");
  assert.equal(reads, 1);
});
