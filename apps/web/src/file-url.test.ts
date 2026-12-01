import assert from "node:assert/strict";
import test from "node:test";
import { inlineFileSrc, isPreviewImage, isPreviewVideo } from "./file-url.ts";

test("a new cover file gets a new preview address", () => {
  const path = "/api/library/assets/montserrat/file";
  const before = inlineFileSrc(path, { originalName: "Montserrat.png", sizeBytes: 1200 });
  const after = inlineFileSrc(path, { originalName: "Group 2293.png", sizeBytes: 3400 });

  assert.equal(before, "/api/library/assets/montserrat/file?inline=1&v=Montserrat.png%3A1200");
  assert.match(after, /Group%202293\.png/);
  assert.notEqual(before, after);
});

test("png and svg files preview even when the stored type is generic", () => {
  assert.equal(isPreviewImage("image/png", "📌 Type=Dark, 🎨 Theme=Blue.png"), true);
  assert.equal(isPreviewImage("image/svg+xml", "mark.svg"), true);
  assert.equal(isPreviewImage("image/svg+xml; charset=utf-8", "mark.svg"), true);
  assert.equal(isPreviewImage("application/octet-stream", "mark.svg"), true);
  assert.equal(isPreviewImage("text/xml", "mark.svg"), true);
  assert.equal(isPreviewImage("", "mark.png"), true);
  assert.equal(isPreviewImage("application/octet-stream", "notes.txt"), false);
  assert.equal(isPreviewImage("text/plain", "notes.txt"), false);
  assert.equal(isPreviewVideo("video/mp4", "intro.mp4"), true);
  assert.equal(isPreviewVideo("video/quicktime", "intro.mov"), true);
  assert.equal(isPreviewVideo("application/octet-stream", "intro.mov"), true);
  assert.equal(isPreviewVideo("application/octet-stream", "intro.mp4"), true);
  assert.equal(isPreviewVideo("image/png", "intro.mp4"), false);
  assert.equal(isPreviewVideo("application/octet-stream", "notes.txt"), false);
});
