import { NOTA_MIN, NOTA_MAX } from "./materiaForm.js";

const requiredGrades = ["ac1", "ac2", "af", "ag"];
const calendar = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "numeric",
});

export function isValidGrade(value) {
  return Number.isFinite(value) && value >= NOTA_MIN && value <= NOTA_MAX;
}

export function semesterCompletion(subjects) {
  return {
    complete: subjects.length > 0 && subjects.every(subject =>
      requiredGrades.every(grade => isValidGrade(subject[grade]))),
    calculable: subjects.some(subject =>
      requiredGrades.some(grade => isValidGrade(subject[grade]))),
  };
}

export function normalizeSemesterPeriod(value) {
  if (typeof value !== "string") return null;
  const parts = /^(\d{4})\s*[/-]\s*0?([12])$/.exec(value.trim());
  return parts ? `${parts[1]}/${parts[2]}` : null;
}

export function initialSemester(semesters) {
  let latest;
  let latestPeriod = "";
  for (const semester of semesters) {
    const period = normalizeSemesterPeriod(semester.nome);
    if (period && period > latestPeriod) {
      latest = semester;
      latestPeriod = period;
    }
  }
  return latest ?? semesters.find(semester => semester.id === "semestre-unico") ?? semesters[0];
}

export function currentSemesterPeriod(now = new Date()) {
  const parts = calendar.formatToParts(now);
  const year = parts.find(part => part.type === "year").value;
  const month = Number(parts.find(part => part.type === "month").value);
  return `${year}/${month <= 6 ? 1 : 2}`;
}

export function globalAverage(averages, currentId = null) {
  let sum = 0;
  let count = 0;
  for (const [id, data] of averages) {
    if (!isValidGrade(data.mediaGeral)) continue;
    if (data.completo !== true && !(data.completo === false && id === currentId)) continue;
    sum += data.mediaGeral;
    count++;
  }
  return count > 0 ? (sum / count).toFixed(2) : "-";
}
