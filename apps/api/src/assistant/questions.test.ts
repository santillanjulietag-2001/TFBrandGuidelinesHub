import assert from "node:assert/strict";
import test from "node:test";
import { buildQuestionReport, type QuestionAsk } from "./questions.ts";

const hero = { id: "hero", question: "What is the hero colour?" };
const logo = { id: "logo", question: "Where do I download the logo?" };

test("frequent questions and typed paraphrases are counted together", () => {
  const report = buildQuestionReport(
    [
      ask("What is the hero colour?", "faq", "hero", 1),
      ask("What is the hero colour?", "faq", "hero", 2),
      ask("What's the hero color?", "typed", null, 3),
      ask("Where is the logo file?", "typed", null, 4),
      ask("Where do I download the logo?", "faq", "logo", 5),
    ],
    [hero, logo],
  );

  assert.equal(report[0]?.question, hero.question);
  assert.equal(report[0]?.count, 3);
  assert.equal(report[0]?.fromList, 2);
  assert.equal(report[0]?.typed, 1);
  assert.deepEqual(report[0]?.typedQuestions, [{ question: "What's the hero color?", count: 1 }]);
  assert.deepEqual(report.map((item) => item.question), [
    "What is the hero colour?",
    "Where do I download the logo?",
    "Where is the logo file?",
  ]);
  assert.equal(report.find((item) => item.question === "Where is the logo file?")?.typed, 1);
});

test("the same typed question in different words stays one row", () => {
  const report = buildQuestionReport(
    [
      ask("quantum submarine schedule", "typed", null, 1),
      ask("schedule of the quantum submarine", "typed", null, 2),
      ask("brand colour palette", "typed", null, 3),
    ],
    [],
  );

  assert.equal(report.length, 2);
  const submarine = report.find((item) => item.count === 2);
  assert.equal(submarine?.typed, 2);
  assert.equal(submarine?.question, "quantum submarine schedule");
  assert.deepEqual(submarine?.typedQuestions, [
    { question: "schedule of the quantum submarine", count: 1 },
    { question: "quantum submarine schedule", count: 1 },
  ]);
});

test("the same typed wording is listed once with its count", () => {
  const report = buildQuestionReport(
    [
      ask("hero color please", "typed", null, 1),
      ask("hero color please", "typed", null, 2),
    ],
    [],
  );

  assert.deepEqual(report[0]?.typedQuestions, [{ question: "hero color please", count: 2 }]);
});

test("a spanish paraphrase joins the frequent question", () => {
  const report = buildQuestionReport(
    [ask("color principal de la marca", "typed", null, 4)],
    [{ id: "color", question: "¿Cuál es el color principal?" }],
  );

  assert.equal(report.length, 1);
  assert.equal(report[0]?.question, "¿Cuál es el color principal?");
  assert.equal(report[0]?.typed, 1);
  assert.equal(report[0]?.fromList, 0);
  assert.deepEqual(report[0]?.typedQuestions, [{ question: "color principal de la marca", count: 1 }]);
});

test("asks stay visible after the frequent question is removed", () => {
  const report = buildQuestionReport(
    [
      ask("What is the hero colour?", "faq", "gone", 1),
      ask("What's the hero color?", "typed", null, 2),
    ],
    [],
  );

  assert.equal(report.length, 1);
  assert.equal(report[0]?.count, 2);
  assert.equal(report[0]?.fromList, 1);
  assert.equal(report[0]?.typed, 1);
  assert.equal(report[0]?.question, "What is the hero colour?");
  assert.deepEqual(report[0]?.typedQuestions, [{ question: "What's the hero color?", count: 1 }]);
});

test("an empty log has an empty report", () => {
  assert.deepEqual(buildQuestionReport([], [hero]), []);
});

test("only the five questions asked most are kept", () => {
  const labels = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"];
  const asks: QuestionAsk[] = [];
  for (const [index, label] of labels.entries()) {
    const times = labels.length - index;
    for (let n = 0; n < times; n += 1) {
      asks.push(ask(label + " topic " + label, "typed", null, index * 10 + n));
    }
  }

  const report = buildQuestionReport(asks, []);

  assert.deepEqual(report.map((item) => item.question), [
    "alpha topic alpha",
    "bravo topic bravo",
    "charlie topic charlie",
    "delta topic delta",
    "echo topic echo",
  ]);
});

function ask(question: string, origin: "faq" | "typed", faqId: string | null, createdAt: number): QuestionAsk {
  return { question, origin, faqId, createdAt };
}
