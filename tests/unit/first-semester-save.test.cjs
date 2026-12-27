const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { semesterCompletion } = require("../../public/js/academicSummary.js");

const source = fs.readFileSync(
  path.join(__dirname, "../../public/firestore/salvarNotas.js"),
  "utf8"
).replace(/^import[\s\S]*?;\r?\n/gm, "")
  .replace("export function getStaleMateriaIds", "function getStaleMateriaIds");

const semesterPath = "usuarios/fixture/semestres/semestre-unico/materias";
const averagePath = "usuarios/fixture/medias/semestre-unico";
const subjectPath = id => `${semesterPath}/${id}`;

function createStore({ concurrent = false } = {}) {
  const documents = new Map();
  const versions = new Map();
  let initialReads = 0;
  let retries = 0;
  let failNextTransaction = false;
  let releaseReads;
  const simultaneousReads = new Promise(resolve => { releaseReads = resolve; });

  function commit(writes) {
    for (const [ref, data] of writes) {
      if (data === undefined) documents.delete(ref.path);
      else documents.set(ref.path, data);
      versions.set(ref.path, (versions.get(ref.path) ?? 0) + 1);
    }
  }

  return {
    documents,
    get retries() { return retries; },
    get initialReads() { return initialReads; },
    rejectNextTransaction() { failNextTransaction = true; },
    async getDocsFromServer(ref) {
      const docs = [...documents.keys()].filter(key => key.startsWith(ref.path + "/"))
        .map(key => ({ id: key.split("/").at(-1), ref: { path: key } }));
      return { empty: docs.length === 0, docs };
    },
    async runTransaction(_db, callback) {
      for (;;) {
        const reads = [];
        const writes = [];
        const result = await callback({
          async get(ref) {
            const exists = documents.has(ref.path);
            reads.push([ref.path, versions.get(ref.path)]);
            if (concurrent && !exists && initialReads < 2) {
              if (++initialReads === 2) releaseReads();
              await simultaneousReads;
            }
            return { exists: () => exists };
          },
          set(ref, data) { writes.push([ref, data]); },
          delete(ref) { writes.push([ref]); }
        });
        if (reads.some(([key, version]) => versions.get(key) !== version)) {
          retries++;
          continue;
        }
        if (failNextTransaction) {
          failNextTransaction = false;
          throw new Error("transaction rejected");
        }
        commit(writes);
        return result;
      }
    },
    writeBatch() {
      const writes = [];
      return {
        set(ref, data) { writes.push([ref, data]); },
        delete(ref) { writes.push([ref]); },
        async commit() { commit(writes); }
      };
    }
  };
}

function createClient(store, names, average = "-") {
  const events = [];
  const notifications = [];
  const button = { disabled: false, addEventListener() {} };
  const elements = {
    salvarNotasBtn: button,
    materiasContainer: {
      querySelectorAll: () => names.map(subject => typeof subject === "string"
        ? { nome: subject, dataset: {}, ac1: 8 }
        : subject)
    },
    mediaGeral: { textContent: average }
  };

  const context = {
    auth: { currentUser: { uid: "fixture" } },
    db: {},
    document: {
      getElementById: id => elements[id],
      dispatchEvent: event => notifications.push(event.detail),
    },
    CustomEvent: class {
      constructor(_name, { detail }) { this.detail = detail; }
    },
    collection: (_, ...segments) => ({ path: segments.join("/") }),
    doc: (parent, ...segments) => ({
      path: [parent.path, ...segments].filter(Boolean).join("/"),
      id: segments.at(-1)
    }),
    getDocsFromServer: store.getDocsFromServer,
    runTransaction: store.runTransaction,
    writeBatch: store.writeBatch,
    setSemesterSaving: value => { button.disabled = value; },
    getSemesterIdForSave: () => "semestre-unico",
    performance: { now: () => 0 },
    operationDuration: () => 100,
    trackOperationFailure() {},
    validateMateriaElement: data => data,
    semesterCompletion,
    MateriaValidationError: class extends Error {},
    trackEvent: (name, params) => events.push([name, params?.save_type]),
    alert() {},
    console: { error() {} }
  };
  vm.runInNewContext(source + "\nglobalThis.save = salvarNotas;", context);
  return { save: context.save, notifications, types: () => events.filter(([name]) => name === "save_grades")
    .map(([, type]) => type) };
}

test("two clients observing an empty semester emit only one first_save and clean up after retry", { timeout: 3000 }, async () => {
  const store = createStore({ concurrent: true });
  const first = createClient(store, ["A1", "A2", "A3"], "7.00");
  const second = createClient(store, ["B1"], "8.00");

  await Promise.all([first.save(), second.save()]);

  assert.equal(store.initialReads, 2, "both transactions observed an absent materia1");
  assert.equal(store.retries, 1, "one optimistic transaction had to retry");
  assert.deepEqual(first.types(), ["first_save"]);
  assert.deepEqual(second.types(), ["update_existing"]);
  assert.deepEqual([...store.documents.keys()].sort(), [averagePath, subjectPath("materia1")].sort());
  assert.equal(store.documents.get(subjectPath("materia1")).nome, "B1");
  assert.equal(store.documents.get(averagePath).mediaGeral, 8);
});

test("editing a loaded legacy subject preserves its document ID", async () => {
  const store = createStore();
  store.documents.set(subjectPath("legacy"), { nome: "Antiga" });
  const client = createClient(store, [{ nome: "Atual", dataset: { materiaId: "legacy" } }]);

  await client.save();

  assert.deepEqual(client.types(), ["update_existing"]);
  assert.deepEqual([...store.documents.keys()], [subjectPath("legacy")]);
  assert.equal(store.documents.get(subjectPath("legacy")).nome, "Atual");
});

test("a rejected first transaction emits no success and leaves the next client eligible", async () => {
  const store = createStore();
  const rejected = createClient(store, ["Rejeitada"], "6.50");
  const next = createClient(store, ["Gravada"], "7.30");
  store.rejectNextTransaction();

  await rejected.save();
  assert.deepEqual(rejected.types(), []);
  assert.equal(rejected.notifications.length, 0);
  assert.equal(store.documents.size, 0);

  await next.save();
  assert.deepEqual(next.types(), ["first_save"]);
  await next.save();
  assert.deepEqual(next.types(), ["first_save", "update_existing"]);
});

test("persists completion and zero, then removes a stale average after the last grade is cleared", async () => {
  const store = createStore();
  const subject = { nome: "Matéria", dataset: {}, ac1: 0, ac2: 0, af: 0, ag: 0 };
  const complete = createClient(store, [subject], "0.00");
  await complete.save();
  assert.equal(store.documents.get(averagePath).mediaGeral, 0);
  assert.equal(store.documents.get(averagePath).completo, true);
  assert.equal(complete.notifications[0].average.completo, true);

  const partial = createClient(store, [{ ...subject, ag: null }], "0.00");
  await partial.save();
  assert.equal(store.documents.get(averagePath).completo, false);

  const noGrades = createClient(store, [{ nome: "Matéria", dataset: subject.dataset }], "-");
  await noGrades.save();
  assert.equal(store.documents.has(averagePath), false);
  assert.equal(noGrades.notifications[0].average, null);
  assert.equal(store.documents.get(subjectPath("materia1")).nome, "Matéria");

  const noSubjects = createClient(store, []);
  await noSubjects.save();
  assert.equal(store.documents.size, 0);
});
