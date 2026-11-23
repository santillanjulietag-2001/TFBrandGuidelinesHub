import assert from "node:assert/strict";
import test from "node:test";
import { clampAdminSidebarWidth, storedAdminSidebarWidth } from "./sidebar-width.ts";

test("the menu can grow up to 640px and never below its current width", () => {
  assert.equal(clampAdminSidebarWidth(256, 1440), 256);
  assert.equal(clampAdminSidebarWidth(480, 1440), 480);
  assert.equal(clampAdminSidebarWidth(900, 1440), 640);
  assert.equal(clampAdminSidebarWidth(100, 1440), 256);
  assert.equal(clampAdminSidebarWidth(Number.NaN, 1440), 256);
});

test("a narrow window keeps room for the page beside the menu", () => {
  assert.equal(clampAdminSidebarWidth(640, 768), 488);
});

test("a saved width stays wide, and junk falls back to the default", () => {
  assert.equal(storedAdminSidebarWidth("520"), 520);
  assert.equal(storedAdminSidebarWidth("900"), 640);
  assert.equal(storedAdminSidebarWidth("nope"), 256);
  assert.equal(storedAdminSidebarWidth(null), 256);
});
