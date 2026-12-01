const previewTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "application/pdf",
  "video/mp4",
]);

const storedPictureTypes = new Map([
  ["image/jpeg", "image/jpeg"],
  ["image/jpg", "image/jpeg"],
  ["image/png", "image/png"],
  ["image/gif", "image/gif"],
  ["image/webp", "image/webp"],
  ["video/mp4", "video/mp4"],
  ["video/quicktime", "video/quicktime"],
  ["video/mov", "video/quicktime"],
  ["video/x-quicktime", "video/quicktime"],
]);

const genericTypes = new Set([
  "",
  "application/octet-stream",
  "binary/octet-stream",
  "text/xml",
  "application/xml",
  "text/plain",
  "image/svg",
]);

export function firstHeader(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

export function pagePictureType(contentType: string, filename: string): string {
  const type = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  const fromName = pictureTypeFromName(filename);
  const fromType = storedPictureTypes.get(type) ?? "";
  if (fromName && (genericTypes.has(type) || !fromType || fromName.startsWith("video/") || fromType.startsWith("video/"))) {
    return fromName;
  }
  return fromType;
}

export function videoRange(bytes: Uint8Array, rangeHeader: string | undefined): {
  statusCode: 200 | 206 | 416;
  body: Buffer;
  contentRange?: string;
} {
  const body = Buffer.from(bytes);
  const header = rangeHeader?.trim() ?? "";
  if (!header || header.includes(",")) {
    return { statusCode: 200, body };
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  const total = body.length;
  if (!match || (match[1] === "" && match[2] === "")) {
    return { statusCode: 416, body: Buffer.alloc(0), contentRange: "bytes */" + total };
  }
  let start: number;
  let end: number;
  if (match[1] === "") {
    const suffix = Number(match[2]);
    if (!Number.isInteger(suffix) || suffix <= 0) {
      return { statusCode: 416, body: Buffer.alloc(0), contentRange: "bytes */" + total };
    }
    start = Math.max(total - suffix, 0);
    end = total - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? total - 1 : Number(match[2]);
  }
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || start >= total) {
    return { statusCode: 416, body: Buffer.alloc(0), contentRange: "bytes */" + total };
  }
  end = Math.min(end, total - 1);
  return {
    statusCode: 206,
    body: body.subarray(start, end + 1),
    contentRange: "bytes " + start + "-" + end + "/" + total,
  };
}

type FileReply = {
  header(name: string, value: string): unknown;
  code(statusCode: number): unknown;
  send(payload: Buffer): unknown;
};

export function replyWithFile(
  reply: FileReply,
  bytes: Uint8Array,
  contentType: string,
  filename: string,
  disposition: "inline" | "attachment",
  rangeHeader?: string,
): unknown {
  const type = servedContentType(contentType, filename);
  reply.header("x-content-type-options", "nosniff");
  reply.header("content-type", type);
  reply.header("content-disposition", contentDisposition(disposition, filename));
  if (!type.startsWith("video/")) {
    return reply.send(Buffer.from(bytes));
  }
  reply.header("accept-ranges", "bytes");
  const ranged = videoRange(bytes, rangeHeader);
  if (ranged.contentRange) {
    reply.header("content-range", ranged.contentRange);
  }
  if (ranged.statusCode !== 200) {
    reply.code(ranged.statusCode);
  }
  return reply.send(ranged.body);
}

export function servedContentType(contentType: string, filename: string): string {
  const type = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  const normalized = type === "image/jpg" ? "image/jpeg" : type === "image/svg" ? "image/svg+xml" : type;
  if (pagePictureType(normalized, filename).startsWith("video/")) {
    return "video/mp4";
  }
  if (previewTypes.has(normalized)) {
    return normalized;
  }
  const fromName = genericTypes.has(normalized) ? typeFromName(filename) : "";
  if (fromName) {
    return fromName;
  }
  if (filename.toLowerCase().endsWith(".pdf")) {
    return "application/pdf";
  }
  return normalized || "application/octet-stream";
}

export function canPreviewFile(contentType: string, filename: string): boolean {
  return previewTypes.has(servedContentType(contentType, filename));
}

export function contentDisposition(kind: "inline" | "attachment", filename: string): string {
  const base = basename(filename);
  const ascii = asciiFileName(base);
  const header = kind + '; filename="' + ascii + '"';
  if (ascii === base) {
    return header;
  }
  return header + "; filename*=UTF-8''" + rfc5987(base);
}

function pictureTypeFromName(filename: string): string {
  const name = filename.toLowerCase();
  if (name.endsWith(".png")) {
    return "image/png";
  }
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) {
    return "image/jpeg";
  }
  if (name.endsWith(".gif")) {
    return "image/gif";
  }
  if (name.endsWith(".webp")) {
    return "image/webp";
  }
  if (name.endsWith(".mp4")) {
    return "video/mp4";
  }
  if (name.endsWith(".mov")) {
    return "video/quicktime";
  }
  return "";
}

function typeFromName(filename: string): string {
  const name = filename.toLowerCase();
  if (name.endsWith(".svg")) {
    return "image/svg+xml";
  }
  if (name.endsWith(".png")) {
    return "image/png";
  }
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) {
    return "image/jpeg";
  }
  if (name.endsWith(".gif")) {
    return "image/gif";
  }
  if (name.endsWith(".webp")) {
    return "image/webp";
  }
  if (name.endsWith(".pdf")) {
    return "application/pdf";
  }
  return "";
}

function basename(filename: string): string {
  const base = filename.replaceAll("\\", "/").split("/").pop()?.trim() ?? "";
  return base || "file";
}

function asciiFileName(filename: string): string {
  let cleaned = "";
  for (const char of filename) {
    const code = char.charCodeAt(0);
    if (char === '"' || char === "\\" || char === "\r" || char === "\n") {
      continue;
    }
    if (code === 0x09 || (code >= 0x20 && code <= 0x7e) || (code >= 0x80 && code <= 0xff)) {
      cleaned += char;
    }
  }
  return cleaned.trim().slice(0, 180) || "file";
}

function rfc5987(value: string): string {
  return encodeURIComponent(value).replace(/['()*]/g, (char) => "%" + char.charCodeAt(0).toString(16).toUpperCase());
}
