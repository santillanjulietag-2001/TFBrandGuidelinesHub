import assert from "node:assert/strict";
import test from "node:test";
import { duplicateSectionContent, renameSectionTitle } from "./section-copy.ts";

test("renaming a subcategory updates the menu title and the first heading only", () => {
  const renamed = renameSectionTitle({
    id: "form",
    title: "Singular Form",
    blocks: [
      { id: "heading", type: "title", body: "Singular Form" },
      { id: "note", type: "text", body: "Keep the shape." },
      { id: "extra", type: "title", body: "Other heading" },
    ],
  }, "  Plural Form  ");

  assert.equal(renamed.title, "Plural Form");
  assert.equal(renamed.blocks?.[0]?.body, "Plural Form");
  assert.equal(renamed.blocks?.[1]?.body, "Keep the shape.");
  assert.equal(renamed.blocks?.[2]?.body, "Other heading");
});


test("a copy sits beside the original with its own ids and a copy title", () => {
  const ids = ["section", "title", "text", "assets", "combo"];
  const copy = duplicateSectionContent({
    id: "colour",
    title: "Colour",
    blocks: [
      { id: "title", type: "title", body: "" },
      { id: "text", type: "text", body: "Use Pea.", columns: 2 },
      { id: "assets", type: "assets", body: "" },
    ],
    images: [{ blockId: "missing" }],
    files: [{ blockId: "assets" }, {}],
    combinations: [{ id: "combo" }],
  }, () => {
    const next = ids.shift();
    if (!next) {
      throw new Error("missing id");
    }
    return next;
  });

  assert.equal(copy.id, "section");
  assert.equal(copy.title, "Colour copy");
  assert.equal(copy.blocks?.[0]?.body, "Colour copy");
  assert.deepEqual(copy.blocks?.map((block) => block.id), ["title", "text", "assets"]);
  assert.equal(copy.blocks?.[1]?.body, "Use Pea.");
  assert.equal(copy.blocks?.[1]?.columns, 2);
  assert.equal(copy.images?.[0]?.blockId, "missing");
  assert.equal(copy.files?.[0]?.blockId, "assets");
  assert.equal(copy.files?.[1]?.blockId, "assets");
  assert.equal(copy.combinations?.[0]?.id, "combo");
});
