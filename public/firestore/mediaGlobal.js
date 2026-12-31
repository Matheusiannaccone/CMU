// firestore/mediaGlobal.js
import { auth } from "../firebase/auth.js";
import { db } from "../firebase/firestore.js";
import { collection, getDocsFromServer } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";
import { currentSemesterPeriod, globalAverage, isValidGrade, normalizeSemesterPeriod, semesterCompletion } from "../js/academicSummary.js";
import { createGlobalAverageMenu } from "../js/globalAverageMenu.js";
import { trackEvent } from "../firebase/analytics.js";

const result = document.getElementById("mediaGlobal");
const status = document.getElementById("globalAverageStatus");
let session = null;
let periodTimer;
let notifyGuest;
const mode = createGlobalAverageMenu(changed => {
  if (!session || !isActive(session)) return;
  render(session);
  if (changed) {
    void trackEvent("global_average_mode_changed", {
      mode: mode.value === "include-current" ? "include_current" : "complete_only"
    });
  }
}, () => {
  if (session && isActive(session)) return true;
  notifyGuest?.();
  return false;
});

function isActive(state) {
  return session === state && auth.currentUser === state.user;
}

export function startGlobalAverage(user, onGuestAttempt) {
  clearInterval(periodTimer);
  notifyGuest = onGuestAttempt;
  session = user ? {
    user,
    semesters: null,
    averages: new Map(),
    observed: new Map(),
    saved: new Set(),
    checking: new Set(),
    failed: new Set(),
    period: currentSemesterPeriod(),
    loadStarted: false,
    loadFinished: false,
    loadError: false,
    listError: false,
  } : null;
  mode.reset(Boolean(user));
  result.textContent = "-";
  status.textContent = "";
  status.hidden = true;
  if (!session) return;
  render(session);
  periodTimer = setInterval(refreshPeriod, 60_000);
}

export function setGlobalSemesters(uid, semesters) {
  const state = session;
  if (!state || state.user.uid !== uid || !isActive(state)) return;
  state.listError = semesters === null;
  if (semesters) {
    state.semesters = new Map(semesters.map(({ id, nome }) => [id, nome]));
    if (!state.loadStarted) {
      if (semesters.length > 0) void loadAverages(state);
      else {
        state.loadStarted = true;
        state.loadFinished = true;
      }
    }
  }
  render(state);
}

export function rememberLoadedSubjects(uid, id, subjects) {
  const state = session;
  if (!state || state.user.uid !== uid || !isActive(state)) return;
  const completion = semesterCompletion(subjects);
  state.observed.set(id, completion);
  const entry = state.averages.get(id);
  if (entry?.completo === null) {
    applyLegacyCompletion(state, id, completion);
    render(state);
  }
}

async function loadAverages(state) {
  state.loadStarted = true;
  const { uid } = state.user;
  try {
    const snapshot = await getDocsFromServer(collection(db, "usuarios", uid, "medias"));
    if (!isActive(state)) return;
    for (const doc of snapshot.docs) {
      if (state.saved.has(doc.id) || !normalizeSemesterPeriod(state.semesters.get(doc.id))) continue;
      const data = doc.data();
      if (!isValidGrade(data.mediaGeral)) continue;

      const entry = {
        mediaGeral: data.mediaGeral,
        completo: typeof data.completo === "boolean" ? data.completo : null,
      };
      state.averages.set(doc.id, entry);
      if (entry.completo === null) {
        const observed = state.observed.get(doc.id);
        if (observed) applyLegacyCompletion(state, doc.id, observed);
        else void checkLegacySemester(state, doc.id, entry);
      }
    }
  } catch (error) {
    if (!isActive(state)) return;
    console.error("Erro ao carregar médias semestrais:", error);
    state.loadError = true;
  } finally {
    if (isActive(state)) {
      state.saved.clear();
      state.loadFinished = true;
      render(state);
    }
  }
}

function applyLegacyCompletion(state, id, completion) {
  const entry = state.averages.get(id);
  state.failed.delete(id);
  state.checking.delete(id);
  if (completion.calculable) state.averages.set(id, { ...entry, completo: completion.complete });
  else state.averages.delete(id);
}

async function checkLegacySemester(state, id, entry) {
  state.checking.add(id);
  try {
    const ref = collection(db, "usuarios", state.user.uid, "semestres", id, "materias");
    const snapshot = await getDocsFromServer(ref);
    if (!isActive(state) || state.averages.get(id) !== entry) return;

    applyLegacyCompletion(state, id, semesterCompletion(snapshot.docs.map(doc => doc.data())));
  } catch (error) {
    if (!isActive(state) || state.averages.get(id) !== entry) return;
    console.error("Erro ao verificar semestre legado:", error);
    state.checking.delete(id);
    state.failed.add(id);
  } finally {
    if (isActive(state)) render(state);
  }
}

function render(state) {
  if (!isActive(state)) return;
  state.period = currentSemesterPeriod();
  const names = state.semesters ?? new Map();
  const matches = [...names].filter(([, name]) => normalizeSemesterPeriod(name) === state.period);
  const includeCurrent = mode.value === "include-current";
  const currentId = includeCurrent && matches.length === 1 ? matches[0][0] : null;
  const averages = [...state.averages].filter(([id]) => normalizeSemesterPeriod(names.get(id)));
  result.textContent = globalAverage(averages, currentId);

  let message = "";
  if (state.listError || state.loadError) message = "Não foi possível carregar todos os dados para a média global.";
  else if (!state.loadFinished || state.checking.size > 0) message = "Verificando semestres salvos…";
  else if (state.failed.size > 0) message = "Alguns semestres antigos não puderam ser verificados.";
  else if (includeCurrent && matches.length > 1) {
    message = "Há mais de um semestre com o período atual. Nenhuma média parcial desse período foi incluída.";
  }
  if (status.textContent !== message) status.textContent = message;
  status.hidden = !message;
}

function refreshPeriod() {
  if (session && session.period !== currentSemesterPeriod()) render(session);
}

document.addEventListener("visibilitychange", refreshPeriod);

document.addEventListener("recalcularMedias", ({ detail }) => {
  const state = session;
  if (!state || detail?.user !== state.user || !isActive(state)) return;
  const { id, average } = detail;
  if (!state.loadFinished) state.saved.add(id);
  state.checking.delete(id);
  state.failed.delete(id);
  if (average) state.averages.set(id, average);
  else state.averages.delete(id);
  render(state);
});
