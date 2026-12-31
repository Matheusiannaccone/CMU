import { currentSemesterPeriod, normalizeSemesterPeriod } from "./academicSummary.js";
import { migrateLegacySemester } from "../firestore/carregarSemestres.js";
import { trackEvent } from "../firebase/analytics.js";

const element = id => document.getElementById(id);
const dialog = element("legacySemesterDialog");
const title = element("legacySemesterTitle");
const identify = element("legacyIdentifyPanel");
const warning = element("legacyWarningPanel");
const period = element("legacyPeriod");
const error = element("legacySemesterError");
const confirmPeriod = element("confirmLegacyPeriod");
const askDefer = element("askLegacyDefer");
const goBack = element("returnLegacyIdentify");
const confirmDefer = element("confirmLegacyDefer");
let flow;

export function closeLegacyDialog() {
  flow = null;
  dialog.close();
}

function showWarning(show) {
  title.textContent = show ? "Atenção!" : "Seu histórico acadêmico evoluiu!";
  identify.hidden = show;
  warning.hidden = !show;
  error.hidden = true;
  (show ? goBack : period).focus();
}

function setBusy(busy) {
  for (const control of [period, askDefer, goBack, confirmDefer]) control.disabled = busy;
  confirmPeriod.disabled = busy || !period.value;
}

export function openLegacyDialog(semester, semesters, source, onComplete) {
  if (flow) return;
  const taken = new Set(semesters.map(item => normalizeSemesterPeriod(item.nome)));
  const current = currentSemesterPeriod();
  const year = Number(current.slice(0, 4));
  const timestamp = semester.createdAt;
  const suggestion = Number.isFinite(timestamp?.getTime()) ? currentSemesterPeriod(timestamp) : null;
  period.replaceChildren(new Option("Selecione o período", ""));
  for (let y = year; y >= year - 10; y--) {
    for (const half of [2, 1]) {
      const value = `${y}/${half}`;
      if (value > current) continue;
      const option = new Option(value, value);
      option.disabled = taken.has(value);
      period.add(option);
      if (value === suggestion && !option.disabled) period.value = value;
    }
  }
  flow = { semester, source, onComplete, busy: false };
  showWarning(false);
  setBusy(false);
  dialog.showModal();
  period.focus();
  void trackEvent("legacy_semester_prompt_view");
}

dialog.addEventListener("cancel", event => event.preventDefault());
period.addEventListener("change", () => setBusy(Boolean(flow?.busy)));
askDefer.addEventListener("click", () => {
  if (!flow || flow.busy) return;
  showWarning(true);
  if (!flow.warningShown) {
    flow.warningShown = true;
    void trackEvent("legacy_semester_warning_view");
  }
});
goBack.addEventListener("click", () => {
  if (!flow || flow.busy) return;
  if (flow.source === "initial_prompt") flow.source = "warning_return";
  showWarning(false);
});

async function submit(action) {
  const state = flow;
  if (!state || state.busy) return;
  const value = period.value;
  if (action === "identify" && (!value || period.selectedOptions[0]?.disabled)) return;
  state.busy = true;
  setBusy(true);
  error.hidden = true;
  if (action === "identify") void trackEvent("legacy_semester_identify_attempt");
  let data;
  try {
    data = await migrateLegacySemester({
      semesterId: state.semester.id, action, ...(action === "identify" ? { period: value } : {})
    });
  } catch (failure) {
    if (flow !== state) return;
    state.busy = false;
    setBusy(false);
    error.textContent = {
      "functions/already-exists": "Este período já foi cadastrado. Selecione outro.",
      "functions/invalid-argument": "Este período não está disponível. Selecione outro.",
      "functions/failed-precondition": "O semestre foi alterado. Atualize a página para carregar os dados atuais."
    }[failure.code] ?? "Não foi possível concluir agora. Tente novamente.";
    error.hidden = false;
    return;
  }
  if (flow !== state) return;
  closeLegacyDialog();
  if (data.changed) {
    if (data.deferred) void trackEvent("legacy_semester_deferred");
    else void trackEvent("legacy_semester_identified", { migration_source: state.source });
  }
  state.onComplete(data);
}

confirmPeriod.addEventListener("click", () => void submit("identify"));
confirmDefer.addEventListener("click", () => void submit("defer"));
