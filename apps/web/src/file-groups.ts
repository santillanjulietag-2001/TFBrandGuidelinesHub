export type FileGroup = { id: string; name: string };

export type GroupedFile = { groupId?: string };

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
