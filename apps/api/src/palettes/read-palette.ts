import { decode as decodeJpeg } from "jpeg-js";
import { PNG } from "pngjs";

export class PaletteReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaletteReadError";
  }
}

export type PaletteColor = { label: string; value: string };

export type PaletteSwatch = {
  name: string;
  colors: PaletteColor[];
};

export type ParsedPalette = {
  title: string;
  swatches: PaletteSwatch[];
};

const maxSwatches = 24;

export function readPalette(filename: string, body: Buffer): ParsedPalette {
  if (body.byteLength === 0) {
    throw new PaletteReadError("The file is empty.");
  }
  const title = fileStem(filename);
  if (isPng(body)) {
    return finish(title, colorsFromImage(readPng(body)));
  }
  if (isJpeg(body)) {
    return finish(title, colorsFromImage(readJpeg(body)));
  }
  if (body.subarray(0, 4).toString("ascii") === "ASEF" || extensionOf(filename) === "ase") {
    return finish(title, readAse(body));
  }
  if (extensionOf(filename) === "aco") {
    return finish(title, readAco(body));
  }
  const text = body.toString("utf8");
  if (text.startsWith("GIMP Palette") || extensionOf(filename) === "gpl") {
    const parsed = readGpl(text, title);
    return finish(parsed.title, parsed.swatches);
  }
  if (isTextPalette(filename, text)) {
    return finish(title, readListedColors(text));
  }
  throw new PaletteReadError("Use a PNG, JPG, ASE, ACO, GPL, SVG, or a text file that lists color codes.");
}

function finish(title: string, swatches: PaletteSwatch[]): ParsedPalette {
  if (swatches.length === 0) {
    throw new PaletteReadError("No colors were found in that file.");
  }
  if (swatches.length === 1) {
    throw new PaletteReadError("Only one color was found. Upload it as an individual color.");
  }
  if (swatches.length > maxSwatches) {
    throw new PaletteReadError("This palette has more than 24 colors. Split the file into smaller palettes.");
  }
  const name = title.trim().slice(0, 180) || "Palette";
  return { title: name, swatches };
}

function extensionOf(filename: string): string {
  const base = filename.replaceAll("\\", "/").split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : "";
}

function fileStem(filename: string): string {
  const base = filename.replaceAll("\\", "/").split("/").pop() ?? "Palette";
  const dot = base.lastIndexOf(".");
  const stem = (dot > 0 ? base.slice(0, dot) : base).trim();
  return stem || "Palette";
}

function isPng(body: Buffer): boolean {
  return body.length > 8 && body[0] === 0x89 && body[1] === 0x50 && body[2] === 0x4e && body[3] === 0x47;
}

function isJpeg(body: Buffer): boolean {
  return body.length > 3 && body[0] === 0xff && body[1] === 0xd8;
}

function isTextPalette(filename: string, text: string): boolean {
  const extension = extensionOf(filename);
  if (extension === "svg" || extension === "txt" || extension === "css" || extension === "json") {
    return true;
  }
  const start = text.trimStart().slice(0, 200).toLowerCase();
  return start.startsWith("<svg") || start.startsWith("{") || start.startsWith("[");
}

type RgbParts = { hex: string; rgb: string; cmyk?: string; pantone?: string };

function makeSwatch(name: string, parts: RgbParts, index: number): PaletteSwatch {
  const colors: PaletteColor[] = [
    { label: "HEX", value: parts.hex },
    { label: "RGB", value: parts.rgb },
  ];
  if (parts.cmyk) {
    colors.push({ label: "CMYK", value: parts.cmyk });
  }
  if (parts.pantone) {
    colors.push({ label: "Pantone", value: parts.pantone.slice(0, 80) });
  }
  const cleaned = name.replaceAll("\0", "").trim().slice(0, 180);
  return { name: cleaned || "Color " + (index + 1), colors };
}

function channel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function fromRgb(red: number, green: number, blue: number): { hex: string; rgb: string } {
  const parts = [channel(red), channel(green), channel(blue)];
  return {
    hex: "#" + parts.map((part) => part.toString(16).padStart(2, "0")).join("").toUpperCase(),
    rgb: parts.join(", "),
  };
}

function cmykToRgb(cyan: number, magenta: number, yellow: number, black: number): { hex: string; rgb: string } {
  const key = 1 - clampUnit(black);
  return fromRgb(255 * (1 - clampUnit(cyan)) * key, 255 * (1 - clampUnit(magenta)) * key, 255 * (1 - clampUnit(yellow)) * key);
}

function cmykLabel(cyan: number, magenta: number, yellow: number, black: number): string {
  return [cyan, magenta, yellow, black]
    .map((part) => String(Math.max(0, Math.min(100, Math.round(clampUnit(part) * 100)))))
    .join(", ");
}

