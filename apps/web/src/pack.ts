export type PackedFile = {
  kind: "download" | "font";
  id: string;
  label: string;
  originalName: string;
};

export type PackedLink = {
  id: string;
  label: string;
  href: string;
};

export function packedLinks(asset: {
  downloads?: { id: string; name: string; href?: string | null }[];
} | null | undefined): PackedLink[] {
  return (asset?.downloads ?? []).flatMap((item) => (
    item.href ? [{ id: item.id, label: item.name, href: item.href }] : []
  ));
}

export function packedFiles(asset: {
  fonts?: { id: string; style: string; file: { originalName: string } | null }[];
  downloads?: { id: string; name: string; file: { originalName: string } | null }[];
} | null | undefined): PackedFile[] {
  const downloads = (asset?.downloads ?? []).flatMap((item) => (
    item.file ? [{ kind: "download" as const, id: item.id, label: item.name, originalName: item.file.originalName }] : []
  ));
  const fonts = (asset?.fonts ?? []).flatMap((item) => (
    item.file ? [{ kind: "font" as const, id: item.id, label: item.style, originalName: item.file.originalName }] : []
  ));
  return [...downloads, ...fonts];
}

export function zipFileName(name: string): string {
  const cleaned = name.trim().replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").slice(0, 80) || "download";
  const base = cleaned.toLowerCase().endsWith(".zip") ? cleaned.slice(0, -4).trim() || "download" : cleaned;
  return base + ".zip";
}

export function downloadExtensionLabel(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  const raw = dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
  if (!raw || raw.length > 8 || !/^[a-z0-9]+$/.test(raw)) {
    return "Download";
  }
  return "Download ." + raw;
}

export function archivePath(audience: "admin" | "library", assetId: string): string {
  return (audience === "admin" ? "/api/admin/assets/" : "/api/library/assets/") + assetId + "/archive";
}

export function packedFilePath(audience: "admin" | "library", assetId: string, file: PackedFile): string {
  const root = audience === "admin" ? "/api/admin/assets/" : "/api/library/assets/";
  const folder = file.kind === "font" ? "fonts" : "downloads";
  return root + assetId + "/" + folder + "/" + file.id + "/file";
}
