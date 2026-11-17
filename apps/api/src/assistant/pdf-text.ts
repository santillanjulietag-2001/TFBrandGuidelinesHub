import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

type TextItem = {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
};
type PdfPage = { getTextContent: () => Promise<{ items: TextItem[] }> };
type PdfDocument = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPage>;
  destroy?: () => Promise<void>;
  cleanup?: () => void;
};
type Pdfjs = {
  getDocument: (source: {
    data: Uint8Array;
    isEvalSupported: boolean;
    disableWorkerRendering: boolean;
    standardFontDataUrl: string;
  }) => { promise: Promise<PdfDocument> };
  GlobalWorkerOptions: { workerSrc: string };
};

const MAX_PAGES = 30;
const MAX_CHARS = 100_000;
const MANUAL_PAGES = 90;
const MANUAL_CHARS = 180_000;

export type PdfTextLine = { text: string; size: number };
let workerReady = false;
let fontUrl = "";

export async function readPdfText(bytes: Uint8Array): Promise<string> {
  const pdfjs = await loadPdfjs();
  const document = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    disableWorkerRendering: true,
    standardFontDataUrl: fontUrl,
  }).promise;
  const parts: string[] = [];
  try {
    const pages = Math.min(document.numPages, MAX_PAGES);
    for (let number = 1; number <= pages; number += 1) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      const line = content.items.map((item) => item.str ?? "").join(" ").replace(/\s+/g, " ").trim();
      if (line) {
        parts.push(line);
      }
      if (parts.join("\n").length >= MAX_CHARS) {
        break;
      }
    }
  } finally {
    await document.destroy?.().catch(() => undefined);
    document.cleanup?.();
  }
  return parts.join("\n").slice(0, MAX_CHARS).trim();
}

export async function readPdfLines(bytes: Uint8Array): Promise<PdfTextLine[]> {
  const pdfjs = await loadPdfjs();
  const document = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    disableWorkerRendering: true,
    standardFontDataUrl: fontUrl,
  }).promise;
  const lines: PdfTextLine[] = [];
  try {
    const pages = Math.min(document.numPages, MANUAL_PAGES);
    for (let number = 1; number <= pages; number += 1) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      if (lines.length > 0 && lines[lines.length - 1]?.text) {
        lines.push({ text: "", size: 0 });
      }
      lines.push(...linesFromItems(content.items));
      const amount = lines.reduce((total, line) => total + line.text.length, 0);
      if (amount >= MANUAL_CHARS) {
        break;
      }
    }
  } finally {
    await document.destroy?.().catch(() => undefined);
    document.cleanup?.();
  }
  return lines;
}

function linesFromItems(items: TextItem[]): PdfTextLine[] {
  const glyphs: { text: string; x: number; y: number; size: number; width: number }[] = [];
  for (const item of items) {
    const text = item.str ?? "";
    if (!text.trim() && text !== " ") {
      continue;
    }
    const transform = item.transform ?? [];
    const size = Math.abs(transform[3] || transform[0] || item.height || 12);
    glyphs.push({
      text,
      x: transform[4] ?? 0,
      y: transform[5] ?? 0,
      size: size || 12,
      width: item.width || text.length * (size || 12) * 0.45,
    });
  }
  glyphs.sort((left, right) => right.y - left.y || left.x - right.x);
  const rows: { y: number; glyphs: typeof glyphs }[] = [];
  for (const glyph of glyphs) {
    const row = rows[rows.length - 1];
    const tolerance = Math.max(2, glyph.size * 0.4);
    if (row && Math.abs(row.y - glyph.y) <= tolerance) {
      row.glyphs.push(glyph);
      continue;
    }
    rows.push({ y: glyph.y, glyphs: [glyph] });
  }
  const lines: PdfTextLine[] = [];
  let previousY: number | null = null;
  let previousSize = 12;
  for (const row of rows) {
    const joined = joinGlyphs(row.glyphs);
    if (!joined.text) {
      continue;
    }
    if (previousY !== null && previousY - row.y > previousSize * 1.85) {
      lines.push({ text: "", size: 0 });
    }
    lines.push(joined);
    previousY = row.y;
    previousSize = joined.size;
  }
  return lines;
}

function joinGlyphs(glyphs: { text: string; x: number; size: number; width: number }[]): PdfTextLine {
  const ordered = [...glyphs].sort((left, right) => left.x - right.x);
  let text = "";
  let cursor = -1;
  let size = 0;
  let weight = 0;
  for (const glyph of ordered) {
    if (cursor >= 0 && glyph.x - cursor > Math.max(1.5, glyph.size * 0.28)) {
      text += " ";
    }
    text += glyph.text;
    cursor = glyph.x + glyph.width;
    size += glyph.size * Math.max(glyph.text.trim().length, 1);
    weight += Math.max(glyph.text.trim().length, 1);
  }
  return {
    text: text.replace(/\s+/g, " ").trim(),
    size: weight > 0 ? Math.round((size / weight) * 10) / 10 : 12,
  };
}

async function loadPdfjs(): Promise<Pdfjs> {
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as Pdfjs;
  if (!workerReady) {
    const require = createRequire(import.meta.url);
    pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs")).href;
    fontUrl = pathToFileURL(path.dirname(require.resolve("pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf"))).href + "/";
    workerReady = true;
  }
  return pdfjs;
}
