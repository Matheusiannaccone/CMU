import { academicSnapshot, displayedAcademicSnapshot } from "./materiaForm.js";

const container = document.getElementById("materiasContainer");
const indicator = document.getElementById("gradesStatus");
const feedback = document.getElementById("gradesFeedback");
const conflict = document.getElementById("gradesConflict");
let active;
let baseline;
let saving;
let fieldError;

function show(element, state, message) {
  if (element.dataset.state === state && element.textContent === message) return;
  element.dataset.state = state;
  element.textContent = message;
}

export function setGradesFeedback(state = "", message = "") {
  show(feedback, state, message);
}

function renderStatus() {
  if (!active) show(indicator, "", "");
  else if (saving === active) show(indicator, "saving", "Salvando...");
  else if (displayedAcademicSnapshot(container) === baseline) {
    show(indicator, "saved", "Todas as alterações salvas");
  } else show(indicator, "pending", "Alterações não salvas");
}

function clearFieldError() {
  if (!fieldError) return;
  const { input, message } = fieldError;
  input.removeAttribute("aria-invalid");
  input.removeAttribute("aria-describedby");
  message.remove();
  fieldError = null;
}

export function showGradesValidation(error) {
  clearFieldError();
  if (!error.input) {
    setGradesFeedback("error", `Notas não salvas. ${error.message}`);
    return;
  }
  setGradesFeedback("error", "Notas não salvas. Revise o campo indicado.");
  const message = document.createElement("p");
  message.id = "gradeFieldError";
  message.className = "grades-field-error";
  message.textContent = error.message;
  error.input.parentElement.after(message);
  error.input.setAttribute("aria-invalid", "true");
  error.input.setAttribute("aria-describedby", message.id);
  fieldError = { input: error.input, isValid: error.isValid, message };
  error.input.focus();
}

export function updateGradesStatus(input) {
  if (fieldError && (!container.contains(fieldError.input) ||
      (input === fieldError.input && fieldError.isValid()))) {
    clearFieldError();
  }
  renderStatus();
}

export function setGradesContext(semester, hasSavedSubjects = false) {
  active = semester;
  // The empty semester is displayed as one blank row, ready for editing.
  baseline = hasSavedSubjects ? displayedAcademicSnapshot(container) : academicSnapshot([{}]);
  clearFieldError();
  setGradesFeedback();
  if (conflict.open) conflict.close("keep");
  renderStatus();
}

export function beginGradesSave(semester) {
  clearFieldError();
  setGradesFeedback();
  saving = semester;
  renderStatus();
}

export function finishGradesSave() {
  saving = null;
  renderStatus();
}

export function confirmGradesSave(semester, subjects, changed) {
  if (active !== semester) return;
  baseline = academicSnapshot(subjects);
  setGradesFeedback(changed ? "saved" : "info",
    changed ? "Notas salvas com sucesso!" : "Suas notas já estão atualizadas.");
}

export function askToReloadGrades() {
  conflict.returnValue = "keep";
  conflict.showModal();
  return new Promise(resolve => {
    conflict.addEventListener("close", () => resolve(conflict.returnValue === "reload"), { once: true });
  });
}
