import assert from "node:assert/strict";
import test from "node:test";
import { PNG } from "pngjs";
import { PaletteReadError, readPalette } from "./read-palette.ts";

test("an ASE palette splits into one swatch per color", () => {
  const parsed = readPalette("harbor.ase", aseFile([
    { name: "Pea", model: "RGB ", values: [0, 102 / 255, 94 / 255] },
    { name: "Pantone 3292 C", model: "CMYK", values: [1, 0, 0.5, 0.4] },
  ]));
  assert.equal(parsed.title, "harbor");
  assert.equal(parsed.swatches.length, 2);
  assert.equal(parsed.swatches[0]?.name, "Pea");
  assert.equal(parsed.swatches[0]?.colors.find((color) => color.label === "HEX")?.value, "#00665E");
  assert.equal(parsed.swatches[0]?.colors.find((color) => color.label === "RGB")?.value, "0, 102, 94");
  assert.equal(parsed.swatches[1]?.colors.find((color) => color.label === "CMYK")?.value, "100, 0, 50, 40");
  assert.equal(parsed.swatches[1]?.colors.find((color) => color.label === "Pantone")?.value, "Pantone 3292 C");
});

test("a GIMP palette keeps names and order", () => {
  const parsed = readPalette("ignored.gpl", Buffer.from("GIMP Palette\nName: Harbor\n0 102 94 Pea\n255 90 31 Coral\n"));
  assert.equal(parsed.title, "Harbor");
  assert.deepEqual(parsed.swatches.map((swatch) => swatch.name), ["Pea", "Coral"]);
  assert.equal(parsed.swatches[1]?.colors[0]?.value, "#FF5A1F");
});

test("a flat color sheet drops the white background and keeps each block", () => {
  const png = new PNG({ width: 10, height: 10 });
  for (let y = 0; y < 10; y += 1) {
    for (let x = 0; x < 10; x += 1) {
      const index = (y * 10 + x) * 4;
      const color = x < 2 ? [0, 102, 94] : x < 4 ? [255, 90, 31] : [255, 255, 255];
      png.data[index] = color[0] ?? 0;
      png.data[index + 1] = color[1] ?? 0;
      png.data[index + 2] = color[2] ?? 0;
      png.data[index + 3] = 255;
    }
  }
  const parsed = readPalette("sheet.png", PNG.sync.write(png));
  assert.deepEqual(
    parsed.swatches.map((swatch) => swatch.colors.find((color) => color.label === "HEX")?.value),
    ["#00665E", "#FF5A1F"],
  );
});

test("a text file of color codes becomes one swatch per code", () => {
  const parsed = readPalette("codes.json", Buffer.from(JSON.stringify({
    colors: [
      { name: "Pea", hex: "#00665E" },
      { name: "Coral", hex: "#ff5a1f" },
    ],
  })));
  assert.deepEqual(parsed.swatches.map((swatch) => swatch.name), ["Pea", "Coral"]);
});

test("a file without colors is rejected", () => {
  assert.throws(() => readPalette("notes.txt", Buffer.from("no colors here")), PaletteReadError);
});

function aseFile(colors: { name: string; model: string; values: number[] }[]): Buffer {
  const blocks = colors.map((color) => {
    const name = utf16be(color.name + "\0");
    const body = Buffer.alloc(2 + name.length + 4 + color.values.length * 4 + 2);
    body.writeUInt16BE(name.length / 2, 0);
    name.copy(body, 2);
    let cursor = 2 + name.length;
    body.write(color.model.padEnd(4, " ").slice(0, 4), cursor, "ascii");
    cursor += 4;
    for (const value of color.values) {
      body.writeFloatBE(value, cursor);
      cursor += 4;
    }
    body.writeUInt16BE(/pantone/i.test(color.name) ? 1 : 2, cursor);
    const block = Buffer.alloc(6 + body.length);
    block.writeUInt16BE(0x0001, 0);
    block.writeUInt32BE(body.length, 2);
    body.copy(block, 6);
    return block;
  });
  const header = Buffer.alloc(12);
  header.write("ASEF", 0, "ascii");
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(0, 6);
  header.writeUInt32BE(blocks.length, 8);
  return Buffer.concat([header, ...blocks]);
}

function utf16be(value: string): Buffer {
  const buffer = Buffer.alloc(value.length * 2);
  for (let index = 0; index < value.length; index += 1) {
    buffer.writeUInt16BE(value.charCodeAt(index), index * 2);
  }
  return buffer;
}