function clampUnit(value: number): number {
  if (value > 1) {
    return Math.max(0, Math.min(1, value / 100));
  }
  return Math.max(0, Math.min(1, value));
}

function normalizeHex(raw: string): string {
  const hex = raw.length === 3 ? raw.split("").map((char) => char + char).join("") : raw;
  return "#" + hex.toUpperCase();
}

function hexToRgb(hex: string): string {
  const value = hex.slice(1);
  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);
  return red + ", " + green + ", " + blue;
}

function readAse(body: Buffer): PaletteSwatch[] {
  if (body.length < 12 || body.toString("ascii", 0, 4) !== "ASEF") {
    throw new PaletteReadError("That ASE file could not be read.");
  }
  const blocks = body.readUInt32BE(8);
  let offset = 12;
  const swatches: PaletteSwatch[] = [];
  for (let index = 0; index < blocks && offset + 6 <= body.length; index += 1) {
    const type = body.readUInt16BE(offset);
    const length = body.readUInt32BE(offset + 2);
    const start = offset + 6;
    const end = start + length;
    if (length < 0 || end > body.length) {
      throw new PaletteReadError("That ASE file could not be read.");
    }
    if (type === 0x0001) {
      swatches.push(readAseColor(body, start, end, swatches.length));
    }
    offset = end;
  }
  return swatches;
}

function readAseColor(body: Buffer, start: number, end: number, index: number): PaletteSwatch {
  if (start + 2 > end) {
    throw new PaletteReadError("That ASE file could not be read.");
  }
  const nameLength = body.readUInt16BE(start);
  const nameBytes = nameLength * 2;
  if (nameLength < 1 || start + 2 + nameBytes > end) {
    throw new PaletteReadError("That ASE file could not be read.");
  }
  const name = decodeUtf16BE(body, start + 2, (nameLength - 1) * 2);
  let cursor = start + 2 + nameBytes;
  if (cursor + 6 > end) {
    throw new PaletteReadError("That ASE file could not be read.");
  }
  const model = body.toString("ascii", cursor, cursor + 4);
  cursor += 4;
  const floats = (count: number) => {
    if (cursor + count * 4 + 2 > end) {
      throw new PaletteReadError("That ASE file could not be read.");
    }
    const values: number[] = [];
    for (let item = 0; item < count; item += 1) {
      values.push(body.readFloatBE(cursor));
      cursor += 4;
    }
    return values;
  };
  if (model === "RGB ") {
    const [red = 0, green = 0, blue = 0] = floats(3).map((value) => (value > 1 ? value : value * 255));
    const spot = body.readUInt16BE(cursor) === 1;
    return makeSwatch(name, { ...fromRgb(red, green, blue), ...(spot || /pantone/i.test(name) ? { pantone: name.trim() } : {}) }, index);
  }
  if (model === "CMYK") {
    const [cyan = 0, magenta = 0, yellow = 0, black = 0] = floats(4);
    const spot = body.readUInt16BE(cursor) === 1;
    return makeSwatch(name, {
      ...cmykToRgb(cyan, magenta, yellow, black),
      cmyk: cmykLabel(cyan, magenta, yellow, black),
      ...(spot || /pantone/i.test(name) ? { pantone: name.trim() } : {}),
    }, index);
  }
  if (model === "LAB ") {
    const [lightness = 0, a = 0, b = 0] = floats(3);
    body.readUInt16BE(cursor);
    return makeSwatch(name, labToRgb(lightness, a, b), index);
  }
  if (model === "Gray") {
    const [gray = 0] = floats(1);
    const shade = gray > 1 ? gray : gray * 255;
    body.readUInt16BE(cursor);
    return makeSwatch(name, fromRgb(shade, shade, shade), index);
  }
  throw new PaletteReadError("That ASE file uses a color model this library cannot split.");
}

function readAco(body: Buffer): PaletteSwatch[] {
  if (body.length < 4) {
    throw new PaletteReadError("That ACO file could not be read.");
  }
  const version = body.readUInt16BE(0);
  const count = body.readUInt16BE(2);
  if ((version !== 1 && version !== 2) || count < 1 || count > 256) {
    throw new PaletteReadError("That ACO file could not be read.");
  }
  let cursor = 4;
  const raw: { parts: RgbParts }[] = [];
  for (let index = 0; index < count; index += 1) {
    if (cursor + 10 > body.length) {
      throw new PaletteReadError("That ACO file could not be read.");
    }
    const space = body.readUInt16BE(cursor);
    const components = [0, 1, 2, 3].map((item) => body.readUInt16BE(cursor + 2 + item * 2));
    cursor += 10;
    const parts = acoColor(space, components);
    if (parts) {
      raw.push({ parts });
    }
  }
  const names = readAcoNames(body, cursor, count);
  return raw.map((item, index) => makeSwatch(names[index] ?? "", item.parts, index));
}

