const assert = require("node:assert/strict");
const test = require("node:test");
const { run } = require("../../scripts/recaptcha-auth.cjs");

const project = "demo-cmu-auth";
const args = ["--projeto", project];

function fixture(mode, changes = {}) {
  const config = {
    subtype: "IDENTITY_PLATFORM",
    signIn: { email: { enabled: true, passwordRequired: true } },
    client: { apiKey: "marcador-que-nao-deve-aparecer" },
    recaptchaConfig: {
      emailPasswordEnforcementState: mode,
      phoneEnforcementState: "OFF",
      managedRules: [{ action: "BLOCK", endScore: 0.5 }],
    },
    ...changes,
  };
  const requests = [];
  const output = [];
  const deps = {
    token: async () => "credencial-sintetica",
    approve: async () => assert.fail("A operação não deveria pedir confirmação"),
    print: message => output.push(message),
    http: async (url, options) => {
      requests.push({ url, ...options });
      if (options.method === "PATCH") Object.assign(config.recaptchaConfig, JSON.parse(options.body).recaptchaConfig);
      return Response.json(config);
    },
  };
  return { config, requests, output, deps };
}

test("consulta por padrão e omite os campos sensíveis da resposta", async () => {
  const { requests, output, deps } = fixture(undefined);
  await run(args, deps);
  assert.deepEqual(requests.map(request => request.method), ["GET"]);
  assert.equal(requests[0].headers["x-goog-user-project"], project);
  assert.equal(JSON.parse(output[0]).modo, "Não configurado");
  assert.deepEqual(JSON.parse(output[0]).managedRules, [{ action: "BLOCK", endScore: 0.5 }]);
  assert.doesNotMatch(output.join("\n"), /marcador-que-nao-deve-aparecer|credencial-sintetica/);
});

test("ajuda e entradas inválidas não solicitam credenciais", async () => {
  const deps = { token: () => assert.fail("Acesso indevido"), print: () => {} };
  await run(["--ajuda"], deps);
  for (const invalid of [[], ["--projeto", "../outro"], [...args, "--modo", "audit"], [...args, "--modo", "OFF", "--sim"],
    [...args, "--bloquear-ate", "0.6"], [...args, "--modo", "AUDIT", "--bloquear-ate", "0.65"],
    [...args, "--modo", "AUDIT", "--bloquear-ate", "0,6"]]) {
    await assert.rejects(run(invalid, deps), /Uso:/);
  }
});

for (const mode of ["AUDIT", "ENFORCE", "OFF"]) {
  test(`confirma o destino e envia somente o campo do modo ${mode}`, async () => {
    const { config, requests, output, deps } = fixture(mode === "OFF" ? "AUDIT" : "OFF");
    deps.approve = async expected => {
      assert.equal(expected, `${project} ${mode} [{"action":"BLOCK","endScore":0.5}]`);
      assert.equal(requests.length, 1);
      return true;
    };
    await run([...args, "--modo", mode], deps);
    assert.deepEqual(requests.map(request => request.method), ["GET", "GET", "PATCH", "GET"]);
    assert.equal(requests[2].url, `https://identitytoolkit.googleapis.com/admin/v2/projects/${project}/config?updateMask=recaptchaConfig.emailPasswordEnforcementState`);
    assert.deepEqual(JSON.parse(requests[2].body), { recaptchaConfig: { emailPasswordEnforcementState: mode } });
    assert.equal(config.recaptchaConfig.phoneEnforcementState, "OFF");
    assert.deepEqual(config.recaptchaConfig.managedRules, [{ action: "BLOCK", endScore: 0.5 }]);
    assert.equal(JSON.parse(output.at(-1)).modo, mode);
  });
}

test("cancelamento, modo repetido e projeto sem upgrade deixam somente consultas", async () => {
  const cancelled = fixture("OFF");
  cancelled.deps.approve = async () => false;
  await assert.rejects(run([...args, "--modo", "AUDIT"], cancelled.deps), /cancelada/);
  const same = fixture("OFF");
  await run([...args, "--modo", "OFF"], same.deps);
  const baseAuth = fixture(undefined, { subtype: "FIREBASE_AUTH" });
  await assert.rejects(run([...args, "--modo", "ENFORCE"], baseAuth.deps), /Identity Platform/);
  for (const { requests } of [cancelled, same, baseAuth]) {
    assert.deepEqual(requests.map(request => request.method), ["GET"]);
  }
});

test("alteração concorrente durante a confirmação cancela a escrita", async () => {
  const { config, requests, deps } = fixture("OFF");
  deps.approve = async () => {
    config.recaptchaConfig.emailPasswordEnforcementState = "AUDIT";
    return true;
  };
  await assert.rejects(run([...args, "--modo", "ENFORCE"], deps), /configuração mudou/);
  assert.deepEqual(requests.map(request => request.method), ["GET", "GET"]);
});

