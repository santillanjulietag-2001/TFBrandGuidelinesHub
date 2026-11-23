export type FileVersion = {
  originalName: string;
  sizeBytes: number;
};

const previewTypes = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/svg+xml"]);

const genericTypes = new Set([
  "",
  "application/octet-stream",
  "binary/octet-stream",
  "text/xml",
  "application/xml",
  "text/plain",
]);

export function inlineFileSrc(path: string, file?: FileVersion | null): string {
  const version = file ? "&v=" + encodeURIComponent(file.originalName + ":" + file.sizeBytes) : "";
  return path + "?inline=1" + version;
}

export function isPreviewImage(contentType: string, name = ""): boolean {
  const type = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  const normalized = type === "image/jpg" ? "image/jpeg" : type === "image/svg" ? "image/svg+xml" : type;
  if (previewTypes.has(normalized)) {
    return true;
  }
  return genericTypes.has(type) && /\.(png|jpe?g|gif|webp|svg)$/i.test(name);
}
