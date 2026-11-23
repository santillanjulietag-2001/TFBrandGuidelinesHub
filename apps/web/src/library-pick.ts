export type LibraryPick = {
  id: string;
  name: string;
  file: { originalName: string } | null;
  link?: string | null;
  palette?: { role: string } | null;
  combination?: { label?: string; note?: string } | null;
  colors?: { label: string; value: string }[];
};

export function canPickLibraryAsset(asset: LibraryPick): boolean {
  return Boolean(asset.file || asset.link || asset.combination || asset.palette?.role === "member");
}

export function libraryPickHaystack(asset: LibraryPick, extra: string[] = []): string {
  return [
    asset.name,
    asset.file?.originalName ?? "",
    asset.link ?? "",
    asset.combination?.label ?? "",
    asset.combination?.note ?? "",
    ...(asset.colors ?? []).flatMap((row) => [row.label, row.value]),
    ...extra,
  ].join(" ").toLowerCase();
}
