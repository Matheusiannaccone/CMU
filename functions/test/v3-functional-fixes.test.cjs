const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

class HttpsError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function loadFunctions(overrides = {}) {
  const source = fs.readFileSync(path.join(__dirname, "..", "index.js"), "utf8");
  const calls = {
    recursiveDelete: [],
    authDeleted: [],
    privateWrites: [],
    documentDeletes: [],
    semesterWrites: [],
  };

  function createRef(refPath) {
    return {
      path: refPath,
      collection(name) {
        return createRef(`${refPath}/${name}`);
      },
      doc(id) {
        return createRef(`${refPath}/${id}`);
      },
      limit(count) {
        return { path: refPath, count };
      },
      async set(data, options) {
        calls.privateWrites.push({ path: refPath, data, options });
      },
      async delete() {
        calls.documentDeletes.push(refPath);
      },
    };
  }

  const db = {
    collection: createRef,
    async recursiveDelete(ref) {
      calls.recursiveDelete.push(ref.path);
    },
    runTransaction: async callback => callback({
      get: async ref => {
        if (ref.count === undefined) return { exists: true };
        const names = (overrides.semesters?.[ref.path] ?? []).slice(0, ref.count);
        return { size: names.length, docs: names.map((nome, i) => ({ id: `legacy-${i}`, data: () => ({ nome }) })) };
      },
      create: (ref, data) => calls.semesterWrites.push({ path: ref.path, nome: data.nome }),
      update() {},
    }),
  };

  const auth = {
    async verifyIdToken() {
      return { uid: overrides.uid || "user-a" };
    },
    async deleteUser(uid) {
      calls.authDeleted.push(uid);
    },
    async getUser(uid) {
      if (overrides.getUserError) throw overrides.getUserError;
      return { uid, email: overrides.authEmail || "new@example.com" };
    },
  };

  const modules = {
    "firebase-functions/v2/https": {
      onCall: (_options, handler) => handler,
      onRequest: (_options, handler) => handler,
      HttpsError,
    },
    "firebase-functions/v1": {
      region: () => ({ auth: { user: () => ({ onCreate: handler => handler }) } }),
    },
    "firebase-functions/firestore": {
      onDocumentDeleted: (_options, handler) => handler,
    },
    "firebase-functions/params": {
      defineSecret: () => ({ value: () => "test-secret" }),
    },
    "firebase-admin/firestore": {
      FieldValue: { serverTimestamp: () => "server-timestamp", increment: amount => amount },
    },
    "firebase-admin": {
      initializeApp() {},
      firestore: () => db,
      auth: () => auth,
    },
  };

  const context = {
    Date: overrides.now ? class extends Date {
      constructor() { super(overrides.now); }
    } : Date,
    console: { log() {}, warn() {}, error() {} },
    exports: {},
    fetch: async () => ({ json: async () => ({ success: true, action: "test", score: 1 }) }),
    process: { env: {} },
    require(name) {
      assert.ok(modules[name], `unexpected module: ${name}`);
      return modules[name];
    },
  };

  vm.runInNewContext(source, context);
  return { handlers: context.exports, calls };
}

for (const [now, current, previous, future] of [
  ["2027-07-01T02:59:59Z", "2027/1", "2026/2", "2027/2"],
  ["2027-07-01T03:00:00Z", "2027/2", "2027/1", "2028/1"],
  ["2028-01-01T02:59:59Z", "2027/2", "2027/1", "2028/1"],
  ["2028-01-01T03:00:00Z", "2028/1", "2027/2", "2028/2"],
]) {
  test(`createSemester respeita o calendário de São Paulo em ${now}`, async () => {
    const { handlers, calls } = loadFunctions({ now });
    const create = nome => handlers.createSemester({ auth: { uid: "user-a" }, data: { nome } });
    await assert.rejects(create(future), {
      code: "invalid-argument",
      message: "Não é possível cadastrar um semestre futuro.",
    });
    await assert.rejects(create("2030/1"), { code: "invalid-argument" });
    const automatic = await handlers.createSemester({ auth: { uid: "user-a" }, data: { initialize: true } });
    assert.equal(automatic.nome, current);
    await create(previous);
    assert.deepEqual(calls.semesterWrites.map(write => write.nome), [current, previous]);
  });
}

