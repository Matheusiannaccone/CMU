const { test, expect, schema, db, auth } = require("./harness.cjs");

async function fillGrades(page, index = 1, as = true) {
  await page.locator(`[name="materia${index}_nome"]`).fill("CMU_PRIVATE_SUBJECT_CANARY");
  for (const [number, value] of [[1, "2"], [2, "4"], [3, "6"], [4, "8"], ...(as ? [[5, "9"]] : [])]) {
    await page.locator(`[name="materia${index}_nota${number}"]`).fill(value);
  }
}

async function registration(page, analytics) {
  await page.locator("#nome").fill("CMU_PRIVATE_NAME_CANARY");
  await page.locator("#sobrenome").fill("Sintetico");
  await page.locator("#nascimento").fill("2000-01-01");
  await page.locator("#area").selectOption("engenharias");
  await page.locator("#curso").selectOption("eng_computacao");
  await page.locator("#email").fill(analytics.credentials.email);
  await page.locator("#senha").fill(analytics.credentials.password);
}

async function registerSuccessfully(page, analytics) {
  await analytics.one("sign_up", () => page.locator("#registerBtn").click());
  await analytics.snapshotAccount();
  await expect(page).toHaveURL(/\/index\.html$/);
  await expect(page.locator("#logoutBtn")).toBeVisible();
}

async function fillLogin(page, analytics) {
  await page.locator("#email").fill(analytics.credentials.email);
  await page.locator("#password").fill(analytics.credentials.password);
}

async function loginSuccessfully(page, analytics) {
  await analytics.goto("/login.html");
  await fillLogin(page, analytics);
  await analytics.one("login", () => page.locator("#loginBtn").click());
  await expect(page).toHaveURL(/\/index\.html$/);
  await expect(page.locator("#logoutBtn")).toBeVisible();
}

async function firstSemesterId(page) {
  await expect(page.locator("#semestreSelect")).toBeEnabled();
  await expect(page.locator("#semestreSelect option:checked")).toHaveText(/^\d{4}\/[12]$/);
  await expect(page.locator("#salvarNotasBtn")).toBeEnabled();
  return page.locator("#semestreSelect").inputValue();
}

async function save(page, analytics, type) {
  await analytics.one("save_grades", () => page.locator("#salvarNotasBtn").click(), { save_type: type });
}

async function navigation(page, analytics, selector, area, destination) {
  const count = analytics.count("page_view");
  await analytics.one("navigation_click", () => page.locator(selector).click(), { navigation_area: area, destination });
  await analytics.wait("page_view", count + 1);
}

