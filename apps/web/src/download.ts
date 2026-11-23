import { ref } from "vue";

export type DownloadOption = {
  extension: string;
  href: string;
  name: string;
};

export type DownloadFile = {
  name: string;
  href: string;
  sizeBytes?: number;
};

export const downloadChoices = ref<DownloadOption[] | null>(null);

export function fileStem(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  return (dot > 0 ? base.slice(0, dot) : base).trim().toLowerCase();
}

export function isPdfFile(contentType: string, name: string): boolean {
  return contentType === "application/pdf" || name.toLowerCase().endsWith(".pdf");
}

export function fileExtension(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? name;
  const raw = base.includes(".") ? (base.split(".").pop() ?? "FILE").toUpperCase() : "FILE";
  return raw === "JPEG" ? "JPG" : raw.slice(0, 8);
}

export function formatsFor(name: string, href: string, others: DownloadFile[]): DownloadOption[] {
  const clicked = { name, href };
  const seen = new Set<string>();
  const options: DownloadOption[] = [];
  const key = fileStem(name);
  for (const item of [clicked, ...others]) {
    if (fileStem(item.name) !== key) {
      continue;
    }
    const extension = fileExtension(item.name);
    if (seen.has(extension)) {
      continue;
    }
    seen.add(extension);
    options.push({ extension, href: item.href, name: item.name });
  }
  const current = fileExtension(name);
  return options.sort((left, right) => {
    if (left.extension === current) {
      return -1;
    }
    if (right.extension === current) {
      return 1;
    }
    return left.extension.localeCompare(right.extension);
  });
}

export function openDownload(name: string, href: string, others: DownloadFile[]): void {
  beginDownload(formatsFor(name, href, others));
}

export function beginDownload(options: DownloadOption[]): void {
  if (options.length === 0) {
    return;
  }
  if (options.length === 1) {
    const only = options[0];
    if (only) {
      saveFile(only.href);
    }
    return;
  }
  downloadChoices.value = options;
}

export function pickDownload(option: DownloadOption): void {
  downloadChoices.value = null;
  saveFile(option.href);
}

export function cancelDownload(): void {
  downloadChoices.value = null;
}

function saveFile(href: string): void {
  const link = document.createElement("a");
  link.href = href;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
}
