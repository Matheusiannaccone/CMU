const { createRequire } = require("node:module");
const { createInterface } = require("node:readline/promises");

const modes = ["AUDIT", "ENFORCE", "OFF"];
const usage = "Uso: node scripts/recaptcha-auth.cjs --projeto ID_DO_PROJETO [--modo AUDIT|ENFORCE|OFF [--bloquear-ate 0.0–1.0|nenhuma]]";
const unspecifiedState = "RECAPTCHA_PROVIDER_ENFORCEMENT_STATE_UNSPECIFIED";

function parseArgs(args) {
  const [projectFlag, project, modeFlag, mode, scoreFlag, score] = args;
  if (![2, 4, 6].includes(args.length) || projectFlag !== "--projeto"
    || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project ?? "") || project !== project.trim()
    || (args.length >= 4 && (modeFlag !== "--modo" || !modes.includes(mode)))
    || (args.length === 6 && (scoreFlag !== "--bloquear-ate" || !/^(?:0(?:\.[0-9])?|1(?:\.0)?|nenhuma)$/.test(score) || score !== score.trim()))) {
    throw new Error(usage);
  }
  return { project, mode, score };
}

async function getAccessToken() {
  try {
    const fromFunctions = createRequire(require.resolve("../functions/package.json"));
    const { applicationDefault } = fromFunctions("firebase-admin/app");
    return (await applicationDefault().getAccessToken()).access_token;
  } catch {
    throw new Error("Não foi possível obter credenciais ADC. Confira as dependências das Functions e a autenticação administrativa local.");
  }
}

async function confirm(expected) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return false;
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await terminal.question(`Digite ${expected} para confirmar: `)).trim() === expected;
  } finally {
    terminal.close();
  }
}

function summarize(project, config) {
  const recaptcha = config.recaptchaConfig ?? {};
  const state = recaptcha.emailPasswordEnforcementState;
  const phoneState = recaptcha.phoneEnforcementState;
  const rules = (recaptcha.managedRules ?? []).map(({ action, endScore }) => ({
    action: action ?? "RECAPTCHA_ACTION_UNSPECIFIED", endScore: endScore ?? 0,
  }));
  return {
    projeto: project,
    servico: config.subtype === "IDENTITY_PLATFORM" ? "Identity Platform"
      : config.subtype === "FIREBASE_AUTH" ? "Firebase Authentication" : "Não informado",
    provedorEmailHabilitado: config.signIn?.email?.enabled === true,
    senhaObrigatoria: config.signIn?.email?.passwordRequired === true,
    modo: modes.includes(state) ? state : !state || state === unspecifiedState ? "Não configurado" : "Estado não reconhecido",
    modoTelefone: !phoneState || phoneState === unspecifiedState ? "Não configurado" : phoneState,
    scoreDeBotsNoTelefone: recaptcha.useSmsBotScore === true,
    smsDefense: recaptcha.useSmsTollFraudProtection === true,
    regraDeBloqueioPorScore: rules.some(rule => rule.action === "BLOCK"),
    managedRules: rules,
  };
}

async function run(args, { http = fetch, token = getAccessToken, approve = confirm, print = console.log } = {}) {
  if (args.length === 1 && args[0] === "--ajuda") return print(usage);
  const { project, mode, score } = parseArgs(args);
  const endpoint = `https://identitytoolkit.googleapis.com/admin/v2/projects/${project}/config`;
  const accessToken = await token();
  const headers = { Authorization: `Bearer ${accessToken}`, "x-goog-user-project": project };

  async function request(method, url, body) {
    let response;
    try {
      response = await http(url, {
        method,
        headers: body ? { ...headers, "Content-Type": "application/json" } : headers,
        body: body && JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new Error(`Falha de comunicação no ${method}. Consulte a configuração antes de tentar novamente.`);
    }
    if (!response.ok) throw new Error(`Identity Platform retornou HTTP ${response.status} no ${method}. Confira API, projeto e permissões.`);
    return response.json();
  }

  const read = async () => summarize(project, await request("GET", endpoint));
  const current = await read();
  print(JSON.stringify(current, null, 2));

  if (!mode) return;
  const rules = score === undefined ? current.managedRules
    : score === "nenhuma" ? [] : [{ action: "BLOCK", endScore: Number(score) }];
  const rulesChanged = JSON.stringify(rules) !== JSON.stringify(current.managedRules);
  const modeChanged = current.modo !== mode;
  if (!modeChanged && !rulesChanged) return print("O projeto já está com o modo e a política solicitados.");
  if (current.servico !== "Identity Platform") throw new Error("Confirme que o projeto usa Firebase Authentication com Identity Platform.");
  if (mode !== "OFF" && !current.provedorEmailHabilitado) throw new Error("O provedor de e-mail precisa estar habilitado.");
  if (rulesChanged && (!["OFF", "Não configurado"].includes(current.modoTelefone) || current.scoreDeBotsNoTelefone || current.smsDefense)) {
    throw new Error("managedRules é compartilhada. Revise a proteção de telefone antes de alterar a política do projeto.");
  }
  if (rulesChanged && (current.managedRules.length > 1 || current.managedRules.some(rule => rule.action !== "BLOCK"))) {
    throw new Error("A política tem outros intervalos ou ações. Revise a lista completa antes de substituí-la.");
  }
  print(`Alteração solicitada para ${project} — ${current.modo} → ${mode}.`);
  const policy = rules.length ? JSON.stringify(rules) : "sem-regra";
  print(`Política de pontuação solicitada — ${policy}.`);
  if (!(await approve(`${project} ${mode} ${policy}`))) throw new Error("Alteração cancelada. Confirme em um terminal interativo.");
  const latest = await read();
  if (JSON.stringify(latest) !== JSON.stringify(current)) throw new Error("A configuração mudou desde a consulta. Execute novamente e revise os valores.");

  const recaptchaConfig = {};
  if (modeChanged) recaptchaConfig.emailPasswordEnforcementState = mode;
  if (rulesChanged) recaptchaConfig.managedRules = rules;
  const mask = Object.keys(recaptchaConfig).map(field => `recaptchaConfig.${field}`).join(",");
  await request("PATCH", `${endpoint}?updateMask=${mask}`, { recaptchaConfig });
  const saved = await read();
  if (saved.modo !== mode || JSON.stringify(saved.managedRules) !== JSON.stringify(rules)) {
    throw new Error("A API ainda não retornou o modo e a política solicitados. Confira o estado antes de repetir a operação.");
  }
  print(JSON.stringify(saved, null, 2));
}

if (require.main === module) {
  run(process.argv.slice(2)).catch(error => {
    console.error(error instanceof SyntaxError ? "A resposta administrativa não pôde ser interpretada." : error.message);
    process.exitCode = 1;
  });
}

module.exports = { run };
