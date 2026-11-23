const previewTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "application/pdf",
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

export function servedContentType(contentType: string, filename: string): string {
  const type = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  const normalized = type === "image/jpg" ? "image/jpeg" : type === "image/svg" ? "image/svg+xml" : type;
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
