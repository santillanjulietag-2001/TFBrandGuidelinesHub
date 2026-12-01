export const sectionImageLimit = 12;

export function canAddSectionImage(imageCount: number): boolean {
  return imageCount < sectionImageLimit;
}

export type PictureCopySize = "small" | "medium" | "large";

let copied: File | null = null;
let copiedSize: PictureCopySize | undefined;
const listeners = new Set<() => void>();

export function copiedPictureFile(): File | null {
  return copied;
}

export function copiedPictureDisplaySize(): PictureCopySize | undefined {
  return copiedSize;
}

export function storeCopiedPicture(file: File, displaySize?: PictureCopySize): void {
  copied = file;
  copiedSize = displaySize;
  for (const listener of listeners) {
    listener();
  }
}

export function onCopiedPicture(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function picturePasteFile(source: File): File {
  const raw = source.type.split(";")[0]?.trim().toLowerCase() ?? "";
  const trimmed = source.name.trim();
  const nameHint = trimmed.toLowerCase();
  const type = raw === "image/jpg"
    ? "image/jpeg"
    : raw === "video/mov" || raw === "video/x-quicktime"
      ? "video/quicktime"
      : raw || (nameHint.endsWith(".mov") ? "video/quicktime" : nameHint.endsWith(".mp4") ? "video/mp4" : "image/png");
  const name = trimmed || (
    type === "video/quicktime" ? "Pasted video.mov" : type === "video/mp4" ? "Pasted video.mp4" : "Pasted image.png"
  );
  return new File([source], name, { type, lastModified: source.lastModified });
}