function readAcoNames(body: Buffer, offset: number, count: number): string[] {
  if (offset + 4 > body.length || body.readUInt16BE(offset) !== 2) {
    return [];
  }
  const named = body.readUInt16BE(offset + 2);
  let cursor = offset + 4;
  const names: string[] = [];
  for (let index = 0; index < named; index += 1) {
    if (cursor + 14 > body.length) {
      return names;
    }
    cursor += 10;
    const length = body.readUInt32BE(cursor);
    cursor += 4;
    if (length < 1 || cursor + length * 2 > body.length) {
      return names;
    }
    names.push(decodeUtf16BE(body, cursor, (length - 1) * 2));
    cursor += length * 2;
  }
  if (names.length !== count && names.length !== named) {
    return names;
  }
  return names;
}

function acoColor(space: number, components: number[]): RgbParts | null {
  const [first = 0, second = 0, third = 0, fourth = 0] = components;
  if (space === 0) {
    return fromRgb(first / 257, second / 257, third / 257);
  }
  if (space === 2) {
    const cyan = first / 65535;
    const magenta = second / 65535;
    const yellow = third / 65535;
    const black = fourth / 65535;
    return { ...cmykToRgb(cyan, magenta, yellow, black), cmyk: cmykLabel(cyan, magenta, yellow, black) };
  }
  if (space === 8) {
    const shade = first > 10000 ? (first / 65535) * 255 : (first / 10000) * 255;
    return fromRgb(shade, shade, shade);
  }
  return null;
}

function readGpl(text: string, fallbackTitle: string): { title: string; swatches: PaletteSwatch[] } {
  let title = fallbackTitle;
  const swatches: PaletteSwatch[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const named = /^Name:\s*(.+)$/i.exec(trimmed);
    if (named?.[1]) {
      title = named[1].trim();
      continue;
    }
    if (/^(GIMP Palette|Columns:)/i.test(trimmed)) {
      continue;
    }
    const row = /^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+(.*))?$/.exec(trimmed);
    if (!row) {
      continue;
    }
    const red = Number(row[1]);
    const green = Number(row[2]);
    const blue = Number(row[3]);
    if (red > 255 || green > 255 || blue > 255) {
      continue;
    }
    swatches.push(makeSwatch(row[4] ?? "", fromRgb(red, green, blue), swatches.length));
  }
  return { title, swatches };
}

function readListedColors(text: string): PaletteSwatch[] {
  const json = readJsonColors(text);
  if (json) {
    return json;
  }
  const hits: { index: number; swatch: PaletteSwatch }[] = [];
  const seen = new Set<string>();
  const pattern = /#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b|rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})/gi;
  for (const match of text.matchAll(pattern)) {
    const hex = match[1] ? normalizeHex(match[1]) : null;
    const color = hex ?? fromRgb(Number(match[2]), Number(match[3]), Number(match[4])).hex;
    if (seen.has(color)) {
      continue;
    }
    seen.add(color);
    const parts = hex ? { hex, rgb: hexToRgb(hex) } : fromRgb(Number(match[2]), Number(match[3]), Number(match[4]));
    hits.push({ index: match.index ?? 0, swatch: makeSwatch("", parts, hits.length) });
  }
  return hits.sort((left, right) => left.index - right.index).map((hit, index) => ({ ...hit.swatch, name: "Color " + (index + 1) }));
}

function readJsonColors(text: string): PaletteSwatch[] | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && "colors" in parsed && Array.isArray(parsed.colors)
        ? parsed.colors
        : null;
    if (!list) {
      return null;
    }
    const swatches: PaletteSwatch[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      const hex = jsonHex(item);
      if (!hex || seen.has(hex)) {
        continue;
      }
      seen.add(hex);
      const name = item && typeof item === "object" && "name" in item && typeof item.name === "string" ? item.name : "";
      swatches.push(makeSwatch(name, { hex, rgb: hexToRgb(hex) }, swatches.length));
    }
    return swatches;
  } catch {
    return null;
  }
}

function jsonHex(item: unknown): string | null {
  if (typeof item === "string") {
    return asHex(item);
  }
  if (!item || typeof item !== "object") {
    return null;
  }
  for (const key of ["hex", "value", "color"]) {
    if (key in item) {
      const value = item[key as keyof typeof item];
      const hex = typeof value === "string" ? asHex(value) : null;
      if (hex) {
        return hex;
      }
    }
  }
  return null;
}

function asHex(value: string): string | null {
  const match = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(value.trim());
  return match?.[1] ? normalizeHex(match[1]) : null;
}