test("Etapa 6.1 — mede os três caminhos de identificação e respeita a privacidade", async ({ page, analytics: a }) => {
  expect(Object.keys(schema)).toHaveLength(44);
  const user = await auth.createUser({ ...a.credentials, emailVerified: true });
  await a.snapshotAccount();
  const profile = db.collection("usuarios").doc(user.uid);
  await profile.set({ nome: "Teste", sobrenome: "Migração", nascimento: "2000-01-01", curso: "eng_civil" });
  const semesters = profile.collection("semestres");
  for (const id of ["a", "b", "c", "d"]) {
    await semesters.doc(id).set({ nome: "Histórico" });
    await semesters.doc(id).collection("materias").doc("preservada").set({ nome: "CMU_PRIVATE_SUBJECT_CANARY", ac1: 0 });
  }
  await loginSuccessfully(page, a);
  const dialog = page.locator("#legacySemesterDialog");
  const period = page.locator("#legacyPeriod");
  const confirm = page.locator("#confirmLegacyPeriod");
  const count = name => a.sdkEvents.filter(event => event.name === `legacy_semester_${name}`).length;
  const awaitCount = (name, expected) => expect.poll(() => count(name)).toBe(expected);
  const selectPeriod = async () => {
    const option = period.locator("option:not([disabled])").nth(1);
    await period.selectOption(await option.getAttribute("value"));
  };
  const identified = source => expect.poll(() => a.sdkEvents.filter(e => e.name === "legacy_semester_identified"
    && e.payload.migration_source === source)).toHaveLength(1);
  await expect(dialog).toBeVisible();
  await awaitCount("prompt_view", 1);
  await selectPeriod();
  await confirm.click();
  await identified("initial_prompt");
  await awaitCount("prompt_view", 2);
  await page.locator("#askLegacyDefer").click();
  await awaitCount("warning_view", 1);
  expect(count("deferred")).toBe(0);
  await page.locator("#returnLegacyIdentify").click();
  await selectPeriod();
  await confirm.click();
  await identified("warning_return");
  await awaitCount("prompt_view", 3);
  await page.locator("#askLegacyDefer").click();
  await page.locator("#confirmLegacyDefer").click();
  await awaitCount("deferred", 1);
  await awaitCount("prompt_view", 4);
  await page.locator("#askLegacyDefer").click();
  await page.locator("#confirmLegacyDefer").click();
  await awaitCount("deferred", 2);
  await page.locator("#semestreSelect").selectOption("c");
  await page.locator("#nameLegacySemester").click();
  await selectPeriod();
  await page.route("**/migrateLegacySemester", route => route.fulfill({
    status: 503, headers: { "Access-Control-Allow-Origin": "*" },
    json: { error: { status: "UNAVAILABLE", message: "Falha simulada" } }
  }), { times: 1 });
  await confirm.click();
  await expect(page.locator("#legacySemesterError")).toBeVisible();
  await awaitCount("identify_attempt", 3);
  expect(count("identified")).toBe(2);
  await confirm.click();
  await identified("semester_selector");
  await awaitCount("identify_attempt", 4);
  await expect(dialog).toBeHidden();

  await page.evaluate(() => localStorage.setItem("cmu_analytics_opt_out", "true"));
  await page.reload();
  await expect(page.locator("#semestreSelect")).toBeEnabled();
  await page.locator("#semestreSelect").selectOption("d");
  await page.locator("#nameLegacySemester").click();
  await selectPeriod();
  await confirm.click();
  await expect(dialog).toBeHidden();
  expect(count("prompt_view")).toBe(5);
  expect(count("warning_view")).toBe(3);
  expect(count("identify_attempt")).toBe(4);
  expect(count("identified")).toBe(3);
});

