const { expect, test } = require("./fixtures");
const {
  AUTH_EMULATOR_URL,
  FIRESTORE_EMULATOR_URL,
  FUNCTIONS_EMULATOR_URL,
  PROJECT_ID,
  assertLocalUrl,
  auth,
  createUser,
  db,
  poll,
  signInWithPassword,
  uniqueCredentials,
} = require("./helpers/firebase-emulators");

async function login(page, email, password) {
  await page.goto("/login.html");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.locator("#loginBtn").click();
  await expect(page.locator("#message")).toHaveText("Login realizado com sucesso!");
  await expect(page).toHaveURL(/\/index\.html$/);
}

async function loginWithLegacySemester(page, { email, password }) {
  await login(page, email, password);
  await expect(page.locator("#semestreSelect")).toHaveValue("semestre-unico");
  await expect(page.locator("#salvarNotasBtn")).toBeEnabled();
}

async function addSemester(page, name) {
  const select = page.locator("#semestreSelect");
  page.once("dialog", dialog => dialog.accept(name));
  await select.selectOption("add");
  await expect(select.locator("option:checked")).toHaveText(name);
  await expect(page.locator("#salvarNotasBtn")).toBeEnabled();
  return select.inputValue();
}

async function chooseGlobalMode(page, value) {
  await page.locator("#globalAverageMenuButton").click();
  await page.locator(`#globalAverageMenu [data-mode="${value}"]`).click();
  await expect(page.locator("#globalAverageMenu")).toBeHidden();
}

async function seedLegacySemester(uid) {
  const userRef = db.collection("usuarios").doc(uid);
  await userRef.update({ semestreUnicoId: "semestre-unico" });
  await userRef.collection("semestres").doc("semestre-unico").set({
    nome: "Semestre atual", legacyIdentificationDeferred: true,
  });
}

test("Etapa 6.1 identifica o semestre original após adiamento e preserva notas, zero e IDs", async ({ page, cleanupUids }) => {
  test.setTimeout(90_000);
  const credentials = uniqueCredentials("migration");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  const profile = db.collection("usuarios").doc(user.uid);
  await profile.update({ semestreUnicoId: "semestre-unico" });
  const semesters = profile.collection("semestres");
  const legacy = semesters.doc("semestre-unico");
  const average = profile.collection("medias").doc(legacy.id);
  const subject = legacy.collection("materias").doc("disciplina-original");
  await legacy.set({ nome: "Semestre atual", createdAt: new Date() });
  await subject.set({ nome: "Cálculo", ac1: 0 });
  await average.set({ mediaGeral: 7 });
  await page.setViewportSize({ width: 320, height: 640 });
  await loginWithLegacySemester(page, credentials);
  const dialog = page.locator("#legacySemesterDialog");
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  const period = page.locator("#legacyPeriod");
  const current = await period.inputValue();
  expect(current).toMatch(/^\d{4}\/[12]$/);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Decidir depois" }).click();
  await expect(dialog.getByRole("heading")).toHaveText("Atenção!");
  await dialog.getByRole("button", { name: "Nomear o semestre" }).click();
  await expect(period).toHaveValue(current);
  await dialog.getByRole("button", { name: "Decidir depois" }).click();
  await dialog.getByRole("button", { name: "Estou ciente disso" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#legacySemesterNotice")).toBeVisible();
  await expect(page.locator("#mediaGlobal")).toHaveText("-");
  await chooseGlobalMode(page, "include-current");
  await expect(page.locator("#mediaGlobal")).toHaveText("-");
  await page.locator("#logoutBtn").click();
  await loginWithLegacySemester(page, credentials);
  await expect(dialog).toBeHidden();
  await saveAndExpect(page, "Notas salvas com sucesso!");
  const savedSubject = (await subject.get()).data();
  await page.locator("#nameLegacySemester").click();
  await page.route("**/migrateLegacySemester", route => route.fulfill({
    status: 503, headers: { "Access-Control-Allow-Origin": "*" },
    json: { error: { status: "UNAVAILABLE", message: "Falha simulada" } }
  }), { times: 1 });
  await page.locator("#confirmLegacyPeriod").click();
  await expect(page.locator("#legacySemesterError")).toBeVisible();
  await expect(period).toHaveValue(current);
  await page.locator("#confirmLegacyPeriod").click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#semestreSelect option:checked")).toHaveText(current);
  await expect(page.locator("#mediaGlobal")).toHaveText("-");
  await chooseGlobalMode(page, "include-current");
  await expect(page.locator("#mediaGlobal")).toHaveText("0.00");
  expect((await semesters.get()).docs.map(doc => doc.id)).toEqual([legacy.id]);
  expect((await subject.get()).data()).toEqual(savedSubject);
  expect((await average.get()).data()).toMatchObject({ mediaGeral: 0, completo: false });
  expect((await profile.get()).data().semestreUnicoId).toBe(legacy.id);
  await page.reload();
  await expect(page.locator("#semestreSelect option:checked")).toHaveText(current);
  await expect(dialog).toBeHidden();

  const second = uniqueCredentials("migration-other");
  const other = await createUser(second);
  cleanupUids.push(other.uid);
  await db.collection("usuarios").doc(other.uid).collection("semestres").doc(legacy.id)
    .set({ nome: "Semestre atual" });
  await page.locator("#logoutBtn").click();
  await loginWithLegacySemester(page, second);
  await expect(dialog).toBeVisible();
});

test("Etapa 6.1 valida períodos, preserva revisões e serializa confirmações concorrentes", async ({ cleanupUids }) => {
  const credentials = uniqueCredentials("migration-api");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  const profile = db.collection("usuarios").doc(user.uid);
  const semesters = profile.collection("semestres");
  const legacy = semesters.doc("id-arbitrario");
  const materias = legacy.collection("materias");
  await legacy.set({ nome: "Histórico anterior", gradesRevision: 4 });
  await materias.doc("nota-zero").set({ nome: "Cálculo", ac1: 0, ac2: 0, af: 0, ag: 0 });
  await profile.collection("medias").doc(legacy.id).set({ mediaGeral: 7 });
  const year = Number(new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: "America/Sao_Paulo" }).format(new Date()));
  const chosen = `${year - 1}/2`;
  const taken = `${year - 1}/1`;
  await semesters.doc("semestre-unico").set({ nome: taken });
  const { idToken } = await signInWithPassword(credentials.email, credentials.password);
  const call = async (period, semesterId = legacy.id) => {
    const response = await fetch(`${FUNCTIONS_EMULATOR_URL}/migrateLegacySemester`, {
      method: "POST",
      headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ data: { action: "identify", semesterId, period } }),
    });
    return response.json();
  };
  expect((await call(taken)).error.status).toBe("ALREADY_EXISTS");
  expect((await call(`${year + 1}/1`)).error.status).toBe("INVALID_ARGUMENT");
  expect((await call(`${year - 11}/1`)).error.status).toBe("INVALID_ARGUMENT");
  expect((await call(taken, "semestre-unico")).error.status).toBe("FAILED_PRECONDITION");
  const results = await Promise.all([call(chosen), call(chosen)]);
  expect(results.map(body => body.result.changed).sort()).toEqual([false, true]);
  expect((await call(chosen)).result).toMatchObject({ changed: false, average: { mediaGeral: 0, completo: true } });
  expect((await call(`${year - 2}/1`)).error.status).toBe("FAILED_PRECONDITION");
  expect((await legacy.get()).data()).toMatchObject({ nome: chosen, gradesRevision: 4 });
  expect((await profile.collection("medias").doc(legacy.id).get()).data()).toMatchObject({
    mediaGeral: 0, mediaGeralLegada: 7, completo: true,
  });
  expect((await materias.get()).docs.map(doc => doc.id)).toEqual(["nota-zero"]);
});

async function fillMateria(page, index, values = {}) {
  const defaults = { nome: `Matéria ${index}`, ac1: "8", ac2: "7", af: "6", ag: "9", as: "" };
  const data = { ...defaults, ...values };

  await page.locator(`[name="materia${index}_nome"]`).fill(data.nome);
  await page.locator(`[name="materia${index}_nota1"]`).fill(data.ac1);
  await page.locator(`[name="materia${index}_nota2"]`).fill(data.ac2);
  await page.locator(`[name="materia${index}_nota3"]`).fill(data.af);
  await page.locator(`[name="materia${index}_nota4"]`).fill(data.ag);
  if (data.as) await page.locator(`[name="materia${index}_nota5"]`).fill(data.as);
}

async function clickAndAcceptAlert(page, selector, expectedMessage) {
  const handledDialog = new Promise(resolve => {
    page.once("dialog", async dialog => {
      const message = dialog.message();
      await dialog.accept();
      resolve(message);
    });
  });

  await page.locator(selector).click();
  const message = await handledDialog;
  expect(message).toBe(expectedMessage);
}

async function saveAndExpect(page, expectedMessage) {
  await page.locator("#salvarNotasBtn").click();
  const fieldError = expectedMessage.startsWith("Informe o nome") || expectedMessage.startsWith("A nota ");
  if (fieldError) {
    await expect(page.locator("#gradesFeedback")).toContainText("Notas não salvas");
    await expect(page.locator("#gradeFieldError")).toHaveText(expectedMessage);
  } else {
    await expect(page.locator("#gradesFeedback")).toContainText(expectedMessage);
  }
}

async function expectInvalidSave(page, user, expectedMessage) {
  await saveAndExpect(page, expectedMessage);

  const subjects = db.collection("usuarios").doc(user.uid)
    .collection("semestres").doc("semestre-unico").collection("materias");
  expect((await subjects.get()).empty).toBe(true);
}

