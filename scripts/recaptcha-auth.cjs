const { createRequire } = require("node:module");
const { createInterface } = require("node:readline/promises");

const modes = ["AUDIT", "ENFORCE", "OFF"];
const usage = "Uso: node scripts/recaptcha-auth.cjs --projeto ID_DO_PROJETO [--modo AUDIT|ENFORCE|OFF]";

function parseArgs(args) {
  const [projectFlag, project, modeFlag, mode] = args;
  if (![2, 4].includes(args.length) || projectFlag !== "--projeto"
    || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project ?? "") || project !== project.trim()
    || (args.length === 4 && (modeFlag !== "--modo" || !modes.includes(mode)))) {
    throw new Error(usage);
  }
  return { project, mode };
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
  const state = config.recaptchaConfig?.emailPasswordEnforcementState;
  return {
    projeto: project,
    servico: config.subtype === "IDENTITY_PLATFORM" ? "Identity Platform"
      : config.subtype === "FIREBASE_AUTH" ? "Firebase Authentication" : "Não informado",
    provedorEmailHabilitado: config.signIn?.email?.enabled === true,
    senhaObrigatoria: config.signIn?.email?.passwordRequired === true,
    modo: modes.includes(state) ? state : state ? "Estado não reconhecido" : "Não configurado",
    regraDeBloqueioPorScore: (config.recaptchaConfig?.managedRules ?? []).some(rule => rule.action === "BLOCK"),
  };
}

async function run(args, { http = fetch, token = getAccessToken, approve = confirm, print = console.log } = {}) {
  if (args.length === 1 && args[0] === "--ajuda") return print(usage);
  const { project, mode } = parseArgs(args);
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
  if (current.modo === mode) return print("O projeto já está no modo solicitado.");
  if (current.servico !== "Identity Platform") throw new Error("Confirme que o projeto usa Firebase Authentication com Identity Platform.");
  if (mode !== "OFF" && !current.provedorEmailHabilitado) throw new Error("O provedor de e-mail precisa estar habilitado.");
  print(`Alteração solicitada para ${project} — ${current.modo} → ${mode}.`);
  if (!(await approve(`${project} ${mode}`))) throw new Error("Alteração cancelada. Confirme em um terminal interativo.");
  const latest = await read();
  if (JSON.stringify(latest) !== JSON.stringify(current)) throw new Error("A configuração mudou desde a consulta. Execute novamente e revise os valores.");

  await request("PATCH", `${endpoint}?updateMask=recaptchaConfig.emailPasswordEnforcementState`, {
    recaptchaConfig: { emailPasswordEnforcementState: mode },
  });
  const saved = await read();
  if (saved.modo !== mode) throw new Error("A API ainda não retornou o modo solicitado. Confira o estado antes de repetir a operação.");
  print(JSON.stringify(saved, null, 2));
}

if (require.main === module) {
  run(process.argv.slice(2)).catch(error => {
    console.error(error instanceof SyntaxError ? "A resposta administrativa não pôde ser interpretada." : error.message);
    process.exitCode = 1;
  });
}

module.exports = { run };
