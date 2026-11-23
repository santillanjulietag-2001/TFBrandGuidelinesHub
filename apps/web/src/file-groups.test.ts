import assert from "node:assert/strict";
import test from "node:test";
import { filesForTab, tabsForFiles } from "./file-groups.ts";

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
