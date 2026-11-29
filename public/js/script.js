// Comportamentos compartilhados pelos cabeçalhos do site.
export let pendingLogout = null;

async function initializeGlobalUI() {
  const header = document.querySelector(".barra-superior");
  const loginLink = header?.querySelector("#loginBtn");
  const signupLink = header?.querySelector("#signupBtn");
  const logoutBtn = header?.querySelector("#logoutBtn");

  // Formulários e página 404 não possuem controles de autenticação no cabeçalho.
  if (!loginLink && !signupLink && !logoutBtn) return;

  const [{ auth }, { onAuthStateChanged, signOut }] = await Promise.all([
    import("../firebase/auth.js"),
    import("https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js")
  ]);

  if (loginLink || signupLink) {
    onAuthStateChanged(auth, user => {
      if (loginLink) loginLink.hidden = Boolean(user);
      if (logoutBtn) logoutBtn.hidden = !user;

      if (signupLink) {
        signupLink.textContent = user ? "Usuário" : "Cadastrar";
        signupLink.href = user ? "usuario.html" : "cadastro.html";
      }
    });
  }

  logoutBtn?.addEventListener("click", () => {
    if (pendingLogout || !auth.currentUser) return;
    pendingLogout = Promise.resolve().then(async () => {
      let eventName;
      try {
        await signOut(auth);
        eventName = "logout";
      } catch (error) {
        console.error("Erro ao sair da conta:", error);
        eventName = "logout_failure";
      }
      try {
        const { trackEvent } = await import("../firebase/analytics.js");
        await trackEvent(eventName);
      } catch {
        // Analytics não deve impedir a saída da conta.
      }
    }).finally(() => { pendingLogout = null; });
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeGlobalUI, { once: true });
} else {
  initializeGlobalUI();
}
