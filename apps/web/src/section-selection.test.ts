import assert from "node:assert/strict";
import test from "node:test";
import { moveSectionBlock, sectionInsertIndex, selectSections, type SectionSelection } from "./section-selection.ts";

const empty: SectionSelection = { categoryId: "", ids: [], anchorId: "" };
const order = ["a", "b", "c", "d", "e"];

test("checkbox clicks add and remove subcategories in list order", () => {
  const first = selectSections(empty, "colour", "b", order, false);
  const both = selectSections(first, "colour", "d", order, false);
  assert.deepEqual(both.ids, ["b", "d"]);
  const remaining = selectSections(both, "colour", "b", order, false);
  assert.deepEqual(remaining, { categoryId: "colour", ids: ["d"], anchorId: "b" });
  const none = selectSections(remaining, "colour", "d", order, false);
  assert.deepEqual(none, { categoryId: "", ids: [], anchorId: "d" });
});

test("a click in another folder replaces the selection", () => {
  const selected = selectSections(empty, "colour", "a", order, false);
  const next = selectSections(selected, "type", "e", order, false);
  assert.deepEqual(next, { categoryId: "type", ids: ["e"], anchorId: "e" });
});

test("shift selects the range from the anchor and keeps that anchor", () => {
  const anchor = selectSections(empty, "colour", "b", order, false);
  const down = selectSections(anchor, "colour", "e", order, true);
  assert.deepEqual(down, { categoryId: "colour", ids: ["b", "c", "d", "e"], anchorId: "b" });
  const up = selectSections(down, "colour", "a", order, true);
  assert.deepEqual(up, { categoryId: "colour", ids: ["a", "b"], anchorId: "b" });
});

test("a block of subcategories moves together and keeps its order", () => {
  assert.deepEqual(moveSectionBlock(order, ["b", "d"], "a", "before"), ["b", "d", "a", "c", "e"]);
  assert.deepEqual(moveSectionBlock(order, ["b", "d"], "c", "after"), ["a", "c", "b", "d", "e"]);
  assert.deepEqual(moveSectionBlock(order, ["e"], "b", "before"), ["a", "e", "b", "c", "d"]);
  assert.equal(moveSectionBlock(order, ["b", "d"], "d", "after"), null);
  assert.equal(moveSectionBlock(order, [], "a", "before"), null);
});

test("a subcategory from another page gets an insert index", () => {
  assert.equal(sectionInsertIndex(["a", "b", "c"], ["x"], "b", "before"), 1);
  assert.equal(sectionInsertIndex(["a", "b", "c"], ["x", "y"], "c", "after"), 3);
  assert.equal(sectionInsertIndex(["a", "b"], ["x"], "a", "after"), 1);
  assert.equal(sectionInsertIndex(["a"], ["a"], "a", "before"), null);
  assert.equal(sectionInsertIndex(["a"], ["x"], "missing", "before"), null);
});
