import assert from "node:assert/strict";
import test from "node:test";
import { pictureDisplaySize, pictureFrameClass, pictureSizeLabel } from "./picture-size.ts";

test("a picture without a chosen size stays large", () => {
  assert.equal(pictureDisplaySize(undefined), "large");
  assert.equal(pictureDisplaySize("wide"), "large");
  assert.equal(pictureSizeLabel(undefined), "Large");
});

test("the three display sizes keep different widths", () => {
  assert.equal(pictureDisplaySize("small"), "small");
  assert.equal(pictureDisplaySize("medium"), "medium");
  assert.match(pictureFrameClass("small"), /w-40/);
  assert.match(pictureFrameClass("medium"), /w-80/);
  assert.match(pictureFrameClass("large"), /50%/);
  assert.notEqual(pictureFrameClass("small"), pictureFrameClass("medium"));
  assert.notEqual(pictureFrameClass("medium"), pictureFrameClass("large"));
});
