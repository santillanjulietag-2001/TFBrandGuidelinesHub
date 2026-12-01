import assert from "node:assert/strict";
import test from "node:test";
import { filesForBlock, guidelinePageSchema, layoutBlocks } from "@tfhub/shared";
import { pagesFromManual, swatchesFromText } from "./parse-manual.ts";

const manual = `
Logo

The logo is the beacon of the brand and it appears on every touchpoint from the app to print.

Clear space

Leave one third of the symbol height around the artwork so the mark can breathe.

Colour

Pea leads the palette. Mint is the dark green used for type on Pea.

Primary palette

Pea
#8BFF6E
RGB 139 255 110
CMYK 44 0 74 0
Pantone 7487 C

Mint #00665A

Typography

Valizas is the brand typeface for headlines and the wordmark.

Headlines

Set headlines in the heaviest weight and keep them short enough to read at a glance.

Contents

Logo .... 2
Colour .... 4
`;

test("a brand manual becomes guideline pages and named colours", () => {
  const lines = manual.split("\n").map((text) => ({ text, size: text.trim() ? 12 : 0 }));
  const pages = pagesFromManual(lines);
  const names = pages.map((page) => page.name);
  assert.deepEqual(names, ["Logos", "Color", "Typography"]);

  const logos = pages[0];
  assert.ok(logos);
  assert.match(logos.document.intro, /beacon of the brand/);
  assert.equal(logos.document.sections.some((section) => section.title === "Clear space"), true);

  const color = pages[1];
  assert.ok(color);
  assert.equal(color.swatches.length, 2);
  assert.equal(color.swatches[0]?.name, "Pea");
  assert.equal(color.swatches[0]?.hex, "8BFF6E");
  assert.equal(color.swatches[0]?.rgb, "139 255 110");
  assert.equal(color.swatches[0]?.cmyk, "44 0 74 0");
  assert.equal(color.swatches[0]?.pantone, "7487 C");
  assert.equal(color.swatches[1]?.name, "Mint");
  assert.equal(color.swatches[1]?.hex, "00665A");
  assert.equal(guidelinePageSchema.safeParse(color.document).success, true);

  const type = pages[2];
  assert.equal(type?.document.sections.some((section) => section.title === "Headlines"), true);
});

test("large chapter titles stay above smaller section titles", () => {
  const pages = pagesFromManual([
    { text: "Logo", size: 28 },
    { text: "The logo is the beacon of the brand and it appears on every touchpoint.", size: 11 },
    { text: "Clear space", size: 16 },
    { text: "Leave one third of the symbol height around the artwork.", size: 11 },
    { text: "Our story", size: 28 },
    { text: "The company started around a table and the story is still told that way today.", size: 11 },
  ]);
  assert.deepEqual(pages.map((page) => page.name), ["Logos", "Our story"]);
  assert.equal(pages[0]?.document.sections.some((section) => section.title === "Clear space"), true);
});

test("spanish chapter titles map onto the same pages", () => {
  const pages = pagesFromManual([
    { text: "Logotipo", size: 24 },
    { text: "El logotipo se usa siempre con el simbolo y no se recolorea por fuera de la paleta.", size: 12 },
    { text: "Tono de voz", size: 24 },
    { text: "La voz es cercana, concreta y habla de comida sin caer en jerga de agencia.", size: 12 },
  ]);
  assert.deepEqual(pages.map((page) => page.name), ["Logos", "Tone of Voice"]);
});

test("a hex without a name is ignored", () => {
  assert.deepEqual(swatchesFromText("Use #112233 somewhere in a long sentence about the brand system."), []);
});

test("asset tabs are optional and keep their name on a file", () => {
  const plain = guidelinePageSchema.safeParse({
    intro: "",
    sections: [{ id: "vertical", title: "Vertical Version", kind: "files", body: "" }],
  });
  assert.equal(plain.success, true);
  if (plain.success) {
    assert.deepEqual(plain.data.sections[0]?.groups, []);
  }

  const tabbed = guidelinePageSchema.safeParse({
    intro: "",
    sections: [{
      id: "vertical",
      title: "Vertical Version",
      kind: "files",
      body: "",
      groups: [{ id: "print", name: " CMYK " }],
      files: [{
        id: "logo",
        assetId: "asset-1",
        originalName: "Vertical Logo.svg",
        contentType: "image/svg+xml",
        sizeBytes: 12,
        groupId: "print",
      }],
    }],
  });
  assert.equal(tabbed.success, true);
  if (tabbed.success) {
    assert.equal(tabbed.data.sections[0]?.groups[0]?.name, "CMYK");
    assert.equal(tabbed.data.sections[0]?.files[0]?.groupId, "print");
    assert.equal(tabbed.data.sections[0]?.groups[0]?.note, undefined);
  }

  const noted = guidelinePageSchema.safeParse({
    intro: "",
    sections: [{
      id: "vertical",
      title: "Vertical Version",
      groups: [{ id: "print", name: "CMYK", note: " For print. " }],
    }],
  });
  assert.equal(noted.success, true);
  if (noted.success) {
    assert.equal(noted.data.sections[0]?.groups[0]?.note, "For print.");
  }
  const tooLong = guidelinePageSchema.safeParse({
    intro: "",
    sections: [{
      id: "vertical",
      title: "Vertical Version",
      groups: [{ id: "print", name: "CMYK", note: "x".repeat(601) }],
    }],
  });
  assert.equal(tooLong.success, false);

  const blank = guidelinePageSchema.safeParse({
    intro: "",
    sections: [{ id: "vertical", title: "Vertical Version", groups: [{ id: "print", name: " " }] }],
  });
  assert.equal(blank.success, false);
});

