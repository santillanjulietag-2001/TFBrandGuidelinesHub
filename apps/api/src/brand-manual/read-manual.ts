import { inflateRawSync } from "node:zlib";
import { readPdfLines } from "../assistant/pdf-text.ts";
import type { ManualLine } from "./parse-manual.ts";

const MAX_BYTES = 40 * 1024 * 1024;

export class ManualReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ManualReadError";
  }
}

export async function readManualLines(filename: string, contentType: string, bytes: Uint8Array): Promise<ManualLine[]> {
  if (bytes.byteLength === 0) {
    throw new ManualReadError("The file is empty.");
  }
  if (bytes.byteLength > MAX_BYTES) {
    throw new ManualReadError("This manual is larger than 40 MB.");
  }
  const extension = filename.split(".").pop()?.toLowerCase() ?? "";
  const type = contentType.toLowerCase();
  try {
    if (extension === "pdf" || type === "application/pdf") {
      return await readPdfLines(bytes);
    }
    if (extension === "docx" || type.includes("wordprocessingml")) {
      return docxLines(bytes);
    }
    if (extension === "txt" || extension === "md" || extension === "markdown" || extension === "rtf" || type.startsWith("text/")) {
      return textLines(bytes, extension);
    }
  } catch (error) {
    if (error instanceof ManualReadError) {
      throw error;
    }
    throw new ManualReadError("This file could not be read. Use a PDF or Word file with selectable text.");
  }
  throw new ManualReadError("Use a PDF, Word, or text file.");
}

function textLines(bytes: Uint8Array, extension: string): ManualLine[] {
  let decoded = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (extension === "rtf") {
    decoded = decoded.replace(/\\[a-z]+-?\d* ?/gi, " ").replace(/[{}]/g, " ");
  }
  return decoded.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").map((line) => {
    const text = line.trim();
    return { text, size: text ? 12 : 0 };
  });
}

function docxLines(bytes: Uint8Array): ManualLine[] {
  const xml = zipText(bytes, "word/document.xml");
  if (!xml) {
    throw new ManualReadError("This Word file has no readable text.");
  }
  const lines: ManualLine[] = [];
  for (const paragraph of xml.split(/<w:p[\s>]/).slice(1)) {
    const text = [...paragraph.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)]
      .map((match) => decodeXml(match[1] ?? ""))
      .join("")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) {
      lines.push({ text: "", size: 0 });
      continue;
    }
    lines.push({ text, size: paragraphSize(paragraph) });
  }
  return lines;
}

function paragraphSize(paragraph: string): number {
  const style = /<w:pStyle[^>]*w:val="([^"]+)"/i.exec(paragraph)?.[1] ?? "";
  if (/title|heading\s*1|heading1/i.test(style)) {
    return 28;
  }
  if (/heading\s*2|heading2/i.test(style)) {
    return 18;
  }
  if (/heading\s*3|heading3/i.test(style)) {
    return 16;
  }
  const sizes = [...paragraph.matchAll(/<w:sz[^>]*w:val="(\d+)"/gi)].map((match) => Number(match[1]) / 2);
  const size = sizes.length > 0 ? Math.max(...sizes) : 12;
  return Number.isFinite(size) && size > 0 ? size : 12;
}

function decodeXml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function zipText(bytes: Uint8Array, wanted: string): string {
  const data = Buffer.from(bytes);
  let offset = 0;
  while (offset + 30 < data.length) {
    if (data.readUInt32LE(offset) !== 0x04034b50) {
      break;
    }
    const flags = data.readUInt16LE(offset + 6);
    const method = data.readUInt16LE(offset + 8);
    const compressedSize = data.readUInt32LE(offset + 18);
    const nameLength = data.readUInt16LE(offset + 26);
    const extraLength = data.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = data.subarray(nameStart, nameStart + nameLength).toString("utf8");
    const dataStart = nameStart + nameLength + extraLength;
    if ((flags & 0x8) !== 0 || compressedSize === 0 || dataStart + compressedSize > data.length) {
      break;
    }
    if (name === wanted) {
      const slice = data.subarray(dataStart, dataStart + compressedSize);
      if (method === 0) {
        return slice.toString("utf8");
      }
      if (method === 8) {
        return inflateRawSync(slice).toString("utf8");
      }
      return "";
    }
    offset = dataStart + compressedSize;
  }
  return "";
}