test("Etapa 6.2 acompanha alterações e valida campos por teclado a 320 px nos dois temas", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("grades-feedback");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  await seedLegacySemester(user.uid);
  await page.setViewportSize({ width: 320, height: 700 });
  await loginWithLegacySemester(page, credentials);
  const dialogs = [];
  page.on("dialog", async dialog => { dialogs.push(dialog.type()); await dialog.dismiss(); });
  const status = page.locator("#gradesStatus");
  const save = page.locator("#salvarNotasBtn");
  const name = page.getByRole("textbox", { name: "Nome da matéria 1" });
  const grade = page.getByRole("spinbutton", { name: "Nota AC1 da matéria 1" });
  const saved = "Todas as alterações salvas";
  const dirty = "Alterações não salvas";
  await expect(status).toHaveText(saved);
  await grade.fill("0");
  await expect(status).toHaveText(dirty);
  await grade.fill("");
  await expect(status).toHaveText(saved);
  await name.fill("Cálculo");
  await expect(status).toHaveText(dirty);
  await name.fill("");
  await expect(status).toHaveText(saved);
  await page.locator("#adicionarMateriaBtn").click();
  await expect(status).toHaveText(dirty);
  await page.locator("#removerMateriaBtn").click();
  await expect(status).toHaveText(saved);

  await grade.fill("0");
  await save.press("Enter");
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toHaveAccessibleDescription("Informe o nome da Matéria 1.");
  await expect(page.locator("#gradesFeedback")).toContainText("Notas não salvas");
  await expect(grade).toHaveValue("0");
  const readColor = () => page.locator("#gradesFeedback").evaluate(el => getComputedStyle(el).color);
  const firstColor = await readColor();
  const fitsViewport = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  expect(await fitsViewport()).toBe(true);
  await page.locator(".theme-toggle").click();
  expect(await readColor()).not.toBe(firstColor);
  expect(await fitsViewport()).toBe(true);

  await name.fill("Cálculo");
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#gradeFieldError")).toHaveCount(0);
  const requests = [];
  await page.route("**/saveSemesterGrades", route => {
    if (route.request().method() === "POST") requests.push(route.request());
    return route.continue();
  });
  await saveAndExpect(page, "Notas salvas com sucesso!");
  await expect(status).toHaveText(saved);
  await saveAndExpect(page, "Suas notas já estão atualizadas.");
  expect(requests).toHaveLength(1);
  const stored = await db.collection("usuarios").doc(user.uid)
    .collection("semestres").doc("semestre-unico").collection("materias").doc("materia1").get();
  expect(stored.data()).toMatchObject({ ac1: 0, ac2: null, af: null, ag: null, as: null });
  expect(dialogs).toEqual([]);
});

test("Etapa 6.2 confirma o conteúdo enviado e ignora a resposta tardia após trocar de semestre", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("grades-inflight");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  await seedLegacySemester(user.uid);
  await loginWithLegacySemester(page, credentials);
  const second = await addSemester(page, "2024/2");
  const select = page.locator("#semestreSelect");
  const status = page.locator("#gradesStatus");
  const save = page.locator("#salvarNotasBtn");
  const grade = page.getByRole("spinbutton", { name: "Nota AC1 da matéria 1" });
  await select.selectOption("semestre-unico");
  await expect(status).toHaveText("Todas as alterações salvas");
  await fillMateria(page, 1, { nome: "Cálculo", ac1: "3" });

  const requests = [];
  await page.route("**/saveSemesterGrades", async route => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch();
    requests.push({ route, response });
  });
  await save.click();
  await expect(status).toHaveText("Salvando...");
  await expect(save).toBeDisabled();
  await grade.fill("4");
  await expect.poll(() => requests.length).toBe(1);
  await requests[0].route.fulfill({ response: requests[0].response });
  await expect(status).toHaveText("Alterações não salvas");
  await expect(grade).toHaveValue("4");
  await expect(page.locator("#gradesFeedback")).toHaveText("Notas salvas com sucesso!");

  await save.click();
  await expect.poll(() => requests.length).toBe(2);
  await select.selectOption(second);
  await expect(status).toHaveText("Todas as alterações salvas");
  await fillMateria(page, 1, { nome: "Física", ac1: "9" });
  await requests[1].route.fulfill({ response: requests[1].response });
  await expect(save).toBeEnabled();
  await expect(status).toHaveText("Alterações não salvas");
  await expect(page.locator("#gradesFeedback")).toBeEmpty();
  await expect(grade).toHaveValue("9");
});

test("Etapa 6.2 repete a mesma solicitação após perder a resposta e resolve conflitos no diálogo", async ({ page, context, cleanupUids }) => {
  const credentials = uniqueCredentials("grades-retry");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  await seedLegacySemester(user.uid);
  await loginWithLegacySemester(page, credentials);
  const peer = await context.newPage();
  await peer.goto("/index.html");
  await expect(peer.locator("#gradesStatus")).toHaveText("Todas as alterações salvas");
  await fillMateria(peer, 1, { nome: "Rascunho da outra aba" });
  const requests = [];
  await page.route("**/saveSemesterGrades", async route => {
    if (route.request().method() !== "POST") return route.continue();
    requests.push(route.request().postDataJSON().data);
    if (requests.length !== 1) return route.continue();
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    await route.abort();
  });
  await fillMateria(page, 1, { nome: "Versão salva", ac1: "0" });
  await saveAndExpect(page, "Não foi possível salvar suas notas. Tente novamente.");
  await expect(page.locator("#gradesStatus")).toHaveText("Alterações não salvas");
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Versão salva");
  await saveAndExpect(page, "Notas salvas com sucesso!");
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);

  const dialog = peer.locator("#gradesConflict");
  await peer.locator("#salvarNotasBtn").click();
  await expect(dialog).toBeVisible();
  const keep = dialog.getByRole("button", { name: "Manter rascunho" });
  await expect(keep).toBeFocused();
  await keep.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(peer.locator("#salvarNotasBtn")).toBeFocused();
  await expect(peer.locator('[name="materia1_nome"]')).toHaveValue("Rascunho da outra aba");
  await expect(peer.locator("#gradesStatus")).toHaveText("Alterações não salvas");
  await peer.locator("#salvarNotasBtn").click();
  await dialog.getByRole("button", { name: "Descartar rascunho e recarregar" }).press("Enter");
  await expect(dialog).toBeHidden();
  await expect(peer.locator('[name="materia1_nome"]')).toHaveValue("Versão salva");
  await expect(peer.locator("#gradesStatus")).toHaveText("Todas as alterações salvas");
  await peer.close();
});

test("confere a revisão ao voltar ao conteúdo anterior depois de uma resposta perdida", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("grades-return-after-loss");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  await seedLegacySemester(user.uid);
  await loginWithLegacySemester(page, credentials);
  await fillMateria(page, 1, { nome: "Versão inicial", ac1: "7" });
  await saveAndExpect(page, "Notas salvas com sucesso!");

  let received = 0;
  await page.route("**/saveSemesterGrades", async route => {
    if (route.request().method() !== "POST" || ++received !== 1) return route.continue();
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    await route.abort();
  });
  await fillMateria(page, 1, { nome: "Versão mais recente" });
  await saveAndExpect(page, "Não foi possível salvar suas notas. Tente novamente.");
  await fillMateria(page, 1, { nome: "Versão inicial" });
  await page.locator("#salvarNotasBtn").click();
  const dialog = page.locator("#gradesConflict");
  await expect(dialog).toBeVisible();
  expect(received).toBe(2);
  await dialog.getByRole("button", { name: "Descartar rascunho e recarregar" }).click();
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Versão mais recente");
});

test("cadastra um usuário e persiste o perfil nos emuladores", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("cadastro");

  await page.goto("/cadastro.html");
  await page.locator("#nome").fill("Cadastro");
  await page.locator("#sobrenome").fill("E2E");
  await page.locator("#nascimento").fill("2000-01-01");
  await page.locator("#area").selectOption("engenharias");
  await page.locator("#curso").selectOption("eng_computacao");
  await page.locator("#email").fill(credentials.email);
  await page.locator("#senha").fill(credentials.password);
  await page.locator("#registerBtn").click();

  await expect(page.locator("#cadastroMessage")).toHaveText("Cadastro realizado com sucesso!");
  const user = await poll(() => auth.getUserByEmail(credentials.email));
  cleanupUids.push(user.uid);

  const profile = await db.collection("usuarios").doc(user.uid).get();
  expect(profile.exists).toBe(true);
  expect(profile.data()).toMatchObject({
    nome: "Cadastro",
    sobrenome: "E2E",
    curso: "eng_computacao",
  });
});

test("faz login com usuário criado no Auth Emulator", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("login");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);

  await login(page, credentials.email, credentials.password);

  await expect(page.locator("#loginBtn")).toBeHidden();
  await expect(page.locator("#logoutBtn")).toBeVisible();
  await expect(page.locator("#signupBtn")).toHaveText("Usuário");
  await expect(page.locator("#signupBtn")).toHaveAttribute("href", "usuario.html");
});

test("carrega e preserva o semestre legado", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("semestre-unico");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);

  await seedLegacySemester(user.uid);
  await loginWithLegacySemester(page, credentials);
  await fillMateria(page, 1, { nome: "Cálculo I" });
  await saveAndExpect(
    page,
    "Notas salvas com sucesso!"
  );

  const userRef = db.collection("usuarios").doc(user.uid);
  await expect.poll(async () => (await userRef.get()).data()?.semestreUnicoId)
    .toBe("semestre-unico");

  await page.reload();
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Cálculo I");

  const semesters = await userRef.collection("semestres").get();
  expect(semesters.size).toBe(1);
  expect(semesters.docs[0].id).toBe("semestre-unico");
});

test("salva matérias e notas no Firestore Emulator", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("salvar-materias");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);

  await seedLegacySemester(user.uid);
  await loginWithLegacySemester(page, credentials);
  await fillMateria(page, 1, { nome: "Algoritmos", as: "9" });
  await page.locator("#adicionarMateriaBtn").click();
  await fillMateria(page, 2, { nome: "Física" });
  await saveAndExpect(
    page,
    "Notas salvas com sucesso!"
  );

  const materias = await db.collection("usuarios").doc(user.uid)
    .collection("semestres").doc("semestre-unico").collection("materias").get();
  expect(materias.size).toBe(2);
  expect(materias.docs.map(doc => doc.id).sort()).toEqual(["materia1", "materia2"]);
  expect(materias.docs.find(doc => doc.id === "materia1").data()).toMatchObject({
    nome: "Algoritmos",
    ac1: 8,
    ac2: 7,
    af: 6,
    ag: 9,
    as: 9,
  });
});

test("não salva nota abaixo de zero", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("nota-negativa");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);

  await seedLegacySemester(user.uid);
  await loginWithLegacySemester(page, credentials);
  await fillMateria(page, 1, { ac1: "-1" });
  await expectInvalidSave(
    page,
    user,
    "A nota AC1 da Matéria 1 deve ser um número entre 0 e 10."
  );
});