test("usuário 1 — jornada histórica, falhas e privacidade", async ({ page, context, analytics: a }) => {
  console.log("Jornada 1: aquisição, calculadora e navegação");
  page.on("dialog", dialog => dialog.accept(dialog.type() === "prompt" ? "2026/1" : undefined));
  await a.goto("/index.html?utm_source=newsletter&utm_medium=email&utm_campaign=cmu_divulgacao#CMU_PRIVATE_NAME_CANARY");
  expect(a.events.some(e => e._fv === "1")).toBeTruthy();
  expect(a.events.some(e => e._ss === "1")).toBeTruthy();
  expect(a.events.some(e => e.cs === "newsletter" && e.cm === "email" && e.cn === "cmu_divulgacao")).toBeTruthy();
  // A genuine foreground interval supplies native engagement; no app timer is introduced.
  await page.waitForTimeout(1100);
  await a.one("calculator_start", () => fillGrades(page));
  for (const field of ["ac1", "ac2", "af", "ag", "as"]) {
    expect(a.events.filter(e => e.en === "grade_field_used" && e["ep.field_name"] === field)).toHaveLength(1);
  }
  await a.one("subject_add", () => page.locator("#adicionarMateriaBtn").click());
  await fillGrades(page, 2);
  expect(a.count("calculator_start")).toBe(1);
  expect(a.count("as_calculation_used")).toBe(1);
  await a.one("subject_remove", () => page.locator("#removerMateriaBtn").click());
  await a.one("calculate_af", () => page.locator("#calcularAFBtn").click(), { minimum_mode: "default" });
  await a.one("save_grades_unauthenticated", () => page.locator("#salvarNotasBtn").click());
  await expect(page.locator("#gradesStatus")).toBeEmpty();
  await expect(page.locator("#gradesFeedback")).toHaveText("Entre ou crie uma conta gratuita para salvar suas notas.");
  await navigation(page, a, '.site-nav a[href="sobre.html"]', "main_menu", "about");
  await navigation(page, a, '.site-footer-links a[href="contato.html"]', "footer", "contact");
  await navigation(page, a, '.site-footer-links a[href="privacidade.html"]', "footer", "privacy");
  await navigation(page, a, "#loginBtn", "header", "login");
  await navigation(page, a, '.auth-container .link a', "auth", "signup");
  await a.wait("auth_page_switch");
  await a.one("sign_up_validation_error", () => page.locator("#registerBtn").click());
  await registration(page, a);
  console.log("Jornada 1: cadastro e falhas controladas");
  // Faults are injected at the SDK boundary; real UI and error handlers run.
  await a.fault("createUserWithEmailAndPassword", "auth/email-already-in-use");
  await a.one("sign_up_failure", () => page.locator("#registerBtn").click(), { failure_stage: "account_creation" });
  await a.fault("runTransaction", "permission-denied");
  await a.one("sign_up_failure", () => page.locator("#registerBtn").click(), { failure_stage: "profile_creation" });
  // Account exists after the injected profile failure. Remove only this synthetic account.
  const incomplete = await auth.getUserByEmail(a.credentials.email);
  await auth.deleteUser(incomplete.uid);
  await page.evaluate(async () => {
    const { auth } = await import("/firebase/auth.js");
    const { signOut } = await import("https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js");
    await signOut(auth);
  });
  await a.goto("/cadastro.html");
  await registration(page, a);
  await registerSuccessfully(page, a);
  const user = await auth.getUserByEmail(a.credentials.email);
  console.log("Jornada 1: salvamento concorrente e persistência");
  const semesterId = await firstSemesterId(page);
  await fillGrades(page);
  await a.wait("calculator_start", 2);
  // Both tabs load revision zero. Only the first confirmed save emits success.
  const peer = await context.newPage();
  await peer.goto("/index.html");
  await expect(peer.locator("#logoutBtn")).toBeVisible();
  await expect(peer.locator("#salvarNotasBtn")).toBeEnabled();
  await fillGrades(peer);
  await a.wait("calculator_start", 3);
  const peerDraft = "Rascunho da outra aba";
  await peer.locator('[name="materia1_nome"]').fill(peerDraft);
  const beforeConcurrent = a.count("save_grades");
  await save(page, a, "first_save");
  await peer.locator("#salvarNotasBtn").click();
  const conflict = peer.locator("#gradesConflict");
  await expect(conflict).toContainText("Semestre atualizado em outra sessão");
  await expect(conflict).toBeVisible();
  await conflict.getByRole("button", { name: "Manter rascunho" }).click();
  await expect(conflict).toBeHidden();
  await expect.poll(() => a.sdkEvents.filter(event => event.name === "save_grades_failure" &&
    event.payload.save_failure_reason === "conflict").length).toBe(1);
  await expect(peer.locator('[name="materia1_nome"]')).toHaveValue(peerDraft);
  expect(a.count("save_grades")).toBe(beforeConcurrent + 1);
  expect(a.events.filter(e => e.en === "save_grades" && e["ep.save_type"] === "first_save")).toHaveLength(1);
  await peer.close();
  await page.locator("#adicionarMateriaBtn").click();
  await fillGrades(page, 2);
  await save(page, a, "update_existing");
  await page.locator("#removerMateriaBtn").click();
  await save(page, a, "update_existing");
  const subjects = db.collection("usuarios").doc(user.uid).collection("semestres").doc(semesterId).collection("materias");
  expect((await subjects.get()).docs.map(d => d.id)).toEqual(["materia1"]);
  await a.goto("/index.html");
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("CMU_PRIVATE_SUBJECT_CANARY");
  await a.wait("semester_load_performance");
  expect(a.events.filter(e => e.en === "save_grades" && e["ep.save_type"] === "first_save")).toHaveLength(1);
  const restoredStart = a.count("calculator_start");
  expect(restoredStart).toBe(3); // Two primary documents and the concurrent tab; restoration alone adds none.
  await navigation(page, a, "#signupBtn", "header", "user");
  console.log("Jornada 1: perfil, temas e qualidade");
  await expect(page.locator("#nomeUsuario")).toHaveValue("CMU_PRIVATE_NAME_CANARY");
  for (const theme of ["gold", "blue-tech", "green", "rose", "crimson", "midnight", "cyber", "default"]) {
    await a.one("theme_change", () => page.locator(`[onclick="setTheme('${theme}')"]`).click(), { theme_name: theme });
  }
  for (const mode of ["dark", "light"]) await a.one("theme_mode_change", () => page.locator(".theme-toggle").click(), { mode });
  await page.locator("#mediaMinima").fill("7");
  await a.one("minimum_grade_preference_changed", () => page.locator('#userForm button[type="submit"]').click());
  expect((await db.collection("usuarios").doc(user.uid).get()).data().mediaMinima).toBe(7);
  const minimumChanges = a.count("minimum_grade_preference_changed");
  await a.one("update_profile", () => page.locator('#userForm button[type="submit"]').click());
  expect(a.count("minimum_grade_preference_changed")).toBe(minimumChanges);
  await page.locator("#mediaMinima").fill("8");
  for (const [code, type, event] of [["permission-denied", null, "firestore_permission_denied"], ["unavailable", null, "network_failure"], [null, "TypeError", "javascript_action_failure"]]) {
    await a.fault("setDoc", code, type);
    await a.one(event, () => page.locator('#userForm button[type="submit"]').click(), { operation: "update_profile" });
  }
  await a.goto("/index.html");
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("CMU_PRIVATE_SUBJECT_CANARY");
  await a.one("calculate_af", () => page.locator("#calcularAFBtn").click(), { minimum_mode: "custom" });
  await a.fault("getDoc", "unavailable");
  await a.one("af_config_load_failure", () => page.locator("#calcularAFBtn").click());
  for (const [status, event, params] of [
    ["PERMISSION_DENIED", "firestore_permission_denied", {}],
    ["DEADLINE_EXCEEDED", "network_failure", { failure_type: "timeout" }],
  ]) {
    await page.route("**/saveSemesterGrades", route => route.fulfill({
      status: status === "PERMISSION_DENIED" ? 403 : 504,
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { error: { status, message: "Falha simulada" } },
    }), { times: 1 });
    await a.one(event, () => page.locator("#salvarNotasBtn").click(), { operation: "save_semester", ...params });
  }
  await a.fault("getDocsFromServer", "permission-denied");
  await a.one("firestore_permission_denied", () =>
    page.locator("#semestreSelect").dispatchEvent("change"), { operation: "load_semester" });
  expect(a.events.some(e => e.en === "semester_load_performance" && e["ep.result"] === "failure")).toBeTruthy();
  await a.fault("signOut", "auth/internal-error");
  await a.one("logout_failure", () => page.locator("#logoutBtn").click());
  await a.one("logout", () => page.locator("#logoutBtn").click());
  await a.goto("/login.html");
  console.log("Jornada 1: login, reCAPTCHA e recuperação 404");
  await fillLogin(page, a);
  for (const [code, failure] of [["auth/invalid-credential", null], ["auth/network-request-failed", "connection"], ["auth/timeout", "timeout"], ["unavailable", "unknown"]]) {
    await a.fault("signInWithEmailAndPassword", code);
    const beforeNetwork = a.count("network_failure");
    await a.one("login_failure", () => page.locator("#loginBtn").click());
    if (failure) await a.wait("network_failure", beforeNetwork + 1);
    else expect(a.count("network_failure")).toBe(beforeNetwork);
  }
  await context.route("**/southamerica-east1/verifyRecaptcha", route => route.fulfill({
    status: route.request().method() === "OPTIONS" ? 204 : 200,
    ...(route.request().method() === "OPTIONS" ? {} : { json: { result: { success: true } } }),
    headers: {
      "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, content-type, x-firebase-appcheck",
    },
  }));
  await context.setOffline(true);
  try {
    await a.fault("signInWithEmailAndPassword", "auth/network-request-failed");
    await a.one("network_failure", () => page.locator("#loginBtn").click(), { operation: "login", failure_type: "offline" }, false);
  } finally {
    await context.setOffline(false);
    await context.unroute("**/southamerica-east1/verifyRecaptcha");
  }
  // Exercise the real reCAPTCHA wrapper through each form's submission.
  for (const [code, failure_type] of [["permission-denied", "rejected"], ["deadline-exceeded", "timeout"], ["unavailable", "unavailable"], ["internal", "unknown"]]) {
    await context.route("**/southamerica-east1/verifyRecaptcha", route => route.fulfill({
      status: route.request().method() === "OPTIONS" ? 204 : 200,
      ...(route.request().method() === "OPTIONS" ? {} : { json: { error: { status: code.toUpperCase().replaceAll("-", "_"), message: "CMU_PRIVATE_ERROR_CANARY" } } }),
      headers: {
        "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "authorization, content-type, x-firebase-appcheck",
      },
    }));
    await a.one("recaptcha_failure", () => page.locator("#loginBtn").click(), { operation: "login", failure_type });
    await context.unroute("**/southamerica-east1/verifyRecaptcha");
  }
  await a.fault("signInWithEmailAndPassword", "auth/invalid-recaptcha-token");
  await a.one("recaptcha_failure", () => page.locator("#loginBtn").click(), { operation: "login", failure_type: "rejected" });
  await expect(page.locator("#message")).toContainText("Não foi possível concluir a verificação de segurança.");
  await loginSuccessfully(page, a);
  await a.goto("/rota-inexistente?email=CMU_PRIVATE_NAME_CANARY#segredo");
  const beforeNavigation = a.count("navigation_click");
  await a.one("not_found_recovery_click", () => page.locator(".voltar-inicio").click());
  expect(a.count("navigation_click")).toBe(beforeNavigation);
  await a.goto("/404.html");
  // Malicious and unknown analytics inputs must be rejected, extras stripped.
  const rejectedBefore = a.sdkEvents.length;
  await page.evaluate(async () => {
    const { trackEvent } = await import("/firebase/analytics.js");
    await trackEvent("unknown_event", { email: "CMU_PRIVATE_NAME_CANARY" });
    await trackEvent("navigation_click", { navigation_area: "footer", destination: "login" });
    await trackEvent("save_grades", { save_type: "first_save", duration_ms: 101 });
  });
  await page.waitForTimeout(500);
  expect(a.sdkEvents.length).toBe(rejectedBefore);
  await a.goto("/privacidade.html");
  console.log("Jornada 1: oposição e integridade do catálogo");
  await page.locator("[data-analytics-preferences]").click();
  await page.locator("[data-analytics-toggle]").click();
  await expect(page.locator("[data-analytics-status]")).toContainText("desativada");
  await page.locator("[data-analytics-close]").click();
  await page.waitForTimeout(500);
  const optedOut = a.events.length;
  await page.goto("/index.html");
  await fillGrades(page);
  await page.locator("#calcularAFBtn").click();
  await page.waitForTimeout(1500);
  expect(a.events.length).toBe(optedOut);
  expect((await context.cookies()).filter(cookie => cookie.name.startsWith("_ga"))).toEqual([]);
  await page.goto("/privacidade.html");
  await page.locator("[data-analytics-preferences]").click();
  const beforeReactivation = a.count("page_view");
  await page.locator("[data-analytics-toggle]").click();
  await a.wait("page_view", beforeReactivation + 1);
  const stage6 = ["account_feature_blocked", "academic_limit_reached", "semester_created", "global_average_mode_changed", "save_grades_failure"];
  expect(Object.keys(schema).filter(name => !stage6.includes(name) && !name.startsWith("legacy_semester_") && !a.sdkEvents.some(e => e.name === name)),
    "Catálogo anterior observado na jornada 1").toEqual([]);
  expect(a.events.some(e => Number(e._et) > 0), "Engajamento nativo transmitido").toBeTruthy();
});

