import { test } from "node:test";
import assert from "node:assert/strict";

import * as h from "../site/js/heuristics.js";
import { analyze } from "../site/js/scoring.js";
import { AI_POST, HUMAN_POST } from "./fixtures.js";

const quotes = (findings) => findings.map((f) => f.quote);

for (const [text, phrase] of [
  ["Here\u2019s the thing: nobody reads docs.", "Here\u2019s the thing"],
  ["Honestly, let that sink in.", "let that sink in"],
  ["Unpopular opinion: meetings are fine.", "Unpopular opinion"],
  ["In today's fast-paced world, speed wins.", "In today's fast-paced world"],
]) {
  test(`hook phrase: ${phrase}`, () => {
    assert.deepEqual(quotes(h.detectPhrases(text).filter((f) => f.detector === "hook_phrase")), [phrase]);
  });
}

test("buzzwords are whole words only", () => {
  assert.deepEqual(quotes(h.detectPhrases("We leveraged a robust stack. Robustness tests ran.")), [
    "leveraged",
    "robust",
  ]);
});

for (const text of [
  "It's not a bug, it's a feature.",
  "This isn't luck. It's preparation.",
  "Leadership isn't about titles. It's about trust.",
  "We need not just speed, but direction.",
]) {
  test(`not X but Y: ${text}`, () => assert.equal(h.detectNotXButY(text).length, 1));
}

test("not X but Y ignores plain negation", () => {
  assert.deepEqual(h.detectNotXButY("It's not working on my machine yet."), []);
});

test("tricolon fragments", () => {
  const text = "We shipped the model.\nFluent, specific, wrong.\nFast. Cheap. Reliable.";
  assert.deepEqual(quotes(h.detectTricolon(text)), ["Fluent, specific, wrong.", "Fast. Cheap. Reliable."]);
});

test("tricolon ignores a long list sentence", () => {
  assert.deepEqual(h.detectTricolon("We bought milk, eggs from the farm down the road, and bread."), []);
});

test("rhetorical reveal needs an answer after it", () => {
  assert.deepEqual(quotes(h.detectRhetoricalQuestions("We tried it. The result? Chaos.")), ["The result?"]);
  assert.deepEqual(h.detectRhetoricalQuestions("We tried it, any ideas why it failed?"), []);
  assert.deepEqual(h.detectRhetoricalQuestions("Ship it.\nWhat's your take? \u{1F447}\n#ai #tech"), []);
});

test("hook is not double counted as a reveal", () => {
  const found = h.runAll("Unpopular opinion: standups are useful.\nAgree? Tell me below.");
  assert.deepEqual(found.map((f) => [f.detector, f.quote]), [
    ["hook_phrase", "Unpopular opinion"],
    ["hook_phrase", "Agree?"],
  ]);
});

test("colon reveal", () => {
  const found = h.detectColonReveal("Most teams skip it.\nThe test is cheap: run it twice.\nNote: see link.");
  assert.deepEqual(quotes(found), ["The test is cheap:"]);
});

test("emoji bullets", () => {
  const text = "Tips:\n\u{1F680} Ship fast\n\u2705 Test often\nplain line";
  assert.deepEqual(quotes(h.detectDecorativeEmoji(text)), ["\u{1F680}", "\u2705"]);
});

test("AI-styled post scores higher than a human post", () => {
  const ai = analyze(AI_POST);
  const human = analyze(HUMAN_POST);
  assert.ok(ai.score >= 65, `AI score ${ai.score}`);
  assert.equal(ai.verdict, "Likely AI-styled");
  assert.ok(human.score < 35, `human score ${human.score}`);
  assert.equal(human.verdict, "Likely human-styled");
  const expected = ["hook_phrase", "not_x_but_y", "tricolon", "rhetorical_hook", "colon_reveal", "emoji_bullet"];
  const detected = new Set(ai.findings.map((f) => f.detector));
  for (const d of expected) assert.ok(detected.has(d), `missing ${d}`);
  assert.deepEqual(human.findings, []);
});

test("every detector that fires has a plain-language explanation", async () => {
  const { SIGNAL_INFO } = await import("../site/js/explanations.js");
  const { AI_POST_2 } = await import("./fixtures.js");
  const text = `${AI_POST}\n\n${AI_POST_2}\n\nA — B — C. 🚀 one 💡 two 👇 three`;
  const detectors = new Set(h.runAll(text).map((f) => f.detector));
  assert.ok(detectors.size >= 10, `only ${detectors.size} detectors fired`);
  for (const d of detectors) assert.ok(SIGNAL_INFO[d]?.meaning, `no explanation for ${d}`);
});