test("não salva nota acima de dez", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("nota-acima-dez");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);

  await seedLegacySemester(user.uid);
  await loginWithLegacySemester(page, credentials);
  await fillMateria(page, 1, { ac1: "10.01" });
  await expectInvalidSave(
    page,
    user,
    "A nota AC1 da Matéria 1 deve ser um número entre 0 e 10."
  );
});

test("não salva matéria sem nome", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("materia-sem-nome");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);

  await seedLegacySemester(user.uid);
  await loginWithLegacySemester(page, credentials);
  await fillMateria(page, 1, { nome: "" });
  await expectInvalidSave(page, user, "Informe o nome da Matéria 1.");
});

test("salva e recarrega literalmente nome semelhante a HTML", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("nome-html");
  const user = await createUser(credentials);
  const nome = `\"><script>window.x=1</script>&'`;
  cleanupUids.push(user.uid);

  await seedLegacySemester(user.uid);
  await loginWithLegacySemester(page, credentials);
  await fillMateria(page, 1, { nome });
  await saveAndExpect(
    page,
    "Notas salvas com sucesso!"
  );

  const materiaRef = db.collection("usuarios").doc(user.uid)
    .collection("semestres").doc("semestre-unico")
    .collection("materias").doc("materia1");
  expect((await materiaRef.get()).data()?.nome).toBe(nome);

  await page.reload();
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue(nome);
  await expect(page.locator("#materiasContainer script")).toHaveCount(0);
  await expect(page.locator("#materiasContainer img")).toHaveCount(0);
  expect(await page.evaluate(() => window.x)).toBeUndefined();
});

test("persiste a remoção de matéria após salvar e recarregar", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("remover-materia");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);

  await seedLegacySemester(user.uid);
  await loginWithLegacySemester(page, credentials);
  await fillMateria(page, 1, { nome: "Mantida" });
  await page.locator("#adicionarMateriaBtn").click();
  await fillMateria(page, 2, { nome: "Removida" });
  await saveAndExpect(page, "Notas salvas com sucesso!");

  await page.locator("#removerMateriaBtn").click();
  await saveAndExpect(page, "Notas salvas com sucesso!");

  const materiasRef = db.collection("usuarios").doc(user.uid)
    .collection("semestres").doc("semestre-unico").collection("materias");
  expect((await materiasRef.get()).size).toBe(1);
  expect((await materiasRef.doc("materia2").get()).exists).toBe(false);

  await page.reload();
  await expect(page.locator("#materiasContainer .materia")).toHaveCount(1);
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Mantida");
});

test("confirma novo e-mail antes da sincronização e recupera o acesso pelo novo login", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("email-antigo");
  const nextCredentials = uniqueCredentials("email-novo");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  await db.collection("usuarios_priv").doc(user.uid).set({ email: credentials.email });

  await login(page, credentials.email, credentials.password);
  await page.goto("/usuario.html");
  await page.setViewportSize({ width: 320, height: 700 });
  await expect(page.locator("#emailAtualUsuario")).toHaveText(credentials.email);

  let verificationRequests = 0;
  await page.route("**/accounts:sendOobCode?*", route => {
    verificationRequests++;
    if (verificationRequests === 2) {
      return route.fulfill({ status: 400, json: { error: { code: 400, message: "EMAIL_EXISTS" } } });
    }
    return verificationRequests === 1 ? route.abort() : route.continue();
  });

  await page.locator("#alterarEmailBtn").click();
  expect(await page.locator("#reauthModal").evaluate(modal => modal.scrollWidth <= modal.clientWidth)).toBe(true);
  await page.locator("#novoEmail").fill("invalido");
  await page.locator("#confirmarReauthBtn").click();
  await expect(page.locator("#reauthMessage")).toContainText("e-mail válido");
  await page.locator("#novoEmail").fill(nextCredentials.email);
  await page.locator("#senhaAtual").fill("senha incorreta");
  await page.locator("#confirmarReauthBtn").click();
  await expect(page.locator("#reauthMessage")).toContainText("Não foi possível confirmar sua identidade");
  expect(verificationRequests).toBe(0);
  await page.locator("#senhaAtual").fill(credentials.password);
  await page.locator("#confirmarReauthBtn").click();
  await expect(page.locator("#reauthMessage")).toContainText("Não foi possível solicitar a confirmação");
  await page.locator("#confirmarReauthBtn").click();
  await expect(page.locator("#emailChangeNotice")).toContainText("Confirme seu novo e-mail");
  const neutralNotice = await page.locator("#emailChangeNotice").textContent();
  await page.locator("#alterarEmailBtn").click();
  await page.locator("#novoEmail").fill(nextCredentials.email);
  await page.locator("#senhaAtual").fill(credentials.password);
  await page.locator("#confirmarReauthBtn").click();
  await expect(page.locator("#reauthModal")).toBeHidden();
  await expect(page.locator("#emailChangeNotice")).toHaveText(neutralNotice);
  await expect(page.locator("#emailAtualUsuario")).toHaveText(credentials.email);
  const privateRef = db.collection("usuarios_priv").doc(user.uid);
  expect((await auth.getUser(user.uid)).email).toBe(credentials.email);
  expect((await privateRef.get()).data().email).toBe(credentials.email);

  const codesUrl = `${AUTH_EMULATOR_URL}/emulator/v1/projects/${PROJECT_ID}/oobCodes`;
  assertLocalUrl(codesUrl);
  const code = await poll(async () => {
    const response = await fetch(codesUrl);
    const { oobCodes } = await response.json();
    return oobCodes.find(entry => entry.requestType === "VERIFY_AND_CHANGE_EMAIL" &&
      (entry.newEmail === nextCredentials.email || entry.email === nextCredentials.email || entry.email === credentials.email));
  });
  const rejectedCode = await page.evaluate(async oobCode => {
    const { auth } = await import("/firebase/auth.js");
    const { applyActionCode } = await import("https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js");
    await applyActionCode(auth, oobCode);
    try {
      await applyActionCode(auth, oobCode);
    } catch (error) {
      return error.code;
    }
  }, code.oobCode);
  expect(rejectedCode).toMatch(/^auth\/(invalid|expired)-action-code$/);
  expect((await auth.getUser(user.uid)).email).toBe(nextCredentials.email);
  expect((await privateRef.get()).data().email).toBe(credentials.email);

  await page.route("**/securetoken.googleapis.com/v1/token?*", route => route.fulfill({
    status: 400, json: { error: { code: 400, message: "TOKEN_EXPIRED" } },
  }), { times: 1 });
  const sessionError = await page.evaluate(async () => {
    const { auth } = await import("/firebase/auth.js");
    try {
      await auth.currentUser.getIdToken(true);
    } catch (error) {
      return error.code;
    }
  });
  expect(sessionError).toBe("auth/user-token-expired");
  await expect(page).toHaveURL(/login\.html$/);
  await login(page, nextCredentials.email, credentials.password);
  await poll(async () => (await privateRef.get()).data()?.email === nextCredentials.email);
  await page.goto("/usuario.html");
  await expect(page.locator("#emailAtualUsuario")).toHaveText(nextCredentials.email);
  await expect(page.locator("#nomeUsuario")).toHaveValue("Usuário");
  await page.locator("#nomeUsuario").fill("Perfil preservado");
  await page.locator('#userForm button[type="submit"]').click();
  await expect(page.locator("#profileMessage")).toHaveText("Informações atualizadas com sucesso!");
  await clickAndAcceptAlert(page, "#excluirContaBtn", "Excluir sua conta e todos os seus dados acadêmicos? Essa ação é permanente.");
  await page.locator("#senhaAtual").fill(credentials.password);
  await page.locator("#confirmarReauthBtn").click();
  await expect(page).toHaveURL(/login\.html$/);
  await expect(auth.getUser(user.uid)).rejects.toMatchObject({ code: "auth/user-not-found" });
});

test("recupera a senha pelo SDK emulado e altera a senha no perfil com reautenticação", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("senha");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);

  await page.goto("/login.html");
  await page.evaluate(async email => {
    const { auth } = await import("/firebase/auth.js");
    const { sendPasswordResetEmail } = await import("https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js");
    await sendPasswordResetEmail(auth, email);
  }, credentials.email);
  const codesUrl = `${AUTH_EMULATOR_URL}/emulator/v1/projects/${PROJECT_ID}/oobCodes`;
  assertLocalUrl(codesUrl);
  const code = await poll(async () => {
    const response = await fetch(codesUrl);
    const { oobCodes } = await response.json();
    return oobCodes.find(entry => entry.requestType === "PASSWORD_RESET" && entry.email === credentials.email);
  });
  const recoveredPassword = "CmuE2e!SenhaRecuperada";
  await page.evaluate(async ({ oobCode, password }) => {
    const { auth } = await import("/firebase/auth.js");
    const { confirmPasswordReset } = await import("https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js");
    await confirmPasswordReset(auth, oobCode, password);
  }, { oobCode: code.oobCode, password: recoveredPassword });
  await login(page, credentials.email, recoveredPassword);
  await page.goto("/usuario.html");
  await expect(page.locator("#nomeUsuario")).toHaveValue("Usuário");
  await page.locator("#alterarSenhaBtn").click();
  await page.locator("#senhaAtual").fill(recoveredPassword);
  const newPassword = "CmuE2e!SenhaAlterada";
  const messages = [];
  page.on("dialog", async dialog => {
    messages.push(dialog.message());
    await dialog.accept(dialog.type() === "prompt" ? newPassword : undefined);
  });
  await page.locator("#confirmarReauthBtn").click();
  await expect.poll(() => messages.includes("Senha atualizada com sucesso!")).toBe(true);
  await expect(signInWithPassword(credentials.email, recoveredPassword)).rejects.toThrow(/Falha no Auth Emulator/);
  await expect(signInWithPassword(credentials.email, newPassword)).resolves.toHaveProperty("localId", user.uid);
});

