import assert from "node:assert/strict";
import test from "node:test";
import { canAddSectionImage, copiedPictureDisplaySize, copiedPictureFile, picturePasteFile, sectionImageLimit, storeCopiedPicture } from "./picture-clipboard.ts";

test("a copied picture stays available for another section or page", async () => {
  const source = new File([Uint8Array.from([1, 2, 3, 4])], " mark.webp ", { type: "image/webp" });
  storeCopiedPicture(source, "small");
  assert.equal(copiedPictureDisplaySize(), "small");
  const stored = copiedPictureFile();
  assert.ok(stored);
  const pasted = picturePasteFile(stored);
  assert.equal(pasted.name, "mark.webp");
  assert.equal(pasted.type, "image/webp");
  assert.notEqual(pasted, stored);
  assert.deepEqual(new Uint8Array(await pasted.arrayBuffer()), Uint8Array.from([1, 2, 3, 4]));
  assert.deepEqual(new Uint8Array(await stored.arrayBuffer()), Uint8Array.from([1, 2, 3, 4]));

  const video = picturePasteFile(new File(["mov"], " clip.mov ", { type: "" }));
  assert.equal(video.name, "clip.mov");
  assert.equal(video.type, "video/quicktime");

  storeCopiedPicture(new File(["b"], "second.gif", { type: "image/gif" }), "medium");
  assert.equal(copiedPictureFile()?.name, "second.gif");
  assert.equal(copiedPictureFile()?.type, "image/gif");
  assert.equal(copiedPictureDisplaySize(), "medium");

  assert.equal(canAddSectionImage(0), true);
  assert.equal(canAddSectionImage(sectionImageLimit - 1), true);
  assert.equal(canAddSectionImage(sectionImageLimit), false);
});
