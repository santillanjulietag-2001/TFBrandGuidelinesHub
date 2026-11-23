import assert from "node:assert/strict";
import test from "node:test";
import { placeSectionDrop, releaseSection, reorderWithinLevel, sectionRows } from "@tfhub/shared";

function names(ids: string[]) {
  return ids.map((id) => ({ id }));
}

test("flower shape and aspiral shape become subtitles of singular shape", () => {
  const page = names(["construct", "singular", "flower", "aspiral", "radiating"]);
  const placed = placeSectionDrop(page, ["flower", "aspiral"], "singular", "inside");
  assert.ok(placed);
  assert.deepEqual(placed?.map((section) => section.id), ["construct", "singular", "flower", "aspiral", "radiating"]);
  assert.equal(placed?.find((section) => section.id === "flower")?.parentId, "singular");
  assert.equal(placed?.find((section) => section.id === "aspiral")?.parentId, "singular");
  assert.equal(placed?.find((section) => section.id === "singular")?.parentId, undefined);
  assert.deepEqual(
    sectionRows(placed ?? []).map((row) => [row.section.id, row.depth]),
    [
      ["construct", 0],
      ["singular", 0],
      ["flower", 1],
      ["aspiral", 1],
      ["radiating", 0],
    ],
  );
});

test("a subtitle dropped ahead of another subcategory becomes a subcategory again", () => {
  const page = [
    { id: "singular" },
    { id: "flower", parentId: "singular" },
    { id: "radiating" },
  ];
  const placed = placeSectionDrop(page, ["flower"], "radiating", "before");
  assert.deepEqual(placed?.map((section) => [section.id, section.parentId ?? ""]), [
    ["singular", ""],
    ["flower", ""],
    ["radiating", ""],
  ]);
});

test("a subcategory that already has a subtitle cannot be nested", () => {
  const page = [
    { id: "singular" },
    { id: "flower", parentId: "singular" },
    { id: "radiating" },
  ];
  assert.equal(placeSectionDrop(page, ["singular"], "radiating", "inside"), null);
});

test("reordering a subcategory keeps its subtitles underneath", () => {
  const page = [
    { id: "construct" },
    { id: "singular" },
    { id: "flower", parentId: "singular" },
    { id: "radiating" },
  ];
  const placed = reorderWithinLevel(page, "singular", "construct");
  assert.deepEqual(placed?.map((section) => [section.id, section.parentId ?? ""]), [
    ["singular", ""],
    ["flower", "singular"],
    ["construct", ""],
    ["radiating", ""],
  ]);
});

test("releasing a subtitle puts it back after that subcategory", () => {
  const page = [
    { id: "singular" },
    { id: "flower", parentId: "singular" },
    { id: "aspiral", parentId: "singular" },
    { id: "radiating" },
  ];
  const placed = releaseSection(page, "flower");
  assert.deepEqual(placed?.map((section) => [section.id, section.parentId ?? ""]), [
    ["singular", ""],
    ["aspiral", "singular"],
    ["flower", ""],
    ["radiating", ""],
  ]);
});
