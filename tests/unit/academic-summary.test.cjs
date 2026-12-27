const assert = require("node:assert/strict");
const test = require("node:test");
const { currentSemesterPeriod, globalAverage, semesterCompletion } = require("../../public/js/academicSummary.js");

const complete = { ac1: 0, ac2: 8, af: 7, ag: 9 };

test("completion requires every mandatory grade in every subject, including valid zeros", () => {
  assert.deepEqual(semesterCompletion([]), { complete: false, calculable: false });
  assert.deepEqual(semesterCompletion([{ as: 10 }]), { complete: false, calculable: false });
  assert.deepEqual(semesterCompletion([{ ac1: 0 }]), { complete: false, calculable: true });
  assert.deepEqual(semesterCompletion([complete]), { complete: true, calculable: true });
  assert.deepEqual(semesterCompletion([complete, { ...complete, ag: 0, as: null }]), {
    complete: true, calculable: true,
  });
  for (const ag of [null, "", "9", NaN, Infinity, -1, 11]) {
    assert.deepEqual(semesterCompletion([complete, { ...complete, ag }]), {
      complete: false, calculable: true,
    });
  }
});

test("only complete averages and at most the identified current partial have equal weight", () => {
  const averages = new Map([
    ["zero", { mediaGeral: 0, completo: true }],
    ["complete", { mediaGeral: 8, completo: true }],
    ["current", { mediaGeral: 7, completo: false }],
    ["old-partial", { mediaGeral: 10, completo: false }],
    ["unchecked", { mediaGeral: 9, completo: null }],
    ["invalid", { mediaGeral: "", completo: true }],
  ]);
  assert.equal(globalAverage(averages), "4.00");
  assert.equal(globalAverage(averages, "current"), "5.00");
  assert.equal(globalAverage(averages, "complete"), "4.00");
  assert.equal(globalAverage(averages, "unchecked"), "4.00");
  assert.equal(globalAverage(new Map([["current", averages.get("current")]])), "-");
  assert.equal(globalAverage(new Map([["current", averages.get("current")]]), "current"), "7.00");
  assert.equal(globalAverage(new Map([["zero", averages.get("zero")]])), "0.00");
});

test("the academic period changes at midnight in São Paulo", () => {
  for (const [time, period] of [
    ["2027-07-01T02:59:59Z", "2027/1"],
    ["2027-07-01T03:00:00Z", "2027/2"],
    ["2028-01-01T02:59:59Z", "2027/2"],
    ["2028-01-01T03:00:00Z", "2028/1"],
  ]) {
    assert.equal(currentSemesterPeriod(new Date(time)), period);
  }
});
