const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");
const { calculateSemesterAverage, saveSemesterGrades } = require("../../functions/semesterGrades");

const subject = { nome: "Cálculo", ac1: 0, ac2: 8, af: 7, ag: 9, as: null };

function request(revision, subjects, id = revision + 1) {
  return {
    auth: { uid: "owner" },
    data: {
      semesterId: "semestre-unico", revision, subjects,
      requestId: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`,
    },
  };
}

function fixture() {
  const semesterPath = "usuarios/owner/semestres/semestre-unico";
  let docs = new Map([[semesterPath, { nome: "Semestre atual" }]]);
  const counts = [];
  function ref(path) {
    return {
      path, doc: id => ref(`${path}/${id}`), collection: id => ref(`${path}/${id}`),
      limit: count => ({ path, count }),
    };
  }
  function snapshot(path) {
    return { exists: docs.has(path), id: path.split("/").at(-1), ref: ref(path), data: () => docs.get(path) };
  }
  let fail = false;
  const db = {
    collection: ref,
    async runTransaction(callback) {
      const writes = [];
      let reads = 0;
      const result = await callback({
        async get(target) {
          assert.equal(writes.length, 0);
          if (!target.count) {
            reads++;
            return snapshot(target.path);
          }
          const found = [...docs.keys()].filter(path => path.startsWith(target.path + "/"))
            .slice(0, target.count).map(snapshot);
          reads += Math.max(1, found.length);
          return { docs: found, size: found.length, empty: !found.length };
        },
        set(target, data) { writes.push([target.path, data]); },
        update(target, data) { writes.push([target.path, data]); },
        delete(target) { writes.push([target.path, null]); },
      });
      if (fail) throw new Error("commit rejected");
      const next = new Map(docs);
      for (const [path, data] of writes) {
        if (data) next.set(path, { ...next.get(path), ...data });
        else next.delete(path);
      }
      docs = next;
      counts.push([reads, writes.filter(([, value]) => value).length, writes.filter(([, value]) => !value).length]);
      return result;
    },
  };
  return { save: value => saveSemesterGrades(db, value), counts, fail: value => { fail = value; } };
}

test("salvamento diferencial guarda zero, exclui média obsoleta e ignora repetições", async () => {
  const { save, counts } = fixture();
  const subjects = Array.from({ length: 12 }, (_, i) => ({ id: `materia${i + 1}`, ...subject }));
  const first = await save(request(0, subjects));
  assert.equal(first.saveType, "first_save");
  assert.equal(first.average.completo, true);
  assert.deepEqual(await save(request(0, subjects)), first);
  assert.equal((await save(request(1, subjects))).changed, false);
  const edited = [{ ...subjects[0], ac1: 2 }, ...subjects.slice(1)];
  await save(request(1, edited));
  await save(request(2, edited.slice(0, -1)));
  const cleared = await save(request(3, edited.slice(0, -1).map(row => ({
    ...row, ac1: null, ac2: null, af: null, ag: null,
  }))));
  assert.equal(cleared.average, null);
  assert.deepEqual(counts, [[4, 14, 0], [15, 0, 0], [15, 0, 0], [15, 3, 0], [15, 1, 1], [14, 12, 1]]);
});

test("conflito e falha de commit preservam o estado anterior", async () => {
  const { save, fail } = fixture();
  const original = request(0, [{ id: "id-legado", ...subject }]);
  fail(true);
  await assert.rejects(save(original), /commit rejected/);
  fail(false);
  assert.equal((await save(original)).revision, 1);
  await assert.rejects(save(request(0, [], 9)), { code: "failed-precondition" });
  await assert.rejects(save(request(0, [], 1)), { code: "failed-precondition" });
  assert.equal((await save(request(1, original.data.subjects))).changed, false);
});

test("autenticação e validação do contrato ocorrem antes de consultar o Firestore", async () => {
  const db = { collection() { assert.fail("O Firestore não deveria ser consultado."); } };
  const row = { id: "materia1", ...subject };
  const input = request(0, [row]);
  await assert.rejects(saveSemesterGrades(db, { data: input.data }), { code: "unauthenticated" });
  for (const data of [
    { ...input.data, uid: "other" },
    { ...input.data, semesterId: "semestre/outro" },
    { ...input.data, revision: -1 },
    { ...input.data, subjects: Array.from({ length: 13 }, (_, i) => ({ ...row, id: `materia${i + 1}` })) },
    { ...input.data, subjects: [row, row] },
    { ...input.data, subjects: [{ ...row, nome: "x".repeat(51) }] },
    { ...input.data, subjects: [{ ...row, af: "7" }] },
    { ...input.data, subjects: [{ ...row, ac1: 11 }] },
    { ...input.data, subjects: [{ ...row, completo: true }] },
  ]) await assert.rejects(saveSemesterGrades(db, { ...input, data }), { code: "invalid-argument" });
});

test("cálculo equivale ao frontend para parcial, zero, substitutiva e arredondamento", () => {
  const source = fs.readFileSync(require.resolve("../../public/js/index.js"), "utf8");
  const calculation = source.slice(source.indexOf("function calcularTudo("), source.indexOf("window.calcularTudo = calcularTudo"));
  const sets = [
    [subject], [{ ...subject, ac1: null, af: null, as: 10 }],
    [{ ...subject, ac1: 0, ac2: null, af: null, ag: null }],
    [{ ...subject, as: 10 }, { ...subject, ac1: 1.83, ag: 0.91, as: 7.15 }],
    [{ ...subject, ac1: null, ac2: null, af: null, ag: null, as: 10 }],
  ];
  for (const subjects of sets) {
    const mediaGeralEl = {};
    const rows = subjects.map(data => ({ data, querySelector: () => ({}) }));
    vm.runInNewContext(calculation + "\ncalcularTudo();", {
      mediaGeralEl, document: { querySelectorAll: () => rows },
      getNota: (row, name) => row.data[["ac1", "ac2", "af", "ag", "as"][Number(name.at(-1)) - 1]],
    });
    const average = calculateSemesterAverage("id", subjects);
    assert.equal(average?.mediaGeral.toFixed(2) ?? "-", mediaGeralEl.textContent);
  }
});
