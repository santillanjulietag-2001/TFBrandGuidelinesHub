import assert from "node:assert/strict";
import test from "node:test";
import { pictureDropSlot, placePicture, type PictureRect } from "./picture-order.ts";

const row: PictureRect[] = [
  { id: "a", left: 0, top: 0, width: 100, height: 80 },
  { id: "b", left: 112, top: 0, width: 100, height: 80 },
  { id: "c", left: 224, top: 0, width: 100, height: 80 },
];

test("a drop on a picture chooses the nearer side", () => {
  assert.deepEqual(pictureDropSlot(row, 140, 40), { id: "b", position: "before" });
  assert.deepEqual(pictureDropSlot(row, 190, 40), { id: "b", position: "after" });
});

test("a drop in a gap or outside the row lands on the nearest slot", () => {
  assert.deepEqual(pictureDropSlot(row, 106, 40), { id: "b", position: "before" });
  assert.deepEqual(pictureDropSlot(row, 10, -5), { id: "a", position: "before" });
  assert.deepEqual(pictureDropSlot(row, 300, 100), { id: "c", position: "after" });
  assert.equal(pictureDropSlot([], 0, 0), null);
});

test("a drop on the next row inserts before that picture", () => {
  const grid = [...row, { id: "d", left: 0, top: 92, width: 100, height: 80 }];
  assert.deepEqual(pictureDropSlot(grid, 20, 130), { id: "d", position: "before" });
  assert.deepEqual(pictureDropSlot(grid, 300, 40), { id: "c", position: "after" });
  assert.deepEqual(pictureDropSlot(grid, 340, 40), { id: "d", position: "before" });
});

test("placing a picture keeps the others and can move it into another block", () => {
  const images = [
    { id: "a", blockId: "pics", name: "A" },
    { id: "note", blockId: "other", name: "Note" },
    { id: "b", blockId: "pics", name: "B" },
    { id: "c", blockId: "pics", name: "C" },
  ];

  const earlier = placePicture(images, images[3]!, "pics", "a", "before");
  assert.deepEqual(earlier.map((item) => item.id), ["c", "a", "note", "b"]);

  const later = placePicture(images, images[0]!, "pics", "b", "after");
  assert.deepEqual(later.map((item) => item.id), ["note", "b", "a", "c"]);

  const moved = placePicture(images, images[0]!, "second", "", "after");
  assert.deepEqual(moved.map((item) => item.id), ["note", "b", "c", "a"]);
  assert.equal(moved[3]?.blockId, "second");
  assert.equal(moved[3]?.name, "A");
});
