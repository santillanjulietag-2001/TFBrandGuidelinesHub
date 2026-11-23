import type { PictureDisplaySize } from "@tfhub/shared";

export const pictureDisplaySizes = ["small", "medium", "large"] as const satisfies readonly PictureDisplaySize[];

export function pictureDisplaySize(value: unknown): PictureDisplaySize {
  return value === "small" || value === "medium" || value === "large" ? value : "large";
}

export function pictureSizeLabel(value: unknown): string {
  const size = pictureDisplaySize(value);
  if (size === "small") {
    return "Small";
  }
  if (size === "medium") {
    return "Medium";
  }
  return "Large";
}

export function pictureSizeNote(value: unknown): string {
  const size = pictureDisplaySize(value);
  if (size === "small") {
    return "Compact. A shape or mark stays out of the way.";
  }
  if (size === "medium") {
    return "Clear, without taking over the section.";
  }
  return "Half the section. This is the wide size used until now.";
}

export function pictureFrameClass(value: unknown): string {
  const size = pictureDisplaySize(value);
  if (size === "small") {
    return "w-40 max-w-full shrink-0";
  }
  if (size === "medium") {
    return "w-80 max-w-full shrink-0";
  }
  return "w-full shrink-0 sm:w-[calc(50%-0.375rem)]";
}