test("a subcategory keeps every asset it is given", () => {
  const files = Array.from({ length: 118 }, (_, index) => ({
    id: "file-" + index,
    assetId: "asset-" + index,
    originalName: "Illustration " + index + ".png",
    contentType: "image/png",
    sizeBytes: 10,
  }));
  const parsed = guidelinePageSchema.safeParse({
    intro: "",
    sections: [{
      id: "detail",
      title: "Detail Illustrations",
      kind: "files",
      body: "",
      files,
    }],
  });
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.sections[0]?.files.length, 118);
  }
});

test("asset blocks stay separate so each asset can sit anywhere in the subcategory", () => {
  const parsed = guidelinePageSchema.safeParse({
    intro: "",
    sections: [{
      id: "logos",
      title: "Logos",
      kind: "files",
      files: [
        { id: "a", assetId: "asset-a", originalName: "A.svg", contentType: "image/svg+xml", sizeBytes: 1, blockId: "block-a" },
        { id: "b", assetId: "asset-b", originalName: "B.svg", contentType: "image/svg+xml", sizeBytes: 1, blockId: "block-b" },
        { id: "loose", assetId: "asset-c", originalName: "C.svg", contentType: "image/svg+xml", sizeBytes: 1 },
      ],
      blocks: [
        { id: "title", type: "title" },
        { id: "block-a", type: "assets" },
        { id: "note", type: "text", body: "Between the assets" },
        { id: "block-b", type: "assets" },
      ],
    }],
  });
  assert.equal(parsed.success, true);
  if (!parsed.success) {
    return;
  }
  const section = parsed.data.sections[0];
  assert.ok(section);
  const blocks = layoutBlocks(section);
  assert.deepEqual(blocks.filter((block) => block.type === "assets").map((block) => block.id), ["block-a", "block-b"]);
  assert.deepEqual(filesForBlock(section.files, blocks, "block-a").map((file) => file.id), ["a", "loose"]);
  assert.deepEqual(filesForBlock(section.files, blocks, "block-b").map((file) => file.id), ["b"]);
});

test("a picture keeps the display size an admin confirmed", () => {
  const image = {
    id: "pinwheel",
    storageKey: "pages/pinwheel",
    originalName: "pinwheel.png",
    contentType: "image/png",
  };
  const chosen = guidelinePageSchema.safeParse({
    intro: "",
    sections: [{ id: "singular", title: "Singular", kind: "text", images: [{ ...image, displaySize: "small" }] }],
  });
  assert.equal(chosen.success, true);
  if (chosen.success) {
    assert.equal(chosen.data.sections[0]?.images[0]?.displaySize, "small");
  }
  const untouched = guidelinePageSchema.safeParse({
    intro: "",
    sections: [{ id: "singular", title: "Singular", kind: "text", images: [image] }],
  });
  assert.equal(untouched.success, true);
  if (untouched.success) {
    assert.equal(untouched.data.sections[0]?.images[0]?.displaySize, undefined);
  }
  const rejected = guidelinePageSchema.safeParse({
    intro: "",
    sections: [{ id: "singular", title: "Singular", kind: "text", images: [{ ...image, displaySize: "huge" }] }],
  });
  assert.equal(rejected.success, false);
});

test("a subcategory keeps every title in the order it was arranged", () => {
  const blocks = layoutBlocks({
    id: "type",
    title: "Typography System",
    blocks: [
      { id: "lead", type: "title", body: "   " },
      { id: "note", type: "text", body: "Use the system." },
      { id: "print", type: "title", body: "Print" },
      { id: "screen", type: "title", body: "Screen" },
    ],
  });
  assert.deepEqual(blocks.filter((block) => block.type === "title").map((block) => [block.id, block.body]), [
    ["lead", "Typography System"],
    ["print", "Print"],
    ["screen", "Screen"],
  ]);
});

test("text, pictures, and assets keep a column width of one half or one third", () => {
  const parsed = guidelinePageSchema.safeParse({
    intro: "",
    sections: [{
      id: "layout",
      title: "Layout",
      kind: "text",
      blocks: [
        { id: "title", type: "title", body: "Layout", columns: 2 },
        { id: "copy", type: "text", body: "Beside the picture.", columns: 2 },
        { id: "shots", type: "pictures", columns: 2 },
        { id: "files", type: "assets", columns: 3 },
        { id: "wide", type: "text", body: "Full width.", columns: 1 },
      ],
    }],
  });
  assert.equal(parsed.success, true);
  if (!parsed.success) {
    return;
  }
  const section = parsed.data.sections[0];
  assert.ok(section);
  const blocks = layoutBlocks(section);
  assert.equal(blocks.find((block) => block.id === "title")?.columns, undefined);
  assert.equal(blocks.find((block) => block.id === "copy")?.columns, 2);
  assert.equal(blocks.find((block) => block.id === "shots")?.columns, 2);
  assert.equal(blocks.find((block) => block.id === "files")?.columns, 3);
  assert.equal(blocks.find((block) => block.id === "wide")?.columns, undefined);
  const rejected = guidelinePageSchema.safeParse({
    intro: "",
    sections: [{
      id: "layout",
      title: "Layout",
      kind: "text",
      blocks: [{ id: "copy", type: "text", body: "No", columns: 4 }],
    }],
  });
  assert.equal(rejected.success, false);
});
