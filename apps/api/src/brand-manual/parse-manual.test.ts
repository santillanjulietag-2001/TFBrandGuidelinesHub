import assert from "node:assert/strict";
import test from "node:test";
import { guidelinePageSchema } from "@tfhub/shared";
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
