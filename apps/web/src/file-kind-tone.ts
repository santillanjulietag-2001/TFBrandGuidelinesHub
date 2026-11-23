export type FileKindTone = {
  background: string;
  color: string;
};

const TONES: Record<string, FileKindTone> = {
  AI: { background: "#e6dcf8", color: "#5c4580" },
  EPS: { background: "#f8e0cc", color: "#8a4e28" },
  PDF: { background: "#f8d5dc", color: "#8a3a4a" },
  PSD: { background: "#d5e0f8", color: "#3a4e80" },
  INDD: { background: "#f3d5ee", color: "#7a3470" },
  SVG: { background: "#d2f3ec", color: "#1f6a60" },
  PNG: { background: "#d8f3de", color: "#2e6a3c" },
  JPG: { background: "#d6e8f8", color: "#2e5678" },
  GIF: { background: "#f8f0c4", color: "#6e5e20" },
  WEBP: { background: "#e4f3c8", color: "#4e6820" },
  TIFF: { background: "#d8f0e4", color: "#2a6850" },
  TIF: { background: "#d8f0e4", color: "#2a6850" },
  FIG: { background: "#f8d5e6", color: "#8a3460" },
  SKETCH: { background: "#f8e8c4", color: "#6e5418" },
  PPTX: { background: "#f8d8cc", color: "#8a4030" },
  PPT: { background: "#f8d8cc", color: "#8a4030" },
  KEY: { background: "#d4e6f8", color: "#2a5278" },
  DOCX: { background: "#dce3f6", color: "#3a4878" },
  DOC: { background: "#dce3f6", color: "#3a4878" },
  MP4: { background: "#ddd6f6", color: "#4a3e78" },
  MOV: { background: "#ebd6f6", color: "#643878" },
  WEBM: { background: "#e4d8f4", color: "#5a3e74" },
  OTF: { background: "#f6e6d0", color: "#6a4e2c" },
  TTF: { background: "#f3e0d0", color: "#6a4630" },
  WOFF: { background: "#f6ebda", color: "#645438" },
  WOFF2: { background: "#f4e8d8", color: "#645438" },
  ZIP: { background: "#dce6ee", color: "#3e5260" },
  TXT: { background: "#f0ede0", color: "#5c5844" },
  TYPE: { background: "#f6f0c8", color: "#5e5818" },
  PACK: { background: "#d7f3c4", color: "#2f5a18" },
  LINK: { background: "#d0eef6", color: "#1e5e6c" },
  PALETTE: { background: "#e4f6cc", color: "#4a6418" },
  COMBINATION: { background: "#e4f6cc", color: "#4a6418" },
  MIX: { background: "#e4f6cc", color: "#4a6418" },
  FILE: { background: "#e8ede0", color: "#525848" },
};

const ALIASES: Record<string, string> = {
  JPEG: "JPG",
};

export const ASSET_TYPE_ORDER = [
  "PNG",
  "JPG",
  "SVG",
  "GIF",
  "WEBP",
  "TIFF",
  "PSD",
  "AI",
  "EPS",
  "PDF",
  "INDD",
  "FIG",
  "SKETCH",
  "PPTX",
  "KEY",
  "DOCX",
  "MP4",
  "MOV",
  "OTF",
  "TTF",
  "WOFF",
  "WOFF2",
  "ZIP",
  "TXT",
  "TYPE",
  "PACK",
  "LINK",
  "PALETTE",
  "COMBINATION",
];

export function presentAssetTypes(kinds: Iterable<string>): string[] {
  const present = new Set<string>();
  for (const kind of kinds) {
    if (kind) {
      present.add(kind);
    }
  }
  const extras = [...present].filter((kind) => !ASSET_TYPE_ORDER.includes(kind)).sort();
  return [...ASSET_TYPE_ORDER.filter((kind) => present.has(kind)), ...extras];
}

export function fileKindTone(kind: string): FileKindTone {
  const normalized = kind.trim().toUpperCase();
  const key = ALIASES[normalized] ?? normalized;
  return TONES[key] ?? hashedTone(key || "FILE");
}

function hashedTone(kind: string): FileKindTone {
  let hash = 2166136261;
  for (let index = 0; index < kind.length; index += 1) {
    hash ^= kind.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const hue = (hash >>> 0) % 360;
  return {
    background: "hsl(" + hue + " 48% 91%)",
    color: "hsl(" + hue + " 32% 34%)",
  };
}
