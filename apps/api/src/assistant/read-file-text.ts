import { inflateRawSync } from "node:zlib";
import { readPdfText } from "./pdf-text.ts";

const MAX_CHARS = 100_000;
const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "csv", "tsv", "json", "html", "htm", "xml", "svg", "css", "rtf", "log", "yml", "yaml",
]);

export async function readUploadedText(filename: string, contentType: string, bytes: Uint8Array): Promise<string | null> {
  const extension = filename.split(".").pop()?.toLowerCase() ?? "";
  const type = contentType.toLowerCase();
  let text = "";
  if (extension === "pdf" || type === "application/pdf") {
    text = await readPdfText(bytes);
  } else if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    text = officeText(bytes);
  } else if (TEXT_EXTENSIONS.has(extension) || type.startsWith("text/") || type === "application/json" || type === "application/xml" || type === "image/svg+xml") {
    text = decodeDocument(bytes, extension);
  } else if (isMostlyText(bytes)) {
    text = decodeDocument(bytes, extension);
  }
  const cleaned = text.replace(/\s+/g, " ").trim();
  return cleaned.length >= 20 ? cleaned.slice(0, MAX_CHARS) : null;
}

function decodeDocument(bytes: Uint8Array, extension: string): string {
  const decoded = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (extension === "rtf") {
    return decoded.replace(/\\[a-z]+-?\d* ?/gi, " ").replace(/[{}]/g, " ");
  }
  if (extension === "html" || extension === "htm" || extension === "xml" || extension === "svg") {
    return decoded.replace(/<[^>]+>/g, " ");
  }
  return decoded;
}

function isMostlyText(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, 8000);
  if (sample.length === 0) {
    return false;
  }
  let odd = 0;
  for (const byte of sample) {
    if (byte === 0) {
      return false;
    }
    if (byte < 9 || (byte > 13 && byte < 32)) {
      odd += 1;
    }
  }
  return odd / sample.length < 0.05;
}

function officeText(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (const entry of zipEntries(bytes)) {
    const name = entry.name.toLowerCase();
    const useful = name === "word/document.xml"
      || name.startsWith("word/header")
      || name.startsWith("word/footer")
      || name.startsWith("ppt/slides/slide")
      || name === "xl/sharedstrings.xml";
    if (!useful) {
      continue;
    }
    parts.push(entry.text.replace(/<[^>]+>/g, " "));
    if (parts.join(" ").length >= MAX_CHARS) {
      break;
    }
  }
  return parts.join("\n");
}

function zipEntries(bytes: Uint8Array): { name: string; text: string }[] {
  const data = Buffer.from(bytes);
  const entries: { name: string; text: string }[] = [];
  let offset = 0;
  while (offset + 30 < data.length && entries.length < 40) {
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
    const slice = data.subarray(dataStart, dataStart + compressedSize);
    let raw: Buffer | null = null;
    if (method === 0) {
      raw = slice;
    } else if (method === 8) {
      try {
        raw = inflateRawSync(slice);
      } catch {
        raw = null;
      }
    }
    if (raw) {
      entries.push({ name, text: raw.toString("utf8") });
    }
    offset = dataStart + compressedSize;
  }
  return entries;
}
