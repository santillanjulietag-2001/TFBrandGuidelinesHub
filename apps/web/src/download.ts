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

export type LogoFile = DownloadFile & { extension: string };

export type LogoGroup = {
  id: string;
  title: string;
  files: LogoFile[];
};

export type LogoSection = {
  id: string;
  title: string;
  groups: LogoGroup[];
};

export type LogoBundle = {
  id: string;
  sections: LogoSection[];
};

export const downloadChoices = ref<DownloadOption[] | null>(null);
export const logoBundle = ref<LogoBundle | null>(null);

const EXTENSION_ORDER = ["PNG", "JPG", "AI", "EPS", "PDF", "SVG", "WEBP", "GIF"];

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

type LockupRole = { family: string; medium: "digital" | "print"; background: boolean };

export function lockupRole(name: string): LockupRole | null {
  const stem = fileStem(name);
  if (!stem.includes("lockup")) {
    return null;
  }
  let rest = stem;
  let medium: LockupRole["medium"] = "digital";
  if (rest.endsWith("_cmyk")) {
    medium = "print";
    rest = rest.slice(0, -"_cmyk".length);
  }
  let background = false;
  const backgroundAt = rest.indexOf("_bg_");
  if (backgroundAt !== -1) {
    background = true;
    rest = rest.slice(0, backgroundAt);
  } else if (rest.endsWith("_rgb")) {
    rest = rest.slice(0, -"_rgb".length);
  } else if (medium === "digital") {
    return null;
  }
  if (!rest) {
    return null;
  }
  return { family: rest, medium, background };
}

export function logoBundleFor(name: string, href: string, others: DownloadFile[]): LogoBundle | null {
  const clicked = lockupRole(name);
  if (!clicked) {
    return null;
  }
  const seen = new Set<string>();
  const files: LogoFile[] = [];
  for (const item of [...others, { name, href }]) {
    const role = lockupRole(item.name);
    if (!role || role.family !== clicked.family) {
      continue;
    }
    const key = item.name.trim().toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    files.push({ ...item, extension: fileExtension(item.name) });
  }
  if (files.length < 2) {
    return null;
  }

  const buckets = new Map<string, LogoFile[]>();
  for (const file of files) {
    const role = lockupRole(file.name);
    if (!role) {
      continue;
    }
    const id = role.medium + (role.background ? "-bg" : "-clear");
    const list = buckets.get(id) ?? [];
    list.push(file);
    buckets.set(id, list);
  }

  const plan = [
    {
      id: "digital",
      title: "Downloads for Digital",
      groups: [
        { id: "digital-bg", title: "Downloads w/ Background (for Digital)" },
        { id: "digital-clear", title: "Downloads w/o Background (for Digital)" },
      ],
    },
    {
      id: "print",
      title: "Downloads for Printing",
      groups: [
        { id: "print-bg", title: "Downloads w/ Background (for Printing)" },
        { id: "print-clear", title: "Downloads w/o Background (for Printing)" },
      ],
    },
  ];

  const sections: LogoSection[] = [];
  for (const section of plan) {
    const groups: LogoGroup[] = [];
    for (const group of section.groups) {
      const list = buckets.get(group.id);
      if (!list || list.length === 0) {
        continue;
      }
      list.sort((left, right) => {
        const leftOrder = EXTENSION_ORDER.indexOf(left.extension);
        const rightOrder = EXTENSION_ORDER.indexOf(right.extension);
        const byExtension = (leftOrder === -1 ? 99 : leftOrder) - (rightOrder === -1 ? 99 : rightOrder);
        return byExtension || left.name.localeCompare(right.name);
      });
      groups.push({ id: group.id, title: group.title, files: list });
    }
    if (groups.length > 0) {
      sections.push({ id: section.id, title: section.title, groups });
    }
  }
  if (sections.length === 0) {
    return null;
  }
  return { id: clicked.family, sections };
}

export function openDownload(name: string, href: string, others: DownloadFile[]): void {
  const bundle = logoBundleFor(name, href, others);
  if (bundle) {
    downloadChoices.value = null;
    logoBundle.value = bundle;
    return;
  }
  logoBundle.value = null;
  beginDownload(formatsFor(name, href, others));
}

export function beginDownload(options: DownloadOption[]): void {
  logoBundle.value = null;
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

export function saveDownload(href: string): void {
  saveFile(href);
}

export function cancelDownload(): void {
  downloadChoices.value = null;
  logoBundle.value = null;
}

function saveFile(href: string): void {
  const link = document.createElement("a");
  link.href = href;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
}
