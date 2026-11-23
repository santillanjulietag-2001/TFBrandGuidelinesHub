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
  const type = source.type === "image/jpg" ? "image/jpeg" : (source.type || "image/png");
  const name = source.name.trim() || "Pasted image.png";
  return new File([source], name, { type, lastModified: source.lastModified });
}