test("usuário 2 — cadastra, calcula e salva uma vez", async ({ page, analytics: a }) => {
  page.on("dialog", dialog => dialog.accept(dialog.type() === "prompt" ? "2026/1" : undefined));
  await a.goto("/index.html", { referer: "https://www.google.com/search?q=cmu" });
  expect(a.events.some(e => e.cs === "google" && e.cm === "organic")).toBeTruthy();
  await navigation(page, a, "#signupBtn", "header", "signup");
  await registration(page, a);
  await registerSuccessfully(page, a);
  await firstSemesterId(page);
  await fillGrades(page, 1, false);
  for (let i = 2; i <= 12; i++) {
    await page.locator("#adicionarMateriaBtn").click();
    await page.locator(`[name="materia${i}_nome"]`).fill("CMU_PRIVATE_SUBJECT_CANARY");
  }
  await a.wait("subject_add", 11);
  await page.locator("#adicionarMateriaBtn").click();
  await expect(page.locator(".materia")).toHaveCount(12);
  await save(page, a, "first_save");
  expect(a.count("subject_add")).toBe(11);
  expect(a.sdkEvents.filter(event => event.name === "subject_add")).toHaveLength(11);
  expect(a.count("as_calculation_used")).toBe(0);
  expect(a.count("theme_change")).toBe(0);
  expect(a.count("update_profile")).toBe(0);
});