for (const [now, minYear] of [
  ["2028-01-01T02:59:59Z", 2017],
  ["2028-01-01T03:00:00Z", 2018],
  ["2010-07-01T03:00:00Z", 2000],
]) {
  test(`createSemester aplica o ano mínimo ${minYear} em ${now}`, async () => {
    const { handlers, calls } = loadFunctions({ now });
    const create = nome => handlers.createSemester({ auth: { uid: "user-a" }, data: { nome } });
    for (const nome of [`${minYear - 1}/2`, "1999/2"]) {
      await assert.rejects(create(nome), {
        code: "invalid-argument",
        message: `Não é possível cadastrar semestres anteriores a ${minYear}.`,
      });
    }
    if (minYear > 2000) await assert.rejects(create("2000/1"), { code: "invalid-argument" });
    await create(`${minYear}/1`);
    assert.deepEqual(calls.semesterWrites.map(write => write.nome), [`${minYear}/1`]);
  });
}

test("initialize mantém o semestre antigo após a virada do período e exige autenticação", async () => {
  const { handlers, calls } = loadFunctions({
    now: "2028-01-01T03:00:00Z",
    semesters: { "usuarios/user-a/semestres": ["2000/1"] },
  });
  const data = { initialize: true };
  await assert.rejects(handlers.createSemester({ data }), { code: "unauthenticated" });
  const result = await handlers.createSemester({ auth: { uid: "user-a" }, data });
  assert.equal(result.id, "legacy-0");
  assert.equal(result.nome, "2000/1");
  assert.equal(result.created, false);
  assert.equal(calls.semesterWrites.length, 0);
});

