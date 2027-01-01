const assert = require("node:assert/strict");
const test = require("node:test");
const { migrateLegacySemester } = require("../legacySemester");

const uid = "test-account";
const profile = `usuarios/${uid}`;
const legacy = `${profile}/semestres/old-id`;
const media = `${profile}/medias/old-id`;
const subject = `${legacy}/materias/original`;

function fixture() {
  const state = new Map([
    [profile, { semestreUnicoId: "old-id" }],
    [legacy, { nome: "Semestre atual" }],
    [`${profile}/semestres/semestre-unico`, { nome: "2026/1" }],
    [media, { mediaGeral: 7 }],
    [subject, { nome: "Matemática", ac1: 0, ac2: "", af: null }],
  ]);
  const reads = [];
  const writes = [];
  const reference = path => ({
    path, collection: name => ({ ...reference(`${path}/${name}`), isCollection: true }),
    doc: name => reference(`${path}/${name}`),
  });
  const doc = path => ({ id: path.split("/").at(-1), exists: state.has(path), data: () => state.get(path) });
  const write = (ref, data) => {
    writes.push(ref.path);
    state.set(ref.path, { ...state.get(ref.path), ...data });
  };
  const db = {
    collection: reference,
    runTransaction: handler => handler({
      get: async ref => {
        reads.push(ref.path);
        if (!ref.isCollection) return doc(ref.path);
        const docs = [...state.keys()].filter(path => path.startsWith(`${ref.path}/`)
          && !path.slice(ref.path.length + 1).includes("/")).map(doc);
        return { docs };
      },
      update: write,
      set: write,
    }),
  };
  const call = (action, period, semesterId = "old-id", auth = { uid }) => migrateLegacySemester(db,
    { auth, data: { action, period, semesterId } }, "2026/2",
    value => /^\d{4}\/[12]$/.test(value) ? value : null, 10);
  return { call, reads, writes, state };
}

test("defer writes once, reads no academic collection, and leaves the saved grades intact", async () => {
  const { call, reads, writes, state } = fixture();
  assert.deepEqual(await call("defer"), { deferred: true, changed: true });
  assert.deepEqual(await call("defer"), { deferred: true, changed: false });
  assert.deepEqual(writes, [legacy]);
  assert.ok(reads.every(path => path === legacy || path === `accountDeletions/${uid}`));
  assert.equal(state.get(subject).ac1, 0);
  assert.equal(state.get(media).mediaGeral, 7);
});

test("identify validates dates and duplicates, verifies saved grades, and replays without writes", async () => {
  const { call, reads, writes, state } = fixture();
  await assert.rejects(call("identify", "2026/1"), { code: "already-exists" });
  await assert.rejects(call("identify", "2027/1"), { code: "invalid-argument" });
  await assert.rejects(call("identify", "2015/2"), { code: "invalid-argument" });
  await assert.rejects(call("identify", "2026/2", "semestre-unico"), { code: "failed-precondition" });
  await assert.rejects(call("identify", "2026/2", "old-id", null), { code: "unauthenticated" });
  assert.deepEqual(writes, []);
  const named = await call("identify", "2026/2");
  assert.deepEqual(named, {
    nome: "2026/2", average: { semestre: "old-id", mediaGeral: 0, completo: false }, changed: true,
  });
  assert.deepEqual(writes, [media, legacy, profile]);
  assert.equal(state.get(media).mediaGeralLegada, 7);
  assert.equal(state.get(profile).semestreUnicoId, "old-id");
  assert.equal(state.get(legacy).gradesRevision, undefined);
  reads.length = 0;
  assert.deepEqual(await call("identify", "2026/2"), { ...named, changed: false });
  assert.equal(reads.length, 3);
  assert.equal(writes.length, 3);
  state.set(`accountDeletions/${uid}`, {});
  await assert.rejects(call("identify", "2026/2"), { code: "permission-denied" });
});