test("solicitação de alteração de e-mail não emite atualização de perfil", async ({ page, analytics: a }) => {
  await a.goto("/cadastro.html");
  await registration(page, a);
  await registerSuccessfully(page, a);
  await a.goto("/usuario.html");
  await expect(page.locator("#nomeUsuario")).toHaveValue("CMU_PRIVATE_NAME_CANARY");
  const newEmail = `novo-${a.credentials.email}`;
  a.emails.push(newEmail);
  await page.locator("#alterarEmailBtn").click();
  await page.locator("#novoEmail").fill(newEmail);
  await page.locator("#senhaAtual").fill(a.credentials.password);
  await page.locator("#confirmarReauthBtn").click();
  await expect(page.locator("#emailChangeNotice")).toContainText("Confirme seu novo e-mail");
  await expect(page.locator("#emailAtualUsuario")).toHaveText(a.credentials.email);
  expect(a.sdkEvents.filter(event => ["profile_update_attempt", "update_profile"].includes(event.name))).toEqual([]);
});

test("usuário 3 — cadastra e sai sem salvar", async ({ page, analytics: a }) => {
  await a.goto("/cadastro.html", { referer: "https://www.instagram.com/cmu" });
  expect(a.events.some(e => e.cs === "instagram" && e.cm === "social")).toBeTruthy();
  await registration(page, a);
  await registerSuccessfully(page, a);
  await a.one("logout", () => page.locator("#logoutBtn").click());
  expect(a.count("save_grades")).toBe(0);
  expect(a.count("calculator_start")).toBe(0);
});