test("bloqueia a exclusão direta do perfil pelo usuário", async ({ cleanupUids }) => {
  const credentials = uniqueCredentials("delete-direto");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);

  const session = await signInWithPassword(credentials.email, credentials.password);
  const deleteUrl = `${FIRESTORE_EMULATOR_URL}/v1/projects/${PROJECT_ID}/` +
    `databases/(default)/documents/usuarios/${user.uid}`;
  assertLocalUrl(deleteUrl);

  const response = await fetch(deleteUrl, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${session.idToken}` },
  });

  expect(response.status).toBe(403);
  expect((await db.collection("usuarios").doc(user.uid).get()).exists).toBe(true);
});

test("exclui a conta e os dados esperados pela Function", async ({ cleanupUids }) => {
  const credentials = uniqueCredentials("exclusao");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  const userRef = db.collection("usuarios").doc(user.uid);

  await userRef.collection("semestres").doc("semestre-unico").set({ nome: "Atual" });
  await userRef.collection("semestres").doc("semestre-unico")
    .collection("materias").doc("materia1").set({ nome: "Teste" });
  await userRef.collection("medias").doc("semestre-unico").set({ mediaGeral: 7 });
  await db.collection("usuarios_priv").doc(user.uid).set({ email: credentials.email });

  const session = await signInWithPassword(credentials.email, credentials.password);
  const deleteUrl = `${FUNCTIONS_EMULATOR_URL}/deleteAccount`;
  assertLocalUrl(deleteUrl);
  const response = await fetch(deleteUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${session.idToken}` },
  });
  expect(response.ok).toBe(true);

  await poll(async () => {
    try {
      await auth.getUser(user.uid);
      return false;
    } catch (error) {
      return error.code === "auth/user-not-found";
    }
  });

  await poll(async () => {
    const snapshots = await Promise.all([
      userRef.get(),
      userRef.collection("semestres").doc("semestre-unico").get(),
      userRef.collection("semestres").doc("semestre-unico")
        .collection("materias").doc("materia1").get(),
      userRef.collection("medias").doc("semestre-unico").get(),
      db.collection("usuarios_priv").doc(user.uid).get(),
    ]);
    return snapshots.every(snapshot => !snapshot.exists);
  });
});

test("calcula a AF necessária sem autenticação", async ({ page }) => {
  await page.goto("/index.html");
  await expect(page.locator("#media-global")).toBeVisible();
  await expect(page.locator("#mediaGlobal")).toHaveText("-");
  await page.locator('[name="materia1_nota1"]').fill("8");
  await page.locator('[name="materia1_nota2"]').fill("7");
  await page.locator('[name="materia1_nota4"]').fill("9");
  await page.locator("#calcularAFBtn").click();

  await expect(page.locator('[name="materia1_afNecessaria"]')).toHaveValue("1.78");
});

test("média global usa dados salvos, resolve legados e alterna modalidades sem novas consultas", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("global-legado");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  await seedLegacySemester(user.uid);
  const profile = db.collection("usuarios").doc(user.uid);
  const semesters = profile.collection("semestres");
  const averages = profile.collection("medias");
  const grades = { nome: "Disciplina", ac1: 4, ac2: 4, af: 4, ag: 4 };
  const batch = db.batch();
  for (const [id, name, average] of [
    ["zero", "2020/1", { mediaGeral: 0, completo: true }],
    ["complete", "2020/2", { mediaGeral: 8, completo: true }],
    ["old-partial", "2021/1", { mediaGeral: 10 }],
    ["empty", "2021/2", { mediaGeral: 9 }],
    ["invalid", "2022/1", { mediaGeral: "" }],
    ["current", "2027 - 01", { mediaGeral: 2, completo: false }],
  ]) {
    batch.set(semesters.doc(id), { nome: name });
    batch.set(averages.doc(id), average);
  }
  batch.update(semesters.doc("semestre-unico"), { nome: "2027/2" });
  batch.set(averages.doc("semestre-unico"), { mediaGeral: 4 });
  batch.set(averages.doc("orphan"), { mediaGeral: 10, completo: true });
  batch.set(semesters.doc("semestre-unico").collection("materias").doc("materia1"), grades);
  batch.set(semesters.doc("old-partial").collection("materias").doc("materia1"), { nome: "Parcial antigo", af: 10 });
  for (const [id, count, grade] of [["zero", 1, 0], ["complete", 2, 8]]) {
    for (let i = 1; i <= count; i++) {
      batch.set(semesters.doc(id).collection("materias").doc(`materia${i}`), {
        nome: `Matéria ${i}`, ac1: grade, ac2: grade, af: grade, ag: grade,
      });
    }
  }
  batch.set(semesters.doc("current").collection("materias").doc("materia1"), { nome: "Parcial atual", ac2: 6.67 });
  for (let i = 1; i <= 13; i++) batch.set(semesters.doc(`filler-${i}`), {
    nome: `Sem notas ${i}`, legacyIdentificationDeferred: true,
  });
  await batch.commit();
  expect((await semesters.get()).size).toBe(20);

  await page.route("**/firestore/mediaGlobal.js", async route => {
    const response = await route.fetch();
    const source = (await response.text()).replace("collection, getDocsFromServer", "collection, getDocsFromServer as realGetDocs");
    const hook = `
      function getDocsFromServer(ref) {
        (window.__globalReads ??= []).push(ref.path);
        return realGetDocs(ref);
      }
    `;
    await route.fulfill({ response, body: source + hook });
  });
  await loginWithLegacySemester(page, credentials);
  const result = page.locator("#mediaGlobal");
  await expect(page.locator("#globalAverageStatus")).toBeHidden();
  await expect(page.locator('#globalAverageMenu [data-mode="complete"]')).toHaveAttribute("aria-checked", "true");
  await expect(result).toHaveText("4.00");
  const reads = await page.evaluate(() => window.__globalReads);
  expect(reads.sort()).toEqual([
    `${profile.path}/medias`,
    `${profile.path}/semestres/empty/materias`,
    `${profile.path}/semestres/old-partial/materias`,
  ]);
  // Muda apenas o relógio do navegador depois de autenticar a conta de teste.
  await page.clock.setFixedTime(new Date("2027-07-01T02:59:59Z"));
  await chooseGlobalMode(page, "include-current");
  await expect(result).toHaveText("3.50");
  await page.locator("#semestreSelect").selectOption("old-partial");
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Parcial antigo");
  await expect(result).toHaveText("3.50");
  await page.clock.setFixedTime(new Date("2027-07-01T03:00:00Z"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(result).toHaveText("4.00");
  await chooseGlobalMode(page, "complete");
  expect((await page.evaluate(() => window.__globalReads)).sort()).toEqual(reads);
  expect((await averages.doc("semestre-unico").get()).data()).toEqual({ mediaGeral: 4 });
  expect((await averages.doc("empty").get()).data()).toEqual({ mediaGeral: 9 });
});

test("média global reflete somente salvamentos confirmados e limpa os dados na troca de conta", async ({ page, cleanupUids }) => {
  test.setTimeout(60_000);
  const credentials = uniqueCredentials("global-save");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  const profile = db.collection("usuarios").doc(user.uid);
  const okMessage = "Notas salvas com sucesso!";
  await page.route("**/saveSemesterGrades", async route => {
    if (!await page.evaluate(() => window.__failGradeSave)) return route.continue();
    await route.fulfill({
      status: 500,
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { error: { status: "INTERNAL", message: "Falha de salvamento simulada" } },
    });
  });
  await login(page, credentials.email, credentials.password);
  const select = page.locator("#semestreSelect");
  const result = page.locator("#mediaGlobal");
  await expect(select).toBeEnabled();
  await expect(result).toHaveText("-");
  const currentId = await select.inputValue();
  const average = profile.collection("medias").doc(currentId);
  await fillMateria(page, 1, { ac1: "0", ac2: "", af: "", ag: "" });
  await saveAndExpect(page, okMessage);
  await expect(result).toHaveText("-");
  await chooseGlobalMode(page, "include-current");
  await expect(result).toHaveText("0.00");
  expect((await average.get()).data()).toMatchObject({ mediaGeral: 0, completo: false });

  await fillMateria(page, 1, { ac1: "8", ac2: "8", af: "8", ag: "8" });
  await expect(result).toHaveText("0.00");
  await page.evaluate(() => { window.__failGradeSave = true; });
  await saveAndExpect(page, "Não foi possível salvar suas notas. Tente novamente.");
  await expect(result).toHaveText("0.00");
  expect((await average.get()).data()?.mediaGeral).toBe(0);
  await page.evaluate(() => { window.__failGradeSave = false; });
  await saveAndExpect(page, okMessage);
  await expect(result).toHaveText("8.00");
  await chooseGlobalMode(page, "complete");
  await expect(result).toHaveText("8.00");

  await page.locator("#adicionarMateriaBtn").click();
  await page.locator('[name="materia2_nome"]').fill("Sem avaliações");
  await saveAndExpect(page, okMessage);
  await expect(result).toHaveText("-");
  await page.locator("#removerMateriaBtn").click();
  await saveAndExpect(page, okMessage);
  await expect(result).toHaveText("8.00");
  await page.reload();
  await expect(page.locator('#globalAverageMenu [data-mode="complete"]')).toHaveAttribute("aria-checked", "true");
  await expect(result).toHaveText("8.00");
  await fillMateria(page, 1, { ac1: "", ac2: "", af: "", ag: "" });
  await saveAndExpect(page, okMessage);
  await expect(result).toHaveText("-");
  expect((await average.get()).exists).toBe(false);
  const subject = profile.collection("semestres").doc(currentId).collection("materias").doc("materia1");
  expect((await subject.get()).exists).toBe(true);
  const year = Number(new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: "America/Sao_Paulo" }).format(new Date()));
  const emptyId = await addSemester(page, `${year - 1}/1`);
  expect((await profile.collection("medias").doc(emptyId).get()).exists).toBe(false);

  await select.selectOption(currentId);
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Matéria 1");
  await fillMateria(page, 1, { ac1: "7", ac2: "7", af: "7", ag: "7" });
  await saveAndExpect(page, okMessage);
  await expect(result).toHaveText("7.00");
  await page.locator("#logoutBtn").click();
  await expect(result).toHaveText("-");
  await expect(page.locator("#gradesStatus")).toBeEmpty();
  await saveAndExpect(page, "Entre ou crie uma conta gratuita para salvar suas notas.");
  await expect(page.locator("#media-global")).toBeVisible();
  await page.locator("#globalAverageMenuButton").click();
  await expect(page.locator("#globalAverageMenu")).toBeHidden();
  await expect(page.locator("#globalAverageAccessMsg")).toHaveText(
    "Entre ou crie uma conta gratuita para acompanhar sua média global ao longo da graduação."
  );
  const other = uniqueCredentials("global-outra-conta");
  cleanupUids.push((await createUser(other)).uid);
  await login(page, other.email, other.password);
  await expect(page.locator("#media-global")).toBeVisible();
  await expect(page.locator("#gradesStatus")).toHaveText("Todas as alterações salvas");
  await expect(result).toHaveText("-");
  await expect(page.locator("#globalAverageAccessMsg")).toBeEmpty();
  await chooseGlobalMode(page, "include-current");
  expect((await average.get()).data()?.mediaGeral).toBe(7);
});

