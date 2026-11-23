export type FileGroup = { id: string; name: string };

export type GroupedFile = { groupId?: string };

export const MAX_FILE_TABS = 40;

export function ensureTypeTab(
  groups: FileGroup[],
  kind: string,
  createId: () => string,
): { groups: FileGroup[]; groupId: string | null; limitReached: boolean } {
  const name = typeTabLabel(kind);
  if (!name) {
    return { groups, groupId: null, limitReached: false };
  }
  const existing = groups.find((group) => group.name.trim().toLowerCase() === name.toLowerCase());
  if (existing) {
    return { groups, groupId: existing.id, limitReached: false };
  }
  if (groups.length >= MAX_FILE_TABS) {
    return { groups, groupId: null, limitReached: true };
  }
  const group = { id: createId(), name };
  return { groups: [...groups, group], groupId: group.id, limitReached: false };
}

function typeTabLabel(kind: string): string {
  const raw = kind.trim().toUpperCase();
  if (!raw) {
    return "";
  }
  return (raw === "JPEG" ? "JPG" : raw).slice(0, 40);
}

export function tabsForFiles(groups: FileGroup[] | undefined): FileGroup[] {
  const named = (groups ?? [])
    .filter((group) => group.name.trim())
    .map((group) => ({ id: group.id, name: group.name.trim() }));
  if (named.length === 0) {
    return [];
  }
  return [{ id: "", name: "All" }, ...named];
}

export function filesForTab<T extends GroupedFile>(files: T[], tabs: FileGroup[], selected: string): T[] {
  if (tabs.length === 0) {
    return files;
  }
  const current = tabs.some((tab) => tab.id === selected) ? selected : tabs[0]?.id ?? "";
  if (!current) {
    return files;
  }
  return files.filter((file) => file.groupId === current);
}