test("usuário 4 — visitante sem cadastro usa calculadora e AF", async ({ page, analytics: a }) => {
  page.on("dialog", dialog => dialog.accept(dialog.type() === "prompt" ? "2026/1" : undefined));
  await a.goto("/index.html", { referer: "https://parceiro.example.test/artigo" });
  expect(a.events.some(e => e.cs === "external" && e.cm === "referral")).toBeTruthy();
  await fillGrades(page);
  for (let i = 1; i < 8; i++) await page.locator("#adicionarMateriaBtn").click();
  await a.wait("subject_add", 7);
  await page.locator("#adicionarMateriaBtn").click();
  await page.locator("#adicionarMateriaBtn").click();
  await expect(page.locator(".materia")).toHaveCount(8);
  await a.one("calculate_af", () => page.locator("#calcularAFBtn").click());
  await a.one("save_grades_unauthenticated", () => page.locator("#salvarNotasBtn").click());
  expect(a.count("subject_add")).toBe(7);
  expect(a.sdkEvents.filter(event => event.name === "subject_add")).toHaveLength(7);
  expect(a.count("sign_up")).toBe(0);
  expect(a.count("login")).toBe(0);
  expect(a.count("save_grades")).toBe(0);
  await expect(page.locator("#signupBtn")).toHaveText("Cadastrar");
});