test("cria sem claim, alterna sem misturar notas e mantém os dados após novo login", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("multi-semestre");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  const semesters = db.collection("usuarios").doc(user.uid).collection("semestres");

  await login(page, credentials.email, credentials.password);
  const select = page.locator("#semestreSelect");
  await expect(select).toBeVisible();
  await expect(select).toBeEnabled();
  const initialized = await semesters.get();
  expect(initialized.size).toBe(1);
  await expect(select).toHaveValue(initialized.docs[0].id);
  expect((await initialized.docs[0].ref.collection("materias").get()).empty).toBe(true);
  expect((await semesters.parent.collection("medias").get()).empty).toBe(true);

  const first = await addSemester(page, "2024/1");
  await fillMateria(page, 1, { nome: "Cálculo" });
  await saveAndExpect(page, "Notas salvas com sucesso!");
  const second = await addSemester(page, "2024/2");
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("");
  await expect(page.locator('[name="materia1_nota1"]')).toHaveValue("");
  await fillMateria(page, 1, { nome: "Física", ac1: "4" });
  await saveAndExpect(page, "Notas salvas com sucesso!");

  for (const [id, name, ac1] of [[first, "Cálculo", 8], [second, "Física", 4]]) {
    const saved = await semesters.doc(id).collection("materias").doc("materia1").get();
    expect(saved.data()).toMatchObject({ nome: name, ac1 });
  }

  await select.evaluate((element, ids) => {
    for (const id of ids) {
      element.value = id;
      element.dispatchEvent(new Event("change"));
      if (!document.querySelector("#salvarNotasBtn").disabled) throw new Error("Salvamento habilitado durante a troca");
    }
  }, [first, second, first]);
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Cálculo");
  await expect(page.locator("#salvarNotasBtn")).toBeEnabled();
  await page.reload();
  await expect(select).toHaveValue(initialized.docs[0].id);
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("");
  await page.locator("#logoutBtn").click();
  await expect(select).toBeVisible();
  await expect(select.locator("option")).toHaveText(["Selecione o semestre"]);
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("");
  await login(page, credentials.email, credentials.password);
  await expect(select).toHaveValue(initialized.docs[0].id);
  await select.selectOption(second);
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Física");
});

test("abre o período mais recente sem reordenar o seletor nem desfazer uma seleção manual", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("semestre-mais-recente");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  await seedLegacySemester(user.uid);
  const semesters = db.collection("usuarios").doc(user.uid).collection("semestres");
  const year = Number(new Intl.DateTimeFormat("en-US", {
    year: "numeric", timeZone: "America/Sao_Paulo",
  }).format(new Date())) - 2;
  const recent = `${year} - 02`;
  const middle = `${year}/1`;
  const older = `${year - 1}/2`;
  for (const [id, nome, timestamp, subject, grade] of [
    ["recent", recent, 1, "Matéria recente", 9],
    ["older", older, 3, "Matéria antiga", 4],
    ["middle", middle, 2, "Matéria intermediária", 7],
  ]) {
    await semesters.doc(id).set({ nome, createdAt: new Date(timestamp * 1000) });
    await semesters.doc(id).collection("materias").doc("materia1").set({ nome: subject, ac1: grade });
  }

  let creationRequests = 0;
  page.on("request", request => {
    if (request.method() === "POST" && request.url() === FUNCTIONS_EMULATOR_URL + "/createSemester") {
      creationRequests++;
    }
  });
  await login(page, credentials.email, credentials.password);
  const select = page.locator("#semestreSelect");
  const subject = page.locator('[name="materia1_nome"]');
  const ac1 = page.locator('[name="materia1_nota1"]');
  await expect(select).toHaveValue("recent");
  await expect(subject).toHaveValue("Matéria recente");
  await expect(ac1).toHaveValue("9");
  const names = [recent, middle, older, "Semestre atual"].sort((a, b) => a.localeCompare(b, "pt-BR"))
    .map(name => name === "Semestre atual" ? "⚠ Semestre não identificado" : name);
  await expect(select.locator("option")).toHaveText(["Selecione o semestre", ...names, "➕ Adicionar semestre"]);

  await select.selectOption("older");
  await expect(subject).toHaveValue("Matéria antiga");
  await ac1.fill("6");
  await saveAndExpect(page, "Notas salvas com sucesso!");
  await expect(select).toHaveValue("older");
  expect((await semesters.doc("older").collection("materias").doc("materia1").get()).data()?.ac1).toBe(6);
  expect((await semesters.doc("recent").collection("materias").doc("materia1").get()).data()?.ac1).toBe(9);
  expect(creationRequests).toBe(0);

  const created = await addSemester(page, `${year - 1}/1`);
  await expect(select).toHaveValue(created);
  await expect(subject).toHaveValue("");
  await page.reload();
  await expect(select).toHaveValue("recent");
  await expect(subject).toHaveValue("Matéria recente");
  await page.locator("#logoutBtn").click();
  await expect(select.locator("option")).toHaveText(["Selecione o semestre"]);
  await login(page, credentials.email, credentials.password);
  await expect(select).toHaveValue("recent");
  await expect(subject).toHaveValue("Matéria recente");
  expect(creationRequests).toBe(1);
  expect((await semesters.get()).size).toBe(5);
});

test("permite repetir falhas de consulta e criação sem perder o rascunho", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("primeiro-com-falha");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  const semesters = db.collection("usuarios").doc(user.uid).collection("semestres");
  let attempts = 0;
  await page.route("**/firestore/carregarSemestres.js", async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace("async function getSemesters(uid) {", `
      async function getSemesters(uid) {
        if (!window.__failedSemesterList) {
          window.__failedSemesterList = true;
          throw new Error("Falha de consulta simulada");
        }`);
    await route.fulfill({ response, body });
  });
  await page.route("**/createSemester", route => {
    if (route.request().method() !== "POST") return route.continue();
    return ++attempts === 1 ? route.abort() : route.continue();
  });
  await login(page, credentials.email, credentials.password);
  const retry = page.locator("#retrySemestersBtn");
  await expect(retry).toBeVisible();
  await expect(page.locator("#msg")).toHaveText("Não foi possível consultar seus semestres. Tente novamente.");
  expect(attempts).toBe(0);

  await fillMateria(page, 1, { nome: "Rascunho", ac1: "7" });
  await saveAndExpect(page, "Selecione ou crie um semestre antes de salvar suas notas.");
  await retry.click();
  await expect(retry).toBeVisible();
  await expect(page.locator("#msg")).toHaveText("Não foi possível criar o primeiro semestre. Tente novamente.");
  expect((await semesters.get()).empty).toBe(true);
  await retry.click();
  const select = page.locator("#semestreSelect");
  await expect(select).toBeEnabled();
  const id = await select.inputValue();
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Rascunho");
  await expect(page.locator('[name="materia1_nota1"]')).toHaveValue("7");
  await saveAndExpect(page, "Notas salvas com sucesso!");
  expect((await semesters.doc(id).collection("materias").doc("materia1").get()).data())
    .toMatchObject({ nome: "Rascunho", ac1: 7 });
});

test("duas abas criam apenas um primeiro semestre e recargas reutilizam o ID", async ({ page, context, cleanupUids }) => {
  const credentials = uniqueCredentials("primeiro-concorrente");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  const profile = db.collection("usuarios").doc(user.uid);
  await profile.update({ semestreUnicoId: "semestre-unico" });
  const semesters = profile.collection("semestres");
  const queued = [];
  let requests = 0;
  await context.route("**/createSemester", async route => {
    if (route.request().method() !== "POST") return route.continue();
    requests++;
    queued.push(route);
    if (queued.length === 2) await Promise.all(queued.splice(0).map(call => call.continue()));
  });
  await login(page, credentials.email, credentials.password);
  const peer = await context.newPage();
  await peer.goto("/index.html");
  const select = page.locator("#semestreSelect");
  const peerSelect = peer.locator("#semestreSelect");
  await expect(select).toBeEnabled();
  await expect(peerSelect).toBeEnabled();
  const id = await select.inputValue();
  await expect(peerSelect).toHaveValue(id);
  await expect(page.locator("#legacySemesterDialog")).toBeHidden();
  await Promise.all([page.reload(), peer.reload()]);
  await expect(select).toHaveValue(id);
  await expect(peerSelect).toHaveValue(id);
  expect((await semesters.get()).size).toBe(1);
  expect(requests).toBe(2);
});

test("recusa duplicatas e períodos futuros e preserva documentos antigos", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("periodos");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  const semesters = db.collection("usuarios").doc(user.uid).collection("semestres");
  const dateParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "numeric",
  }).formatToParts(new Date());
  const year = Number(dateParts.find(part => part.type === "year").value);
  const period = Number(dateParts.find(part => part.type === "month").value) <= 6 ? 1 : 2;
  const legacy = {
    old1: { nome: `${year - 1}/1` },
    old2: { nome: ` ${year - 1} - 01 ` },
    historic: { nome: "2000/1" },
    future: { nome: `${year + 2}/1` },
  };
  for (const [id, data] of Object.entries(legacy)) await semesters.doc(id).set(data);

  await login(page, credentials.email, credentials.password);
  const select = page.locator("#semestreSelect");
  await expect(select.locator('option[value="future"]')).toHaveCount(1);
  await select.selectOption("historic");
  await expect(page.locator("#salvarNotasBtn")).toBeEnabled();
  await fillMateria(page, 1, { nome: "Matéria antiga" });
  await saveAndExpect(page, "Notas salvas com sucesso!");
  expect((await semesters.doc("historic").collection("materias").doc("materia1").get()).data()?.nome)
    .toBe("Matéria antiga");
  page.once("dialog", dialog => dialog.accept(` ${year - 1} / 01 `));
  await select.selectOption("add");
  await expect(page.locator("#msg")).toHaveText("Este semestre já está cadastrado.");
  page.once("dialog", dialog => dialog.accept(`${year + 1}/1`));
  await select.selectOption("add");
  await expect(page.locator("#msg")).toHaveText("Não é possível cadastrar um semestre futuro.");
  for (const name of ["1999/2", `${year - 11}/1`]) {
    page.once("dialog", dialog => dialog.accept(name));
    await select.selectOption("add");
    await expect(page.locator("#msg")).toHaveText(`Não é possível cadastrar semestres anteriores a ${year - 10}.`);
  }
  await addSemester(page, `${year}/${period}`);

  const session = await signInWithPassword(credentials.email, credentials.password);
  const response = await fetch(FUNCTIONS_EMULATOR_URL + "/createSemester", {
    method: "POST",
    headers: { Authorization: "Bearer " + session.idToken, "Content-Type": "application/json" },
    body: JSON.stringify({ data: { nome: `${year} - 0${period}` } }),
  });
  expect((await response.json()).error?.status).toBe("ALREADY_EXISTS");
  expect((await semesters.get()).size).toBe(5);
  for (const [id, data] of Object.entries(legacy)) {
    const stored = (await semesters.doc(id).get()).data();
    expect(stored).toEqual(id === "historic" ? {
      ...data,
      gradesRevision: 1,
      lastGradesSave: { id: expect.any(String), type: "first_save" },
    } : data);
  }
});

