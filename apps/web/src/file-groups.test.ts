import assert from "node:assert/strict";
import test from "node:test";
import { ensureTypeTab, filesForTab, MAX_FILE_TABS, noteForTabName, retargetTabNote, shareTabNotes, tabsForFiles, writeTabNote } from "./file-groups.ts";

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

test("an explanation written on one tab fills every tab with the same name", () => {
  const sections = [
    { groups: [{ id: "print-a", name: "CMYK" }, { id: "screen-a", name: "RGB" }] },
    { groups: [{ id: "print-b", name: "cmyk" }, { id: "vector", name: "SVG" }] },
  ];
  writeTabNote(sections, "CMYK", "Files for print.");
  assert.equal(sections[0]?.groups[0]?.note, "Files for print.");
  assert.equal(sections[1]?.groups[0]?.note, "Files for print.");
  assert.equal(sections[0]?.groups[1]?.note, undefined);
  assert.equal(sections[1]?.groups[1]?.note, undefined);
  assert.equal(noteForTabName(sections, "cmyk"), "Files for print.");

  sections[0]?.groups.push({ id: "print-c", name: "CMYK" });
  shareTabNotes(sections);
  assert.equal(sections[0]?.groups[2]?.note, "Files for print.");

  const tabs = tabsForFiles(sections[0]?.groups);
  assert.equal(tabs.find((tab) => tab.name === "CMYK")?.note, "Files for print.");
  assert.equal(tabs[0]?.note, undefined);
});

test("renaming a tab keeps the explanation with the name it describes", () => {
  const shared = [
    { groups: [{ id: "print-a", name: "CMYK", note: "Files for print." }] },
    { groups: [{ id: "print-b", name: "CMYK", note: "Files for print." }, { id: "screen", name: "RGB", note: "Files for screens." }] },
  ];
  const renamed = shared[1]?.groups[0];
  if (!renamed) {
    throw new Error("missing tab");
  }
  renamed.name = "RGB";
  retargetTabNote(shared, renamed.id, "CMYK");
  assert.equal(renamed.note, "Files for screens.");
  assert.equal(shared[0]?.groups[0]?.note, "Files for print.");

  const only = [{ groups: [{ id: "vector", name: "SVG", note: "Vector files, they stay sharp." }] }];
  const vector = only[0]?.groups[0];
  if (!vector) {
    throw new Error("missing tab");
  }
  vector.name = "Vector";
  retargetTabNote(only, vector.id, "SVG");
  assert.equal(vector.note, "Vector files, they stay sharp.");

  const pair = [{ groups: [
    { id: "a", name: "PNG", note: "Flat images." },
    { id: "b", name: "PNG", note: "Flat images." },
  ] }];
  const moved = pair[0]?.groups[1];
  if (!moved) {
    throw new Error("missing tab");
  }
  moved.name = "JPG";
  retargetTabNote(pair, moved.id, "PNG");
  assert.equal(moved.note, undefined);
  assert.equal(pair[0]?.groups[0]?.note, "Flat images.");
});