type PixelImage = { width: number; height: number; data: Uint8Array; channels: 3 | 4 };

function readPng(body: Buffer): PixelImage {
  try {
    const png = PNG.sync.read(body);
    return { width: png.width, height: png.height, data: png.data, channels: 4 };
  } catch {
    throw new PaletteReadError("That image could not be read.");
  }
}

function readJpeg(body: Buffer): PixelImage {
  try {
    const image = decodeJpeg(body, { useTArray: true, formatAsRGBA: true });
    const channels = image.data.length >= image.width * image.height * 4 ? 4 : 3;
    return { width: image.width, height: image.height, data: image.data, channels };
  } catch {
    throw new PaletteReadError("That image could not be read.");
  }
}

function colorsFromImage(image: PixelImage): PaletteSwatch[] {
  const { width, height, data, channels } = image;
  if (width < 1 || height < 1) {
    throw new PaletteReadError("That image could not be read.");
  }
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 40000)));
  type Bucket = { red: number; green: number; blue: number; count: number; first: number };
  const buckets = new Map<string, Bucket>();
  let samples = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const index = (y * width + x) * channels;
      const alpha = channels === 4 ? data[index + 3] ?? 255 : 255;
      if (alpha < 200) {
        continue;
      }
      const rawRed = data[index] ?? 0;
      const rawGreen = data[index + 1] ?? 0;
      const rawBlue = data[index + 2] ?? 0;
      const key = quantize(rawRed) + "," + quantize(rawGreen) + "," + quantize(rawBlue);
      const found = buckets.get(key);
      if (found) {
        found.count += 1;
      } else {
        buckets.set(key, { red: rawRed, green: rawGreen, blue: rawBlue, count: 1, first: y * width + x });
      }
      samples += 1;
    }
  }
  if (samples === 0) {
    return [];
  }
  const ranked = [...buckets.values()].sort((left, right) => right.count - left.count || left.first - right.first);
  const background = ranked[0];
  const dropBackground = Boolean(
    background && background.count / samples > 0.45 && background.red > 240 && background.green > 240 && background.blue > 240,
  );
  const minCount = Math.max(3, samples * 0.012);
  const chosen: Bucket[] = [];
  for (const bucket of ranked) {
    if (dropBackground && bucket === background) {
      continue;
    }
    if (bucket.count < minCount) {
      continue;
    }
    if (chosen.some((item) => colorDistance(item, bucket) < 26)) {
      continue;
    }
    chosen.push(bucket);
    if (chosen.length === 16) {
      break;
    }
  }
  const leftover = ranked.filter(
    (bucket) => bucket !== background && bucket.count >= minCount && !chosen.some((item) => colorDistance(item, bucket) < 26),
  );
  if (chosen.length === 16 && leftover.length > 8) {
    throw new PaletteReadError("This image has too many different colors to split into a palette. Use a swatch file or a flat color sheet.");
  }
  chosen.sort((left, right) => left.first - right.first);
  return chosen.map((bucket, index) => makeSwatch("", fromRgb(bucket.red, bucket.green, bucket.blue), index));
}

function quantize(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value / 8) * 8));
}

function colorDistance(left: { red: number; green: number; blue: number }, right: { red: number; green: number; blue: number }): number {
  const red = left.red - right.red;
  const green = left.green - right.green;
  const blue = left.blue - right.blue;
  return Math.sqrt(red * red + green * green + blue * blue);
}

function labToRgb(lightness: number, a: number, b: number): { hex: string; rgb: string } {
  const y = (lightness + 16) / 116;
  const x = a / 500 + y;
  const z = y - b / 200;
  const pivot = (value: number) => {
    const cube = value * value * value;
    return cube > 0.008856 ? cube : (value - 16 / 116) / 7.787;
  };
  const linearX = 0.95047 * pivot(x);
  const linearY = pivot(y);
  const linearZ = 1.08883 * pivot(z);
  const red = linearX * 3.2406 + linearY * -1.5372 + linearZ * -0.4986;
  const green = linearX * -0.9689 + linearY * 1.8758 + linearZ * 0.0415;
  const blue = linearX * 0.0557 + linearY * -0.204 + linearZ * 1.057;
  const gamma = (value: number) => (value > 0.0031308 ? 1.055 * value ** (1 / 2.4) - 0.055 : 12.92 * value);
  return fromRgb(gamma(red) * 255, gamma(green) * 255, gamma(blue) * 255);
}

function decodeUtf16BE(body: Buffer, start: number, byteLength: number): string {
  let text = "";
  const end = Math.min(body.length, start + byteLength);
  for (let index = start; index + 1 < end; index += 2) {
    const code = body.readUInt16BE(index);
    if (code === 0) {
      break;
    }
    text += String.fromCharCode(code);
  }
  return text;
}