test("aceita o 20º semestre e recusa o 21º pela interface e pela Function", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("limite-semestres");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  const semesters = db.collection("usuarios").doc(user.uid).collection("semestres");
  const batch = db.batch();
  for (let i = 1; i <= 18; i++) batch.set(semesters.doc("legado-" + i), {
    nome: "Legado " + i, legacyIdentificationDeferred: true,
  });
  await batch.commit();

  await login(page, credentials.email, credentials.password);
  await addSemester(page, "2023/2");

  const session = await signInWithPassword(credentials.email, credentials.password);
  const create = nome => fetch(FUNCTIONS_EMULATOR_URL + "/createSemester", {
    method: "POST",
    headers: { Authorization: "Bearer " + session.idToken, "Content-Type": "application/json" },
    body: JSON.stringify({ data: { nome } }),
  });
  const attempts = await Promise.all([create("2024/1"), create("2024/2")]);
  expect(attempts.filter(response => response.ok)).toHaveLength(1);
  expect((await attempts.find(response => !response.ok).json()).error?.status).toBe("RESOURCE_EXHAUSTED");

  await page.reload();
  await expect(page.locator('#semestreSelect option[value="add"]')).toHaveText("Limite de 20 semestres atingido");
  await expect(page.locator('#semestreSelect option[value="add"]')).toBeDisabled();
  const directCreate = await fetch(
    `${FIRESTORE_EMULATOR_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents/usuarios/${user.uid}/semestres?documentId=extra`,
    {
      method: "POST",
      headers: { Authorization: "Bearer " + session.idToken, "Content-Type": "application/json" },
      body: JSON.stringify({ fields: { nome: { stringValue: "Extra" } } }),
    }
  );
  expect(directCreate.status).toBe(403);
  expect((await semesters.get()).size).toBe(20);
});

test("isola matérias de contas diferentes", async ({ cleanupUids }) => {
  const owner = await createUser(uniqueCredentials("proprietario"));
  cleanupUids.push(owner.uid);
  await seedLegacySemester(owner.uid);
  const subject = db.collection("usuarios").doc(owner.uid).collection("semestres")
    .doc("semestre-unico").collection("materias").doc("materia1");
  await subject.set({ nome: "Privada" });

  const credentials = uniqueCredentials("outra-conta");
  const stranger = await createUser(credentials);
  cleanupUids.push(stranger.uid);
  const session = await signInWithPassword(credentials.email, credentials.password);
  const url = `${FIRESTORE_EMULATOR_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${subject.path}`;
  assertLocalUrl(url);
  for (const method of ["GET", "DELETE"]) {
    const response = await fetch(url, {
      method,
      headers: { Authorization: "Bearer " + session.idToken },
    });
    expect(response.status).toBe(403);
  }
  expect((await subject.get()).data()).toEqual({ nome: "Privada" });
});