test("falha no PATCH não é repetida e a resposta de erro fica privada", async () => {
  const { deps, requests } = fixture("OFF");
  const normal = deps.http;
  deps.approve = async () => true;
  deps.http = async (url, options) => {
    if (options.method !== "PATCH") return normal(url, options);
    requests.push(options);
    return Response.json({ error: "detalhe-privado" }, { status: 403 });
  };
  await assert.rejects(run([...args, "--modo", "AUDIT"], deps), { message: "Identity Platform retornou HTTP 403 no PATCH. Confira API, projeto e permissões." });
  assert.deepEqual(requests.map(request => request.method), ["GET", "GET", "PATCH"]);
});

test("configura AUDIT com bloqueio até 0,6 e depois permite ativar somente ENFORCE", async () => {
  const { config, deps, requests } = fixture(undefined);
  delete config.recaptchaConfig.managedRules;
  deps.approve = async expected => {
    assert.equal(expected, `${project} AUDIT [{"action":"BLOCK","endScore":0.6}]`);
    return true;
  };
  await run([...args, "--modo", "AUDIT", "--bloquear-ate", "0.6"], deps);
  const patch = requests.find(request => request.method === "PATCH");
  assert.equal(new URL(patch.url).searchParams.get("updateMask"), "recaptchaConfig.emailPasswordEnforcementState,recaptchaConfig.managedRules");
  assert.deepEqual(JSON.parse(patch.body), {
    recaptchaConfig: { emailPasswordEnforcementState: "AUDIT", managedRules: [{ action: "BLOCK", endScore: 0.6 }] },
  });
  deps.approve = async expected => {
    assert.equal(expected, `${project} ENFORCE [{"action":"BLOCK","endScore":0.6}]`);
    return true;
  };
  await run([...args, "--modo", "ENFORCE"], deps);
  assert.deepEqual(JSON.parse(requests.filter(request => request.method === "PATCH").at(-1).body), {
    recaptchaConfig: { emailPasswordEnforcementState: "ENFORCE" },
  });
});

test("permite restaurar a lista vazia sem regravar o modo, após confirmação", async () => {
  const { deps, requests } = fixture("OFF");
  deps.approve = async expected => expected === `${project} OFF sem-regra`;
  await run([...args, "--modo", "OFF", "--bloquear-ate", "nenhuma"], deps);
  assert.equal(new URL(requests[2].url).searchParams.get("updateMask"), "recaptchaConfig.managedRules");
  assert.deepEqual(JSON.parse(requests[2].body), { recaptchaConfig: { managedRules: [] } });
});

test("recusa alteração da lista compartilhada quando a proteção de telefone está ativa", async () => {
  for (const configChange of [{ phoneEnforcementState: "AUDIT", useSmsBotScore: true }, { useSmsTollFraudProtection: true }]) {
    const { config, deps, requests } = fixture("AUDIT");
    Object.assign(config.recaptchaConfig, configChange);
    await assert.rejects(run([...args, "--modo", "AUDIT", "--bloquear-ate", "0.6"], deps), /compartilhada/);
    assert.deepEqual(requests.map(request => request.method), ["GET"]);
  }
});

test("preserva política com múltiplos intervalos e exige confirmação para substituir regra única", async () => {
  const multiple = fixture("AUDIT");
  multiple.config.recaptchaConfig.managedRules.push({ action: "BLOCK", endScore: 0.6 });
  await assert.rejects(run([...args, "--modo", "AUDIT", "--bloquear-ate", "0.7"], multiple.deps), /outros intervalos/);
  assert.equal(multiple.requests.length, 1);
  const single = fixture("AUDIT");
  single.deps.approve = async () => false;
  await assert.rejects(run([...args, "--modo", "AUDIT", "--bloquear-ate", "0.6"], single.deps), /cancelada/);
  assert.equal(single.requests.length, 1);
  assert.equal(single.config.recaptchaConfig.managedRules[0].endScore, 0.5);
});

test("detecta alteração concorrente do score mesmo quando o modo permanece igual", async () => {
  const { config, deps, requests } = fixture("AUDIT");
  deps.approve = async () => {
    config.recaptchaConfig.managedRules[0].endScore = 0.4;
    return true;
  };
  await assert.rejects(run([...args, "--modo", "AUDIT", "--bloquear-ate", "0.6"], deps), /configuração mudou/);
  assert.deepEqual(requests.map(request => request.method), ["GET", "GET"]);
});
