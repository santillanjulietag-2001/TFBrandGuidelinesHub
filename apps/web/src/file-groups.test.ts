import assert from "node:assert/strict";
import test from "node:test";
import { ensureTypeTab, filesForTab, MAX_FILE_TABS, tabsForFiles } from "./file-groups.ts";

test("All lists every file, and a tab lists only its own", () => {
  const groups = [
    { id: "print", name: "CMYK" },
    { id: "screen", name: "RGB" },
  ];
  const files = [
    { id: "a", groupId: "print" },
    { id: "b", groupId: "screen" },
    { id: "c" },
  ];
  const tabs = tabsForFiles(groups);
  assert.deepEqual(tabs.map((tab) => tab.name), ["All", "CMYK", "RGB"]);
  assert.deepEqual(filesForTab(files, tabs, "").map((file) => file.id), ["a", "b", "c"]);
  assert.deepEqual(filesForTab(files, tabs, "screen").map((file) => file.id), ["b"]);
});

test("files added on All open a tab per type and reuse one that already exists", () => {
  const start = [{ id: "png", name: "png" }];
  const kinds = ["svg", "png", "SVG", "jpeg", "svg"];
  let groups = start;
  const assigned: Array<string | null> = [];
  let nextId = 0;
  for (const kind of kinds) {
    const placed = ensureTypeTab(groups, kind, () => "new-" + nextId++);
    groups = placed.groups;
    assigned.push(placed.groupId);
  }
  assert.deepEqual(groups.map((group) => group.name), ["png", "SVG", "JPG"]);
  assert.deepEqual(assigned, ["new-0", "png", "new-0", "new-1", "new-0"]);
});

test("a full tab list keeps files of a new type on All", () => {
  const groups = Array.from({ length: MAX_FILE_TABS }, (_, index) => ({ id: "t" + index, name: "Tab " + index }));
  const placed = ensureTypeTab(groups, "svg", () => "extra");
  assert.equal(placed.limitReached, true);
  assert.equal(placed.groupId, null);
  assert.equal(placed.groups.length, MAX_FILE_TABS);
  const reused = ensureTypeTab(groups, "tab 0", () => "extra");
  assert.equal(reused.groupId, "t0");
  assert.equal(reused.limitReached, false);
});