test.describe("calculadora em celular", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  test("média global fica visível e avisa o visitante a cada tentativa sem acessar o Firebase acadêmico", async ({ page }) => {
    const academicRequests = [];
    page.on("request", request => {
      const origin = new URL(request.url()).origin;
      if ([FIRESTORE_EMULATOR_URL, new URL(FUNCTIONS_EMULATOR_URL).origin].includes(origin)) {
        academicRequests.push(request.url());
      }
    });

    await page.goto("/index.html");
    await expect(page.locator("#adicionarMateriaBtn")).toBeEnabled();
    const panel = page.locator("#media-global");
    const trigger = page.locator("#globalAverageMenuButton");
    const menu = page.locator("#globalAverageMenu");
    const message = page.locator("#globalAverageAccessMsg");
    const hint = "Entre ou crie uma conta gratuita para acompanhar sua média global ao longo da graduação.";
    await expect(panel).toBeVisible();
    await expect(trigger).toBeVisible();
    await expect(page.locator("#mediaGlobal")).toHaveText("-");

    await trigger.tap();
    await expect(message).toHaveText(hint);
    await expect(message).toBeInViewport();
    await expect(menu).toBeHidden();
    await expect(message).toBeEmpty();
    await trigger.tap();
    await expect(message).toHaveText(hint);
    await expect(message).toBeEmpty();
    await trigger.press("Enter");
    await expect(message).toHaveText(hint);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toBeHidden();
    await expect(page.locator("#mediaGlobal")).toHaveText("-");
    await expect(page).toHaveURL(/\/index\.html$/);
    expect(academicRequests).toEqual([]);
  });

  test("menu da média global mantém o alinhamento e funciona com teclado e toque", async ({ page, cleanupUids }) => {
    const credentials = uniqueCredentials("menu-media");
    const user = await createUser(credentials);
    cleanupUids.push(user.uid);
    await seedLegacySemester(user.uid);
    await page.setViewportSize({ width: 1200, height: 850 });
    await loginWithLegacySemester(page, credentials);

    const trigger = page.locator("#globalAverageMenuButton");
    const menu = page.locator("#globalAverageMenu");
    const complete = menu.getByRole("menuitemradio", { name: "Apenas semestres completos" });
    const partial = menu.getByRole("menuitemradio", { name: "Incluir semestre atual incompleto" });
    const positions = () => page.evaluate(() => [
      ...document.querySelectorAll(".media-box h2, #mediaGeral, #mediaGlobal, .calculator-help"),
    ].map(el => Math.round(el.getBoundingClientRect().top + scrollY)));

    await expect(menu).toBeHidden();
    await expect(page.locator("#globalAverageStatus")).toBeHidden();
    const desktop = await positions();
    expect(desktop[0]).toBe(desktop[2]);
    expect(desktop[1]).toBe(desktop[3]);
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(complete).toBeFocused();
    await expect(complete).toHaveAttribute("aria-checked", "true");
    expect(await positions()).toEqual(desktop);
    await page.keyboard.press("ArrowDown");
    await expect(partial).toBeFocused();
    await page.keyboard.press("Space");
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(partial).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();

    await page.setViewportSize({ width: 320, height: 640 });
    await trigger.tap();
    await expect(menu).toBeInViewport();
    await expect(partial).toHaveAttribute("aria-checked", "true");
    const light = await menu.evaluate(element => getComputedStyle(element).backgroundColor);
    await page.locator(".theme-toggle").tap();
    await expect(menu).toBeHidden();
    await expect(page.locator("body")).toHaveClass(/dark-mode/);
    await trigger.tap();
    await expect(menu).toBeInViewport();
    expect(await menu.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(light);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await complete.tap();
    await expect(menu).toBeHidden();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  test("visitante recebe aviso por toque e teclado sem acessar dados acadêmicos", async ({ page }) => {
    const academicRequests = [];
    page.on("request", request => {
      const origin = new URL(request.url()).origin;
      if ([FIRESTORE_EMULATOR_URL, new URL(FUNCTIONS_EMULATOR_URL).origin].includes(origin)) {
        academicRequests.push(request.url());
      }
    });

    await page.goto("/index.html");
    const select = page.locator("#semestreSelect");
    const message = page.locator("#semesterAccessMsg");
    const hint = "Entre ou crie uma conta gratuita para salvar e gerenciar até 20 semestres.";
    await expect(select).toBeVisible();
    await expect(select).toBeEnabled();
    await expect(select.locator("option")).toHaveText(["Selecione o semestre"]);
    await fillMateria(page, 1, { nome: "Rascunho no celular" });
    for (let i = 1; i < 8; i++) await page.locator("#adicionarMateriaBtn").click();
    await select.tap();
    await expect(message).toHaveText(hint);
    await expect(message).toBeInViewport();
    await expect(message).toBeEmpty();
    await select.tap();
    await expect(message).toHaveText(hint);

    await page.locator('[name="materia1_nome"]').focus();
    await page.keyboard.press("Shift+Tab");
    await expect(select).toBeFocused();
    for (const key of ["ArrowDown", "Enter", "Space"]) {
      await expect(message).toBeEmpty();
      await page.keyboard.press(key);
      await expect(message).toHaveText(hint);
    }
    await expect(select).toHaveValue("");
    await expect(page.locator(".materia")).toHaveCount(8);
    await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Rascunho no celular");
    await expect(page.locator('[name="materia1_nota1"]')).toHaveValue("8");
    await expect(page).toHaveURL(/\/index\.html$/);
    expect(academicRequests).toEqual([]);
  });

  test("mantém o seletor e as notas dentro da tela com a conta autenticada", async ({ page, cleanupUids }) => {
    const credentials = uniqueCredentials("layout-celular");
    const user = await createUser(credentials);
    cleanupUids.push(user.uid);
    await seedLegacySemester(user.uid);
    const semesters = db.collection("usuarios").doc(user.uid).collection("semestres");
    await semesters.doc("periodo-longo").set({
      nome: "Semestre legado com descrição acadêmica longa para conferir o seletor em uma tela estreita",
      legacyIdentificationDeferred: true,
    });
    await semesters.doc("periodo-longo").collection("materias").doc("materia1").set({ nome: "Cálculo", ac1: 8 });

    await login(page, credentials.email, credentials.password);
    const select = page.locator("#semestreSelect");
    await expect(select).toBeVisible();
    await select.selectOption("periodo-longo");
    await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Cálculo");

    for (const width of [280, 320, 360, 390, 768]) {
      await page.setViewportSize({ width, height: 844 });
      const layout = await page.evaluate(() => {
        const select = document.getElementById("semestreSelect");
        const form = document.getElementById("formNotas").getBoundingClientRect();
        const [first, second] = document.querySelectorAll(".notas input");
        return {
          pageWidth: document.documentElement.scrollWidth,
          selectorFits: select.getBoundingClientRect().right <= form.right,
          firstTwoOnSameRow: first.offsetTop === second.offsetTop,
        };
      });
      expect.soft(layout.pageWidth, `Largura da página a ${width}px`).toBeLessThanOrEqual(width);
      expect.soft(layout.selectorFits, `Seletor dentro do formulário a ${width}px`).toBe(true);
      if (width >= 320) {
        expect.soft(layout.firstTwoOnSameRow, `Duas colunas de notas a ${width}px`).toBe(true);
      }
    }
  });
});

test("mantém oito matérias para visitantes em tela estreita", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/index.html");
  const select = page.locator("#semestreSelect");
  await expect(select).toBeVisible();
  await select.click();
  await expect(page.locator("#semesterAccessMsg")).toHaveText(
    "Entre ou crie uma conta gratuita para salvar e gerenciar até 20 semestres."
  );
  await fillMateria(page, 1, { nome: "Rascunho anônimo" });
  for (let i = 1; i < 8; i++) await page.locator("#adicionarMateriaBtn").click();
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.locator("#adicionarMateriaBtn").click();
    await expect(page.locator("#msg")).toHaveText(
      "Você atingiu o limite de 8 matérias. Crie uma conta gratuita para adicionar até 12 matérias por semestre."
    );
    await expect(page.locator("#msg")).toHaveAttribute("data-state", "error");
    // Aguarda a mensagem desaparecer para provar que a segunda tentativa a exibe novamente.
    if (attempt === 0) await expect(page.locator("#msg")).toBeEmpty();
  }
  await expect(page.locator(".materia")).toHaveCount(8);
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Rascunho anônimo");
  await expect(page.locator('[name="materia1_nota1"]')).toHaveValue("8");
  await expect(page.locator("#mediaGeral")).toHaveText("6.90");
  await page.locator("#calcularAFBtn").click();
  await expect(page.locator('[name="materia1_afNecessaria"]')).toHaveValue("1.78");
  await expect(page).toHaveURL(/\/index\.html$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("salva, recarrega e edita doze matérias na ordem dos IDs e restaura o limite após logout", async ({ page, cleanupUids }) => {
  test.setTimeout(60_000);
  const credentials = uniqueCredentials("doze-materias");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  await seedLegacySemester(user.uid);
  const semesters = db.collection("usuarios").doc(user.uid).collection("semestres");
  const subjects = semesters.doc("semestre-unico").collection("materias");
  await semesters.doc("outro-periodo").set({ nome: "Outro período", legacyIdentificationDeferred: true });
  await semesters.doc("outro-periodo").collection("materias").doc("materia1").set({ nome: "Outra disciplina" });

  await login(page, credentials.email, credentials.password);
  const select = page.locator("#semestreSelect");
  await expect(select).toHaveValue("semestre-unico");
  await expect(page.locator("#salvarNotasBtn")).toBeEnabled();
  const add = page.locator("#adicionarMateriaBtn");
  for (let i = 1; i <= 12; i++) {
    if (i > 1) await add.click();
    const grades = { nome: `Disciplina ${i}` };
    if (i === 10) grades.ac1 = "2";
    if (i === 11) grades.ac1 = "6";
    if (i === 12) grades.as = "10";
    await fillMateria(page, i, grades);
  }
  await add.click();
  await expect(page.locator(".materia")).toHaveCount(12);
  await expect(page.locator("#msg")).toHaveText("Limite máximo de 12 matérias atingido.");
  await expect(page.locator("#msg")).toHaveAttribute("data-state", "error");
  await expect(page.locator('[name="materia12_media"]')).toHaveValue("8.70");
  await expect(page.locator("#mediaGeral")).toHaveText("6.95");
  await page.locator("#calcularAFBtn").click();
  await expect(page.locator('[name="materia12_afNecessaria"]')).toHaveValue("1.78");

  for (const width of [360, 768, 1024, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    const layout = await page.evaluate(() => ({
      pageWidth: document.documentElement.scrollWidth,
      lastInputRight: document.querySelector('[name="materia12_afNecessaria"]').getBoundingClientRect().right,
    }));
    expect(layout.pageWidth).toBeLessThanOrEqual(width);
    expect(layout.lastInputRight).toBeLessThanOrEqual(width);
  }

  const savedMessage = "Notas salvas com sucesso!";
  await saveAndExpect(page, savedMessage);
  expect((await subjects.get()).size).toBe(12);
  await page.reload();
  await expect(page.locator(".materia")).toHaveCount(12);
  for (let i = 1; i <= 12; i++) {
    const field = page.locator(`#materia${i}[data-materia-id="materia${i}"] [name="materia${i}_nome"]`);
    await expect(field).toHaveValue(`Disciplina ${i}`);
  }
  await expect(page.locator('[name="materia10_nota1"]')).toHaveValue("2");
  await expect(page.locator('[name="materia11_nota1"]')).toHaveValue("6");
  await expect(page.locator('[name="materia12_nota5"]')).toHaveValue("10");

  await page.locator('[name="materia10_nota1"]').fill("11");
  await saveAndExpect(page, "A nota AC1 da Matéria 10 deve ser um número entre 0 e 10.");
  expect((await subjects.doc("materia10").get()).data()?.ac1).toBe(2);
  await page.locator('[name="materia10_nota1"]').fill("9");
  await page.locator("#removerMateriaBtn").click();
  await saveAndExpect(page, savedMessage);
  expect((await subjects.doc("materia10").get()).data()).toMatchObject({ nome: "Disciplina 10", ac1: 9 });
  expect((await subjects.doc("materia11").get()).data()).toMatchObject({ nome: "Disciplina 11", ac1: 6 });
  expect((await subjects.doc("materia12").get()).exists).toBe(false);
  await select.selectOption("outro-periodo");
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Outra disciplina");
  await expect(page.locator(".materia")).toHaveCount(1);
  await select.selectOption("semestre-unico");
  await expect(page.locator(".materia")).toHaveCount(11);
  await expect(page.locator('[name="materia10_nota1"]')).toHaveValue("9");

  await page.locator("#logoutBtn").click();
  await expect(select).toBeVisible();
  await expect(select.locator("option")).toHaveText(["Selecione o semestre"]);
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("");
  for (let i = 1; i <= 8; i++) await add.click();
  await expect(page.locator(".materia")).toHaveCount(8);
  await expect(page.locator("#msg")).toContainText("Crie uma conta gratuita");

  const other = uniqueCredentials("outra-conta-materias");
  cleanupUids.push((await createUser(other)).uid);
  await login(page, other.email, other.password);
  await expect(select).toBeEnabled();
  await expect(page.locator(".materia")).toHaveCount(1);
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("");
  expect((await subjects.get()).size).toBe(11);
});

test("salvamento acadêmico valida autorização, revisão e estrutura no emulador", async ({ cleanupUids }) => {
  const ownerCredentials = uniqueCredentials("grades-owner");
  const otherCredentials = uniqueCredentials("grades-other");
  const [owner, other] = await Promise.all([createUser(ownerCredentials), createUser(otherCredentials)]);
  cleanupUids.push(owner.uid, other.uid);
  const semester = db.collection("usuarios").doc(owner.uid).collection("semestres").doc("semestre-unico");
  await semester.set({ nome: "Semestre atual" });
  const { idToken: ownerToken } = await signInWithPassword(ownerCredentials.email, ownerCredentials.password);
  const { idToken: otherToken } = await signInWithPassword(otherCredentials.email, otherCredentials.password);
  const endpoint = `${FUNCTIONS_EMULATOR_URL}/saveSemesterGrades`;
  assertLocalUrl(endpoint);
  async function save(data, token) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ data }),
    });
    return response.json();
  }
  const subjects = Array.from({ length: 12 }, (_, i) => ({
    id: `materia${i + 1}`, nome: "Cálculo", ac1: 0, ac2: 8, af: 7, ag: 9, as: null,
  }));
  const payload = { semesterId: semester.id, requestId: "00000000-0000-4000-8000-000000000001", revision: 0, subjects };
  expect((await save(payload)).error.status).toBe("UNAUTHENTICATED");
  expect((await save(payload, otherToken)).error.status).toBe("NOT_FOUND");
  for (const invalid of [
    { ...payload, uid: owner.uid },
    { ...payload, subjects: [...subjects, { ...subjects[0], id: "materia13" }] },
    { ...payload, subjects: [subjects[0], subjects[0]] },
    { ...payload, subjects: [{ ...subjects[0], nome: "x".repeat(51) }] },
    { ...payload, subjects: [{ ...subjects[0], media: 10 }] },
    { ...payload, subjects: [{ ...subjects[0], ac1: 11 }] },
    { ...payload, subjects: [{ ...subjects[0], af: "7" }] },
  ]) expect((await save(invalid, ownerToken)).error.status).toBe("INVALID_ARGUMENT");
  const competing = { ...payload, requestId: "00000000-0000-4000-8000-000000000002" };
  const results = await Promise.all([save(payload, ownerToken), save(competing, ownerToken)]);
  const winner = results.findIndex(result => result.result);
  expect(winner).toBeGreaterThanOrEqual(0);
  expect(results[1 - winner].error.status).toBe("FAILED_PRECONDITION");
  expect(results[winner].result).toMatchObject({ revision: 1, changed: true, average: { completo: true } });
  expect((await save(winner === 0 ? payload : competing, ownerToken)).result).toEqual(results[winner].result);
  expect((await save({ ...payload, revision: 1 }, ownerToken)).result).toMatchObject({ revision: 1, changed: false });
  expect((await semester.collection("materias").get()).size).toBe(12);
  const path = `${FIRESTORE_EMULATOR_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
  for (const document of [
    semester.path,
    `${semester.path}/materias/materia1`,
    `usuarios/${owner.uid}/medias/${semester.id}`,
  ]) {
    const response = await fetch(`${path}/${document}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ fields: { gradesRevision: { integerValue: "999" } } }),
    });
    expect(response.status).toBe(403);
  }
});

