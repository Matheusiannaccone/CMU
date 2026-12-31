const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const { HttpsError } = require("firebase-functions/v2/https");

function loadFunctions(overrides = {}) {
  const source = fs.readFileSync(path.join(__dirname, "..", "index.js"), "utf8");
  const state = new Map(overrides.documents ?? []);
  const calls = {
    recursiveDelete: [],
    authDeleted: [],
    privateWrites: [],
    documentDeletes: [],
    semesterWrites: [],
  };

  function createRef(refPath) {
    const read = () => ({
      exists: state.has(refPath) || refPath.startsWith("usuarios/"),
      data: () => state.get(refPath),
    });
    return {
      path: refPath,
      get: async () => read(),
      update: async data => state.set(refPath, { ...state.get(refPath), ...data }),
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
        state.delete(refPath);
        calls.documentDeletes.push(refPath);
      },
    };
  }

  const db = {
    collection: createRef,
    async recursiveDelete(ref) {
      calls.recursiveDelete.push(ref.path);
      if (overrides.failRecursive) throw new Error("write failed");
    },
    runTransaction: async callback => callback({
      get: async ref => {
        if (ref.count === undefined) return ref.get();
        const names = (overrides.semesters?.[ref.path] ?? []).slice(0, ref.count);
        return { size: names.length, docs: names.map((nome, i) => ({ id: `legacy-${i}`, data: () => ({ nome }) })) };
      },
      create: (ref, data) => calls.semesterWrites.push({ path: ref.path, nome: data.nome }),
      set(ref, data, options) {
        state.set(ref.path, { ...state.get(ref.path), ...data });
        if (ref.path.startsWith("usuarios_priv/")) calls.privateWrites.push({ path: ref.path, data, options });
      },
      update(ref, data) { return ref.update(data); },
      delete(ref) { return ref.delete(); },
    }),
  };

  const auth = {
    async verifyIdToken(_token, checkRevoked) {
      assert.equal(checkRevoked, true);
      if (overrides.invalidToken) throw Object.assign(new Error("invalid"), { code: overrides.invalidToken });
      return { uid: overrides.uid || "user-a", auth_time: overrides.authTime ?? Math.floor(Date.now() / 1000) };
    },
    async deleteUser(uid) {
      if (overrides.failAuthDelete) throw new Error("Auth unavailable");
      calls.authDeleted.push(uid);
    },
    async getUser(uid) {
      if (overrides.getUserError) throw overrides.getUserError;
      return { uid, email: overrides.authEmail || "new@example.com" };
    },
  };

  const modules = {
    "./semesterGrades": require("../semesterGrades"),
    "./legacySemester": require("../legacySemester"),
    "./accountLifecycle": require("../accountLifecycle"),
    "firebase-functions/v2/https": {
      onCall: (options, handler) => Object.assign(handler, { options }),
      onRequest: (_options, handler) => handler,
      HttpsError,
    },
    "firebase-functions/v1": {
      region: () => {
        const api = { auth: { user: () => ({ onCreate: handler => handler, onDelete: handler => handler }) } };
        return { ...api, runWith: () => api };
      },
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
    process: { env: overrides.env ?? {} },
    require(name) {
      assert.ok(modules[name], `unexpected module: ${name}`);
      return modules[name];
    },
  };

  vm.runInNewContext(source, context);
  return { handlers: context.exports, calls, state };
}

test("App Check usa opções nativas independentes e dispensa tokens no emulador", () => {
  const { handlers } = loadFunctions();
  const { handlers: academic } = loadFunctions({ env: { CMU_APP_CHECK_ACADEMICO: "true" } });
  const { handlers: profile } = loadFunctions({ env: { CMU_APP_CHECK_PERFIL: "true" } });
  const { handlers: emulated } = loadFunctions({ env: {
    FUNCTIONS_EMULATOR: "true", CMU_APP_CHECK_ACADEMICO: "true", CMU_APP_CHECK_PERFIL: "true",
  } });
  for (const name of ["saveSemesterGrades", "migrateLegacySemester", "createSemester"]) {
    assert.equal(handlers[name].options.enforceAppCheck, false);
    assert.equal(academic[name].options.enforceAppCheck, true);
    assert.equal(profile[name].options.enforceAppCheck, false);
    assert.equal(emulated[name].options.enforceAppCheck, false);
  }
  assert.equal(handlers.syncEmail.options.enforceAppCheck, false);
  assert.equal(academic.syncEmail.options.enforceAppCheck, false);
  assert.equal(profile.syncEmail.options.enforceAppCheck, true);
  assert.equal(emulated.syncEmail.options.enforceAppCheck, false);
  assert.equal(handlers.verifyRecaptcha.options.enforceAppCheck, undefined);
});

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

