const { expect, test } = require("./fixtures");
const {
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

async function seedLegacySemester(uid) {
  const userRef = db.collection("usuarios").doc(uid);
  await userRef.update({ semestreUnicoId: "semestre-unico" });
  await userRef.collection("semestres").doc("semestre-unico").set({ nome: "Semestre atual" });
}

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

async function expectInvalidSave(page, user, expectedMessage) {
  await clickAndAcceptAlert(page, "#salvarNotasBtn", expectedMessage);

  const subjects = db.collection("usuarios").doc(user.uid)
    .collection("semestres").doc("semestre-unico").collection("materias");
  expect((await subjects.get()).empty).toBe(true);
}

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
  await clickAndAcceptAlert(
    page,
    "#salvarNotasBtn",
    "Notas e média geral salvas com sucesso."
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
  await clickAndAcceptAlert(
    page,
    "#salvarNotasBtn",
    "Notas e média geral salvas com sucesso."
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
  await clickAndAcceptAlert(
    page,
    "#salvarNotasBtn",
    "Notas e média geral salvas com sucesso."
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
  await clickAndAcceptAlert(page, "#salvarNotasBtn", "Notas e média geral salvas com sucesso.");

  await page.locator("#removerMateriaBtn").click();
  await clickAndAcceptAlert(page, "#salvarNotasBtn", "Notas e média geral salvas com sucesso.");

  const materiasRef = db.collection("usuarios").doc(user.uid)
    .collection("semestres").doc("semestre-unico").collection("materias");
  expect((await materiasRef.get()).size).toBe(1);
  expect((await materiasRef.doc("materia2").get()).exists).toBe(false);

  await page.reload();
  await expect(page.locator("#materiasContainer .materia")).toHaveCount(1);
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Mantida");
});

test("altera o email e sincroniza usuarios_priv", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("email-antigo");
  const nextCredentials = uniqueCredentials("email-novo");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  await db.collection("usuarios_priv").doc(user.uid).set({ email: credentials.email });

  await login(page, credentials.email, credentials.password);
  await page.goto("/usuario.html");

  const dialogMessages = [];
  page.on("dialog", async dialog => {
    dialogMessages.push(dialog.message());
    await dialog.accept(dialog.type() === "prompt" ? nextCredentials.email : undefined);
  });

  await page.locator("#alterarEmailBtn").click();
  await page.locator("#senhaAtual").fill(credentials.password);
  await page.locator("#confirmarReauthBtn").click();

  await poll(async () => {
    const authUser = await auth.getUser(user.uid);
    const privateData = await db.collection("usuarios_priv").doc(user.uid).get();
    return authUser.email === nextCredentials.email &&
      privateData.data()?.email === nextCredentials.email;
  });
  await expect.poll(() => dialogMessages.includes("Email atualizado com sucesso!"))
    .toBe(true);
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
  await page.locator('[name="materia1_nota1"]').fill("8");
  await page.locator('[name="materia1_nota2"]').fill("7");
  await page.locator('[name="materia1_nota4"]').fill("9");
  await page.locator("#calcularAFBtn").click();

  await expect(page.locator('[name="materia1_afNecessaria"]')).toHaveValue("1.78");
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
  await clickAndAcceptAlert(page, "#salvarNotasBtn", "Notas e média geral salvas com sucesso.");
  const second = await addSemester(page, "2024/2");
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("");
  await expect(page.locator('[name="materia1_nota1"]')).toHaveValue("");
  await fillMateria(page, 1, { nome: "Física", ac1: "4" });
  await clickAndAcceptAlert(page, "#salvarNotasBtn", "Notas e média geral salvas com sucesso.");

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
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Cálculo");
  await page.locator("#logoutBtn").click();
  await expect(select).toBeVisible();
  await expect(select.locator("option")).toHaveText(["Selecione o semestre"]);
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("");
  await login(page, credentials.email, credentials.password);
  await select.selectOption(second);
  await expect(page.locator('[name="materia1_nome"]')).toHaveValue("Física");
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
  await clickAndAcceptAlert(page, "#salvarNotasBtn", "Selecione ou crie um semestre antes de salvar suas notas.");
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
  await clickAndAcceptAlert(page, "#salvarNotasBtn", "Notas e média geral salvas com sucesso.");
  expect((await semesters.doc(id).collection("materias").doc("materia1").get()).data())
    .toMatchObject({ nome: "Rascunho", ac1: 7 });
});

test("duas abas criam apenas um primeiro semestre e recargas reutilizam o ID", async ({ page, context, cleanupUids }) => {
  const credentials = uniqueCredentials("primeiro-concorrente");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  const semesters = db.collection("usuarios").doc(user.uid).collection("semestres");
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
  await clickAndAcceptAlert(page, "#salvarNotasBtn", "Notas e média geral salvas com sucesso.");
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
    expect((await semesters.doc(id).get()).data()).toEqual(data);
  }
});

test("aceita o 20º semestre e recusa o 21º pela interface e pela Function", async ({ page, cleanupUids }) => {
  const credentials = uniqueCredentials("limite-semestres");
  const user = await createUser(credentials);
  cleanupUids.push(user.uid);
  const semesters = db.collection("usuarios").doc(user.uid).collection("semestres");
  const batch = db.batch();
  for (let i = 1; i <= 18; i++) batch.set(semesters.doc("legado-" + i), { nome: "Legado " + i });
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
  await semesters.doc("outro-periodo").set({ nome: "Outro período" });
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

  const savedMessage = "Notas e média geral salvas com sucesso.";
  await clickAndAcceptAlert(page, "#salvarNotasBtn", savedMessage);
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
  await clickAndAcceptAlert(page, "#salvarNotasBtn", "A nota AC1 da Matéria 10 deve ser um número entre 0 e 10.");
  expect((await subjects.doc("materia10").get()).data()?.ac1).toBe(2);
  await page.locator('[name="materia10_nota1"]').fill("9");
  await page.locator("#removerMateriaBtn").click();
  await clickAndAcceptAlert(page, "#salvarNotasBtn", savedMessage);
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