test("preserva matérias legadas excedentes até o usuário reduzir a quantidade", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("grades-legacy-over-limit");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  await seedLegacySemester(user.uid);
  const semester = db.collection("usuarios").doc(user.uid).collection("semestres").doc("semestre-unico");
  const subjects = semester.collection("materias");
  const batch = db.batch();
  for (let index = 1; index <= 13; index++) {
    batch.set(subjects.doc(`legado${index}`), { nome: `Matéria ${index}`, ac1: 0 });
  }
  await batch.commit();
  await loginWithLegacySemester(page, credentials);
  await expect(page.locator(".materia")).toHaveCount(13);
  await saveAndExpect(page, "Este semestre tem mais de 12 matérias. Reduza a quantidade antes de salvar.");
  expect((await subjects.get()).size).toBe(13);
  await page.locator("#removerMateriaBtn").click();
  await saveAndExpect(page, "Notas salvas com sucesso!");
  expect((await subjects.get()).size).toBe(12);
  expect((await subjects.doc("legado1").get()).data().ac1).toBe(0);
  expect((await subjects.doc("legado13").get()).exists).toBe(false);
});

test("recupera cadastro parcial sem substituir perfil e recria o privado no login", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("retomar-cadastro");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  const profile = db.collection("usuarios").doc(user.uid);
  const privateProfile = db.collection("usuarios_priv").doc(user.uid);
  await poll(async () => (await privateProfile.get()).exists);
  await profile.set({ nome: "Nome preservado", mediaMinima: 7, legacy: true });
  await privateProfile.delete();
  await page.goto("/login.html");
  await page.locator("#email").fill(credentials.email);
  await page.locator("#password").fill(credentials.password);
  await page.locator("#loginBtn").click();
  await expect(page).toHaveURL(/cadastro\.html\?completar=1/);
  await expect(page.locator("#nome")).toHaveValue("Nome preservado");
  await expect(page.locator("#email")).toBeHidden();
  await page.locator("#sobrenome").fill("Novo");
  await page.locator("#nascimento").fill("2000-01-01");
  await page.locator("#area").selectOption("engenharias");
  await page.locator("#curso").selectOption("eng_computacao");
  await page.locator("#registerBtn").click();
  await expect(page).toHaveURL(/index\.html$/);
  await expect(page.locator("#semestreSelect option:checked")).toHaveText(/^\d{4}\/[12]$/);
  expect((await profile.get()).data()).toMatchObject({ nome: "Nome preservado", sobrenome: "Novo", mediaMinima: 7, legacy: true });
  expect((await privateProfile.get()).data().email).toBe(credentials.email);
});

test("Rules rejeitam perfil inválido e preservam campos legados intocados", async ({ cleanupUids }) => {
  const credentials = uniqueCredentials("perfil-regras");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  const profile = db.collection("usuarios").doc(user.uid);
  await profile.update({ legacy: "preservar" });
  const { idToken } = await signInWithPassword(credentials.email, credentials.password);
  const root = `${FIRESTORE_EMULATOR_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
  const patch = (path, field, value) => fetch(`${root}/${path}?updateMask.fieldPaths=${field}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { [field]: value } }),
  });
  expect((await patch(profile.path, "nome", { stringValue: "Atualizado" })).status).toBe(200);
  for (const [field, value] of [
    ["legacy", { stringValue: "indevido" }],
    ["novo", { booleanValue: true }],
    ["semesterCreationRevision", { integerValue: "999" }],
    ["mediaMinima", { doubleValue: 2 }],
    ["nome", { stringValue: "x".repeat(81) }],
  ]) expect((await patch(profile.path, field, value)).status).toBe(403);
  expect((await patch("usuarios/outra-conta", "nome", { stringValue: "Negado" })).status).toBe(403);
  expect((await profile.get()).data().legacy).toBe("preservar");
});

test("retoma exclusão com gravações bloqueadas e preserva outra conta", async ({ cleanupUids }) => {
  const credentials = uniqueCredentials("delecao-retomada");
  const user = await createUser(credentials);
  const other = await createUser(uniqueCredentials("delecao-isolada"));
  cleanupUids.push(user.uid, other.uid);
  const publicRef = db.collection("usuarios").doc(user.uid);
  await publicRef.collection("semestres").doc("local").set({ nome: "2000/1" });
  const state = db.collection("accountDeletions").doc(user.uid);
  await state.set({ owner: null, until: 0, cleared: false, removeAuth: true });
  const { idToken } = await signInWithPassword(credentials.email, credentials.password);
  const headers = { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" };
  const call = (name, data) => fetch(`${FUNCTIONS_EMULATOR_URL}/${name}`, {
    method: "POST", headers, body: JSON.stringify({ data }),
  });
  for (const [name, data] of [
    ["createSemester", { initialize: true }],
    ["syncEmail", {}],
    ["saveSemesterGrades", { semesterId: "local", revision: 0, requestId: "00000000-0000-4000-8000-000000000010", subjects: [] }],
  ]) {
    expect((await (await call(name, data)).json()).error.status).toBe("PERMISSION_DENIED");
  }
  const url = `${FUNCTIONS_EMULATOR_URL}/deleteAccount`;
  expect((await fetch(url, { method: "POST" })).status).toBe(401);
  expect((await fetch(url, { method: "GET", headers })).status).toBe(405);
  expect((await fetch(url, { method: "POST", headers, body: JSON.stringify({ uid: other.uid }) })).status).toBe(400);
  await new Promise(resolve => setTimeout(resolve, 1100));
  await auth.revokeRefreshTokens(user.uid);
  expect((await fetch(url, { method: "POST", headers })).status).toBe(401);
  const recentSession = await signInWithPassword(credentials.email, credentials.password);
  headers.Authorization = `Bearer ${recentSession.idToken}`;
  expect((await fetch(url, { method: "POST", headers })).status).toBe(200);
  expect((await fetch(url, { method: "POST", headers })).status).toBe(401);
  expect((await publicRef.get()).exists).toBe(false);
  expect((await publicRef.collection("semestres").get()).size).toBe(0);
  expect((await db.collection("usuarios").doc(other.uid).get()).exists).toBe(true);
  await poll(async () => !(await state.get()).exists);
});

test("exclui pela tela com reautenticação mesmo sem semestres", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("excluir-perfil");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  await page.goto("/login.html");
  await page.locator("#email").fill(credentials.email);
  await page.locator("#password").fill(credentials.password);
  await page.locator("#loginBtn").click();
  await expect(page).toHaveURL(/index\.html$/);
  await page.goto("/usuario.html");
  await expect(page.locator("#nomeUsuario")).toHaveValue("Usuário");
  const semesters = db.collection("usuarios").doc(user.uid).collection("semestres");
  for (const snapshot of (await semesters.get()).docs) await db.recursiveDelete(snapshot.ref);
  await clickAndAcceptAlert(page, "#excluirContaBtn", "Excluir sua conta e todos os seus dados acadêmicos? Essa ação é permanente.");
  await page.locator("#senhaAtual").fill(credentials.password);
  await page.locator("#confirmarReauthBtn").click();
  await expect(page).toHaveURL(/login\.html$/);
  await expect(auth.getUser(user.uid)).rejects.toMatchObject({ code: "auth/user-not-found" });
});

test("sincroniza e-mail canônico sem regravar e reconcilia exclusão administrativa do Auth", async ({ cleanupUids }) => {
  const credentials = uniqueCredentials("sync-canonico");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  const privateRef = db.collection("usuarios_priv").doc(user.uid);
  const profile = db.collection("usuarios").doc(user.uid);
  await poll(async () => (await privateRef.get()).data()?.email === credentials.email);
  const session = await signInWithPassword(credentials.email, credentials.password);
  await auth.updateUser(user.uid, { email: "novo-" + credentials.email });
  const sync = data => fetch(`${FUNCTIONS_EMULATOR_URL}/syncEmail`, {
    method: "POST",
    headers: { Authorization: `Bearer ${session.idToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ data }),
  }).then(response => response.json());
  expect((await sync({ uid: "outra-conta" })).error.status).toBe("INVALID_ARGUMENT");
  expect((await sync({ email: credentials.email })).error.status).toBe("INVALID_ARGUMENT");
  expect((await sync({})).result.changed).toBe(true);
  const before = (await privateRef.get()).updateTime;
  expect((await sync({})).result.changed).toBe(false);
  expect((await privateRef.get()).updateTime.isEqual(before)).toBe(true);
  await profile.collection("semestres").doc("administrativo").collection("materias").doc("orfao").set({ nome: "Teste" });
  await auth.deleteUser(user.uid);
  await poll(async () => {
    const [profileDoc, privateDoc, subject, state] = await Promise.all([
      profile.get(), privateRef.get(),
      profile.collection("semestres").doc("administrativo").collection("materias").doc("orfao").get(),
      db.collection("accountDeletions").doc(user.uid).get(),
    ]);
    return !profileDoc.exists && !privateDoc.exists && !subject.exists && !state.exists;
  });
});

test("duas recuperações simultâneas criam um único perfil para a conta Auth", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("auth-sem-perfil");
  const user = await auth.createUser(credentials);
  cleanupUids.push(user.uid);
  await page.goto("/login.html");
  await page.locator("#email").fill(credentials.email);
  await page.locator("#password").fill(credentials.password);
  await page.locator("#loginBtn").click();
  await expect(page).toHaveURL(/cadastro\.html\?completar=1/);
  const changes = await page.evaluate(async () => {
    const { auth } = await import("/firebase/auth.js");
    const { completeProfile } = await import("/js/accountProfile.js");
    const values = { nome: "Sintético", sobrenome: "Perfil", nascimento: "2000-01-01", curso: "eng_computacao" };
    return Promise.all([completeProfile(auth.currentUser, values), completeProfile(auth.currentUser, values)]);
  });
  expect(changes.filter(Boolean)).toHaveLength(1);
  await page.goto("/index.html");
  await expect(page.locator("#semestreSelect option:checked")).toHaveText(/^\d{4}\/[12]$/);
  const profile = db.collection("usuarios").doc(user.uid);
  expect((await profile.get()).data()).toMatchObject({ nome: "Sintético", mediaMinima: "5" });
  expect((await profile.collection("semestres").get()).size).toBe(1);
});