test("usuário 5 — visitante sem cadastro navega, inicia e abandona cadastro", async ({ page, analytics: a }) => {
  await a.goto("/index.html?utm_source=CMU_PRIVATE_NAME_CANARY&utm_medium=email&utm_campaign=nao-aprovada");
  expect(a.events.some(e => e.cs || e.cm || e.cn)).toBeFalsy();
  await navigation(page, a, '.site-footer-links a[href="sobre.html"]', "footer", "about");
  await navigation(page, a, "#signupBtn", "header", "signup");
  await a.one("sign_up_start", () => page.locator("#nome").fill("CMU_PRIVATE_NAME_CANARY"));
  await navigation(page, a, '.site-footer-links a[href="privacidade.html"]', "footer", "privacy");
  expect(a.count("sign_up_attempt")).toBe(0);
  expect(a.count("sign_up")).toBe(0);
  expect(a.count("calculator_start")).toBe(0);
});

test("Etapa 6 — interesse, limites, semestres, modalidades e salvamentos confirmados", async ({ page, context, analytics: a }) => {
  const add = page.locator("#adicionarMateriaBtn");
  const select = page.locator("#semestreSelect");
  const saveButton = page.locator("#salvarNotasBtn");
  const menu = page.locator("#globalAverageMenuButton");
  const emissions = (name, fields = {}) => a.sdkEvents.filter(event =>
    event.name === name && Object.entries(fields).every(([key, value]) => event.payload[key] === value));
  const observed = (name, fields, count = 1) => expect.poll(() => emissions(name, fields).length).toBe(count);
  const handleDialog = (dialog, period) => dialog.type() === "prompt" ? dialog.accept(period) : dialog.dismiss();
  page.on("dialog", dialog => handleDialog(dialog, "2023/2"));

  await a.goto("/index.html");
  await expect(select).toBeVisible();
  expect(emissions("account_feature_blocked")).toHaveLength(0);
  for (let retry = 0; retry < 2; retry++) {
    await select.press("ArrowDown");
    await expect(page.locator("#semesterAccessMsg")).toContainText("conta gratuita");
    await menu.click();
    await expect(page.locator("#globalAverageAccessMsg")).toContainText("conta gratuita");
  }
  await observed("account_feature_blocked", { feature: "semester_selector" });
  await observed("account_feature_blocked", { feature: "global_average" });
  for (let i = 0; i < 9; i++) await add.click();
  await expect(page.locator(".materia")).toHaveCount(8);
  await observed("academic_limit_reached", { limit_type: "subjects_guest", result: "reached" });
  await observed("academic_limit_reached", { limit_type: "subjects_guest", result: "blocked" });
  await navigation(page, a, 'a[href="sobre.html#como-calculamos"]', "calculator_help", "about");

  await a.goto("/cadastro.html");
  await registration(page, a);
  await page.route("**/createSemester", route => route.fulfill({
    status: 503, headers: { "Access-Control-Allow-Origin": "*" },
    json: { error: { status: "UNAVAILABLE", message: "CMU_PRIVATE_ERROR_CANARY" } },
  }), { times: 1 });
  await registerSuccessfully(page, a);
  await expect(page.locator("#retrySemestersBtn")).toBeVisible();
  await saveButton.click();
  await observed("save_grades_failure", { save_failure_reason: "no_semester" });
  await page.locator("#retrySemestersBtn").click();
  const first = await firstSemesterId(page);
  await observed("semester_created", { creation_mode: "automatic", semester_count_band: "one" });
  await observed("semester_load_performance", { load_source: "after_create", result: "success" });
  await saveButton.click();
  await observed("save_grades_failure", { save_failure_reason: "validation" });
  expect(emissions("save_grades")).toHaveLength(0);

  const choose = async mode => {
    await menu.click();
    await page.locator(`#globalAverageMenu [data-mode="${mode}"]`).click();
  };
  await choose("complete");
  await choose("include-current");
  await choose("include-current");
  await choose("complete");
  await observed("global_average_mode_changed", { mode: "include_current" });
  await observed("global_average_mode_changed", { mode: "complete_only" });
  await fillGrades(page);
  await saveButton.click();
  await observed("save_grades", { save_type: "first_save", save_result: "changed", subject_count_band: "up_to_8" });
  await saveButton.click();
  await expect(page.locator("#gradesFeedback")).toHaveText("Suas notas já estão atualizadas.");
  expect(emissions("save_grades")).toHaveLength(1);
  await a.goto("/index.html");
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("CMU_PRIVATE_SUBJECT_CANARY");
  await saveButton.click();
  await observed("save_grades", { save_type: "update_existing", save_result: "unchanged", subject_count_band: "up_to_8" });

  for (let i = 2; i <= 12; i++) {
    await add.click();
    await page.locator(`[name="materia${i}_nome"]`).fill("CMU_PRIVATE_SUBJECT_CANARY");
    if (i === 11) {
      await saveButton.click();
      await observed("save_grades", { save_result: "changed", subject_count_band: "9_to_11" });
    }
  }
  for (let retry = 0; retry < 2; retry++) await add.click();
  await expect(page.locator(".materia")).toHaveCount(12);
  await observed("academic_limit_reached", { limit_type: "subjects_signed_in", result: "reached" });
  await observed("academic_limit_reached", { limit_type: "subjects_signed_in", result: "blocked" });

  // Lose the response to a real emulator commit, then confirm the same logical save.
  await page.route("**/saveSemesterGrades", async route => {
    const response = await route.fetch();
    expect(response.ok()).toBeTruthy();
    await route.fulfill({
      status: 503, headers: { "Access-Control-Allow-Origin": "*" },
      json: { error: { status: "UNAVAILABLE", message: "CMU_PRIVATE_ERROR_CANARY" } },
    });
  }, { times: 1 });
  await saveButton.click();
  await observed("save_grades_failure", { save_failure_reason: "technical" });
  expect(emissions("save_grades", { subject_count_band: "12" })).toHaveLength(0);
  await saveButton.click();
  await observed("save_grades", { save_result: "changed", subject_count_band: "12" });

  const account = await auth.getUserByEmail(a.credentials.email);
  const semesters = db.collection("usuarios").doc(account.uid).collection("semestres");
  const batch = db.batch();
  for (let i = 0; i < 18; i++) batch.set(semesters.doc(`legacy-${i}`), {
    nome: `Legado ${i}`, legacyIdentificationDeferred: true,
  });
  await batch.commit();
  await a.goto("/index.html");
  await expect(select).toHaveValue(first);
  await observed("semester_load_performance", { load_source: "initial", result: "success" }, 2);
  const peer = await context.newPage();
  peer.on("dialog", dialog => handleDialog(dialog, "2024/1"));
  await peer.goto("/index.html");
  const peerSelect = peer.locator("#semestreSelect");
  await expect(peerSelect).toHaveValue(first);
  await expect(peerSelect.locator("option[value=add]")).toBeEnabled();
  await select.selectOption("add");
  await observed("semester_created", { creation_mode: "manual", semester_count_band: "multiple" });
  await observed("academic_limit_reached", { limit_type: "semesters_signed_in", result: "reached" });
  await observed("semester_load_performance", { load_source: "after_create", result: "success" }, 2);
  await peerSelect.selectOption("add");
  await observed("academic_limit_reached", { limit_type: "semesters_signed_in", result: "blocked" });
  expect(emissions("semester_created")).toHaveLength(2);
  expect((await semesters.get()).size).toBe(20);
  await select.selectOption(first);
  await observed("semester_load_performance", { load_source: "manual_switch", result: "success" });
  expect(emissions("account_feature_blocked")).toHaveLength(2);
  await peer.close();
  await page.locator("#logoutBtn").click();
  await expect(page.locator("#logoutBtn")).toBeHidden();
  await menu.click();
  await observed("account_feature_blocked", { feature: "global_average" }, 2);
  expect(emissions("global_average_mode_changed")).toHaveLength(2);
});