function response() {
  return {
    statusCode: null, body: null, set() {},
    status(code) { this.statusCode = code; return this; },
    send(body) { this.body = body; },
  };
}

const deletion = { method: "POST", headers: { authorization: "Bearer synthetic-token" } };

test("deleteAccount clears once and the Auth event finalizes the marker", async () => {
  const { handlers, calls, state } = loadFunctions();
  const res = response();
  await handlers.deleteAccount(deletion, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(calls.recursiveDelete, ["usuarios/user-a"]);
  assert.deepEqual(calls.authDeleted, ["user-a"]);
  assert.equal(state.get("accountDeletions/user-a").cleared, true);
  await handlers.onUserDeleted({ uid: "user-a" });
  assert.equal(state.has("accountDeletions/user-a"), false);
  assert.equal(calls.recursiveDelete.length, 1);
});

test("deleteAccount rejects method, missing token, target and stale or invalid credentials", async () => {
  for (const [req, setup, expected] of [
    [{ ...deletion, method: "GET" }, {}, 405],
    [{ ...deletion, headers: {} }, {}, 401],
    [{ ...deletion, body: { uid: "user-b" } }, {}, 400],
    [deletion, { authTime: 1 }, 403],
    [deletion, { invalidToken: "auth/argument-error" }, 401],
    [deletion, { invalidToken: "auth/id-token-expired" }, 401],
    [deletion, { invalidToken: "auth/id-token-revoked" }, 401],
  ]) {
    const { handlers, calls } = loadFunctions(setup);
    const res = response();
    await handlers.deleteAccount(req, res);
    assert.equal(res.statusCode, expected);
    assert.deepEqual(calls.recursiveDelete, []);
    assert.deepEqual(calls.authDeleted, []);
  }
});

test("partial deletion keeps Auth, blocks writes and resumes", async () => {
  const setup = { failRecursive: true };
  const { handlers, calls, state } = loadFunctions(setup);
  const failed = response();
  await handlers.deleteAccount(deletion, failed);
  assert.equal(failed.statusCode, 503);
  assert.deepEqual(calls.authDeleted, []);
  assert.equal(state.get("accountDeletions/user-a").owner, null);
  await assert.rejects(handlers.createSemester({ auth: { uid: "user-a" }, data: { initialize: true } }),
    { code: "permission-denied" });
  await assert.rejects(handlers.syncEmail({ auth: { uid: "user-a" }, data: {} }), { code: "permission-denied" });
  setup.failRecursive = false;
  const retry = response();
  await handlers.deleteAccount(deletion, retry);
  assert.equal(retry.statusCode, 200);
  assert.deepEqual(calls.authDeleted, ["user-a"]);
});

test("retoma a etapa de Auth sem repetir a exclusão recursiva já confirmada", async () => {
  const setup = { failAuthDelete: true };
  const { handlers, calls, state } = loadFunctions(setup);
  const failed = response();
  await handlers.deleteAccount(deletion, failed);
  assert.equal(failed.statusCode, 503);
  assert.equal(state.get("accountDeletions/user-a").cleared, true);
  setup.failAuthDelete = false;
  const retry = response();
  await handlers.deleteAccount(deletion, retry);
  assert.equal(retry.statusCode, 200);
  assert.deepEqual(calls.recursiveDelete, ["usuarios/user-a"]);
  assert.deepEqual(calls.authDeleted, ["user-a"]);
});

test("syncEmail only uses canonical Auth data and ignores repeated writes or late signup data", async () => {
  const { handlers, calls } = loadFunctions({ authEmail: "canonical@example.com" });
  await assert.rejects(handlers.syncEmail({ data: {} }), { code: "unauthenticated" });
  const context = { auth: { uid: "user-a" } };
  await assert.rejects(handlers.syncEmail({ ...context, data: { uid: "user-b" } }), { code: "invalid-argument" });
  await assert.rejects(handlers.syncEmail({ ...context, data: { email: "other@example.com" } }), { code: "invalid-argument" });
  assert.equal((await handlers.syncEmail({ ...context, data: {} })).changed, true);
  assert.equal((await handlers.syncEmail({ ...context, data: {} })).changed, false);
  await handlers.onUserCreated({ uid: "user-a", email: "old@example.com" });
  assert.equal(calls.privateWrites.length, 1);
  assert.equal(calls.privateWrites[0].path, "usuarios_priv/user-a");
  assert.equal(calls.privateWrites[0].data.email, "canonical@example.com");
});

test("syncEmail can recover after a transient Auth failure", async () => {
  const setup = { getUserError: new Error("backend failure") };
  const { handlers } = loadFunctions(setup);
  const input = { auth: { uid: "user-a" }, data: {} };
  await assert.rejects(handlers.syncEmail(input), { code: "unavailable" });
  delete setup.getUserError;
  assert.equal((await handlers.syncEmail(input)).changed, true);
});