test("createSemester normaliza o período, preserva duplicatas legadas e compara por UID", async () => {
  const { handlers, calls } = loadFunctions({
    now: "2027-07-01T03:00:00Z",
    semesters: { "usuarios/user-a/semestres": [" 2027 - 01 ", "2027/1", "2030/1"] },
  });
  const create = uid => handlers.createSemester({ auth: { uid }, data: { nome: " 2027 / 1 " } });
  await assert.rejects(create("user-a"), {
    code: "already-exists",
    message: "Este semestre já está cadastrado.",
  });
  assert.equal(calls.semesterWrites.length, 0);
  await create("user-b");
  assert.deepEqual(calls.semesterWrites.map(write => write.nome), ["2027/1"]);
  assert.match(calls.semesterWrites[0].path, /^usuarios\/user-b\/semestres\//);
});

test("deleteAccount recursively deletes only the authenticated user tree", async () => {
  const { handlers, calls } = loadFunctions({ uid: "user-a" });
  const response = { statusCode: null, body: null, status(code) { this.statusCode = code; return this; }, send(body) { this.body = body; } };

  await handlers.deleteAccount(
    { headers: { authorization: "Bearer valid-token" } },
    response
  );

  assert.deepEqual(calls.recursiveDelete, ["usuarios/user-a"]);
  assert.deepEqual(calls.authDeleted, ["user-a"]);
  assert.equal(response.body, "Conta deletada com sucesso");
});

test("deleteAccount rejects requests without an authentication token", async () => {
  const { handlers, calls } = loadFunctions();
  const response = { statusCode: null, body: null, status(code) { this.statusCode = code; return this; }, send(body) { this.body = body; } };

  await handlers.deleteAccount({ headers: {} }, response);

  assert.equal(response.statusCode, 401);
  assert.equal(response.body, "Não autorizado");
  assert.deepEqual(calls.recursiveDelete, []);
  assert.deepEqual(calls.authDeleted, []);
});

test("deleteUserData cleans descendants and private data", async () => {
  const { handlers, calls } = loadFunctions();

  await handlers.deleteUserData({ params: { uid: "user-a" } });

  assert.deepEqual(calls.recursiveDelete, ["usuarios/user-a"]);
  assert.deepEqual(calls.documentDeletes, ["usuarios_priv/user-a"]);
});

test("syncEmail requires authentication and a valid email argument", async () => {
  const { handlers } = loadFunctions();

  await assert.rejects(() => handlers.syncEmail({ data: { email: "new@example.com" } }), {
    code: "unauthenticated",
  });
  await assert.rejects(() => handlers.syncEmail({ auth: { uid: "user-a" }, data: {} }), {
    code: "invalid-argument",
  });
});

test("syncEmail writes the canonical Auth email under request.auth.uid", async () => {
  const { handlers, calls } = loadFunctions({ authEmail: "New@Example.com" });

  const result = await handlers.syncEmail({
    auth: { uid: "user-a" },
    data: { uid: "user-b", email: "new@example.com" },
  });

  assert.equal(result.success, true);
  assert.equal(calls.privateWrites.length, 1);
  assert.equal(calls.privateWrites[0].path, "usuarios_priv/user-a");
  assert.equal(calls.privateWrites[0].data.email, "New@Example.com");
  assert.equal(calls.privateWrites[0].data.updatedAt, "server-timestamp");
  assert.equal(calls.privateWrites[0].options.merge, true);
});

test("syncEmail rejects an email that differs from Firebase Auth", async () => {
  const { handlers } = loadFunctions({ authEmail: "canonical@example.com" });

  await assert.rejects(() => handlers.syncEmail({
    auth: { uid: "user-a" },
    data: { email: "other@example.com" },
  }), { code: "invalid-argument" });
});

test("syncEmail converts unexpected backend failures to an internal error", async () => {
  const { handlers } = loadFunctions({ getUserError: new Error("backend failure") });

  await assert.rejects(() => handlers.syncEmail({
    auth: { uid: "user-a" },
    data: { email: "new@example.com" },
  }), { code: "internal" });
});

test("stale subject deletion is chunked and keeps current document ids", async () => {
  const sourcePath = path.join(
    __dirname,
    "..",
    "..",
    "public",
    "firestore",
    "salvarNotas.js"
  );
  let source = fs.readFileSync(sourcePath, "utf8");
  source = source.replace(/^import[\s\S]*?;\r?\n/gm, "");
  source = source.replace("export function getStaleMateriaIds", "function getStaleMateriaIds");
  source += "\nglobalThis.testApi = { getStaleMateriaIds, commitSemesterBatches };";

  const docs = Array.from({ length: 903 }, (_, index) => ({
    id: `materia${index + 1}`,
    ref: { path: `materias/materia${index + 1}` },
  }));
  const commits = [];
  const context = {
    auth: { currentUser: null },
    db: {},
    document: { getElementById: () => null },
    writeBatch: () => {
      const deleted = [];
      return {
        delete(ref) { deleted.push(ref.path); },
        async commit() { commits.push(deleted); },
      };
    },
    console,
  };

  vm.runInNewContext(source, context);
  assert.deepEqual(
    Array.from(context.testApi.getStaleMateriaIds(
      ["materia1", "materia2", "legacy"],
      ["materia1", "materia2"]
    )),
    ["legacy"]
  );

  const averagePath = "medias/semestre";
  await context.testApi.commitSemesterBatches(docs, ["materia1", "materia2"], context.writeBatch(), {
    ref: { path: averagePath }, data: null,
  });

  assert.equal(commits.length, 3);
  assert.deepEqual(commits.map(chunk => chunk.length), [450, 450, 2]);
  assert.equal(commits.at(-1).at(-1), averagePath);
  assert.ok(commits.flat().every(pathname => ![
    "materias/materia1",
    "materias/materia2",
  ].includes(pathname)));
});
