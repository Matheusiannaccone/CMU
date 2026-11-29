const temas = [
  "default",
  "gold",
  "blue-tech",
  "green",
  "rose",
  "crimson",
  "midnight",
  "cyber"
];

function trackThemeEvent(eventName, parameters) {
  void import("../firebase/analytics.js")
    .then(({ trackEvent }) => trackEvent(eventName, parameters))
    .catch(() => {});
}

// aplica tema base
window.setTheme = function (tema) {
  if (!temas.includes(tema)) return;
  const anterior = document.body.getAttribute("data-theme") ?? "default";
  if (tema === "default") {
    document.body.removeAttribute("data-theme");
  } else {
    document.body.setAttribute("data-theme", tema);
  }
  localStorage.setItem("temaBase", tema);
  if (tema !== anterior) trackThemeEvent("theme_change", { theme_name: tema });
};

// alterna claro/escuro
window.toggleTheme = function () {
  const mode = document.body.classList.toggle("dark-mode") ? "dark" : "light";
  localStorage.setItem("modoTema", mode);
  trackThemeEvent("theme_mode_change", { mode });
};
