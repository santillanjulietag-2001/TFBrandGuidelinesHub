import assert from "node:assert/strict";
import test from "node:test";
import { guidanceLabel, hasGuidanceRule } from "./rich-text.ts";

test("a do or don't line is marked and keeps its wording", () => {
  assert.equal(guidanceLabel("Do not stretch a logo."), "Do not stretch a logo.");
  assert.equal(guidanceLabel("Don’t lead with complementary colours."), "Don’t lead with complementary colours.");
  assert.equal(guidanceLabel("Don't use gradients."), "Don't use gradients.");
  assert.equal(guidanceLabel("Don´t create new colours."), "Don´t create new colours.");
  assert.equal(guidanceLabel("Dont use mid-tones as a background."), "Dont use mid-tones as a background.");
  assert.equal(guidanceLabel("Do keep the clear space."), "Do keep the clear space.");
  assert.equal(guidanceLabel("❌ Do not rotate a logo."), "Do not rotate a logo.");
});

test("prose that only mentions a rule stays plain", () => {
  assert.equal(guidanceLabel("Percentages do not take a minus sign."), null);
  assert.equal(
    guidanceLabel("Don’t take it too seriously. Playful words can make the culture feel fun."),
    null,
  );
  assert.equal(guidanceLabel("Follow this guide so the typefaces are displayed properly."), null);
});

test("saved don't paragraphs are eligible for the mark", () => {
  const saved = "<p>Don’t lead with complementary colours in hero brand moments.</p><p>Don’t use gradients.</p>";
  assert.equal(hasGuidanceRule(saved), true);
  assert.equal(hasGuidanceRule("<p>Don&rsquo;t use gradients.</p>"), true);
  assert.equal(hasGuidanceRule("<p>Do keep the primary lock-up.</p>"), true);
  assert.equal(hasGuidanceRule("<p>Percentages do not take a minus sign.</p>"), false);
});
