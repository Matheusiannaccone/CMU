import { auth } from "../firebase/auth.js";
import { functions } from "../firebase/functions.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js";
import { carregarMaterias, getSemesterForSave, setSemesterSaving } from "./carregarSemestres.js";
import { operationDuration, trackEvent, trackOperationFailure } from "../firebase/analytics.js";
import { AUTHENTICATED_SUBJECT_LIMIT } from "../js/config.js";
import { MateriaValidationError, validateMateriaElement } from "../js/materiaForm.js";
import {
  askToReloadGrades, beginGradesSave, confirmGradesSave, finishGradesSave,
  setGradesFeedback, showGradesValidation
} from "../js/gradesFeedback.js";

const materiasContainer = document.getElementById("materiasContainer");
const salvarBtn = document.getElementById("salvarNotasBtn");
const saveSemesterGrades = httpsCallable(functions, "saveSemesterGrades");
const saveRequests = new WeakMap();

if (salvarBtn) salvarBtn.addEventListener("click", salvarNotas);

function prepareSubjects() {
  const elements = [...materiasContainer.querySelectorAll(".materia")];
  if (elements.length > AUTHENTICATED_SUBJECT_LIMIT) {
    throw new MateriaValidationError("Este semestre tem mais de 12 matérias. Reduza a quantidade antes de salvar.");
  }
  const occupiedIds = new Set(elements.map(element => element.dataset.materiaId));
  let nextIndex = 1;
  const subjects = elements.map((element, index) => {
    let id = element.dataset.materiaId;
    if (!id) {
      while (occupiedIds.has(`materia${nextIndex}`)) nextIndex++;
      id = `materia${nextIndex++}`;
    }
    return { id, ...validateMateriaElement(element, index + 1) };
  });
  return { elements, subjects };
}

async function salvarNotas() {
  if (salvarBtn.disabled) return;
  void trackEvent("save_grades_attempt");
  const user = auth.currentUser;
  if (!user) {
    void trackEvent("save_grades_unauthenticated");
    setGradesFeedback("info", "Entre ou crie uma conta gratuita para salvar suas notas.");
    return;
  }
  const semester = getSemesterForSave();
  if (!semester) {
    void trackEvent("save_grades_failure", { save_failure_reason: "no_semester" });
    setGradesFeedback("error", "Selecione ou crie um semestre antes de salvar suas notas.");
    return;
  }

  let confirmed = false;
  let restoreSaveFocus = false;
  try {
    const { elements, subjects } = prepareSubjects();
    const body = { semesterId: semester.id, revision: semester.revision, subjects };
    const key = JSON.stringify(body);
    const previous = saveRequests.get(semester);
    if (previous?.key === key && previous.confirmed) {
      confirmGradesSave(semester, subjects, false);
      return;
    }

    // Uma tentativa pendente substitui a confirmação anterior. Se a resposta
    // se perder, o mesmo conteúdo deve repetir a solicitação com o mesmo ID.
    const requestId = previous?.key === key ? previous.requestId : crypto.randomUUID();
    saveRequests.set(semester, { key, requestId });
    setSemesterSaving(true);
    beginGradesSave(semester);
    const startedAt = performance.now();
    const { data } = await saveSemesterGrades({ ...body, requestId });
    confirmed = true;
    semester.revision = data.revision;
    saveRequests.set(semester, { key: JSON.stringify({ ...body, revision: data.revision }), confirmed: true });
    elements.forEach((element, index) => { element.dataset.materiaId = subjects[index].id; });
    const subjectCountBand = subjects.length <= 8 ? "up_to_8" : subjects.length < AUTHENTICATED_SUBJECT_LIMIT ? "9_to_11" : "12";
    void trackEvent("save_grades", {
      save_type: data.saveType,
      duration_ms: operationDuration(startedAt),
      save_result: data.changed ? "changed" : "unchanged",
      subject_count_band: subjectCountBand
    });
    if (auth.currentUser === user) {
      document.dispatchEvent(new CustomEvent("recalcularMedias", {
        detail: { user, id: semester.id, average: data.average }
      }));
      if (getSemesterForSave() === semester) {
        confirmGradesSave(semester, subjects, data.changed);
      }
    }
  } catch (error) {
    if (!confirmed) {
      const validation = error instanceof MateriaValidationError || error.code === "functions/invalid-argument";
      const reason = error.code === "functions/failed-precondition" ? "conflict" : validation ? "validation" : "technical";
      void trackEvent("save_grades_failure", { save_failure_reason: reason });
    }
    if (auth.currentUser !== user || getSemesterForSave() !== semester) return;
    if (error.code === "functions/failed-precondition") {
      finishGradesSave();
      setGradesFeedback("error", "Notas não salvas. Recarregue o semestre atualizado em outra sessão para salvar novamente.");
      const reload = await askToReloadGrades();
      if (auth.currentUser !== user || getSemesterForSave() !== semester) return;
      if (reload) {
        try {
          await carregarMaterias(user.uid, semester.id, { preserveDraft: true, replaceEmpty: true });
        } catch {
          if (auth.currentUser === user) {
            setGradesFeedback("error", "Notas não salvas. Não foi possível recarregar as matérias. Selecione o semestre novamente para tentar.");
          }
        }
      } else {
        restoreSaveFocus = true;
      }
    } else if (error instanceof MateriaValidationError) {
      showGradesValidation(error);
    } else {
      trackOperationFailure("save_semester", error);
      setGradesFeedback("error", error.code === "functions/invalid-argument"
        ? "Notas não salvas. Revise os nomes e as notas das matérias."
        : "Não foi possível salvar suas notas. Tente novamente.");
    }
  } finally {
    setSemesterSaving(false);
    finishGradesSave();
    if (restoreSaveFocus && getSemesterForSave() === semester) salvarBtn.focus();
  }
}
