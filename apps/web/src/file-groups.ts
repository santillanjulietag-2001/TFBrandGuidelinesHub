export type FileGroup = { id: string; name: string; note?: string };

export type GroupedFile = { groupId?: string };

export const MAX_FILE_TABS = 40;

export const TAB_NOTE_MAX = 600;

type TabbedSections = Array<{ groups: FileGroup[] }>;

export function tabNoteKey(name: string): string {
  return name.trim().toLowerCase();
}

export function writeTabNote(sections: TabbedSections, name: string, note: string): void {
  const key = tabNoteKey(name);
  if (!key) {
    return;
  }
  const text = note.slice(0, TAB_NOTE_MAX);
  for (const section of sections) {
    for (const group of section.groups) {
      if (tabNoteKey(group.name) === key) {
        group.note = text;
      }
    }
  }
}

export function noteForTabName(sections: TabbedSections, name: string, exceptId = ""): string {
  const key = tabNoteKey(name);
  if (!key) {
    return "";
  }
  for (const section of sections) {
    for (const group of section.groups) {
      if (group.id === exceptId || tabNoteKey(group.name) !== key) {
        continue;
      }
      const note = (group.note ?? "").trim().slice(0, TAB_NOTE_MAX);
      if (note) {
        return note;
      }
    }
  }
  return "";
}

export function shareTabNotes(sections: TabbedSections): void {
  const notes = new Map<string, string>();
  for (const section of sections) {
    for (const group of section.groups) {
      const key = tabNoteKey(group.name);
      const note = (group.note ?? "").trim().slice(0, TAB_NOTE_MAX);
      if (key && note && !notes.has(key)) {
        notes.set(key, note);
      }
    }
  }
  for (const section of sections) {
    for (const group of section.groups) {
      const shared = notes.get(tabNoteKey(group.name)) ?? "";
      if (shared) {
        group.note = shared;
      } else {
        delete group.note;
      }
    }
  }
}

export function retargetTabNote(sections: TabbedSections, groupId: string, previousName: string): void {
  const group = sections.flatMap((section) => section.groups).find((item) => item.id === groupId);
  if (!group) {
    return;
  }
  const nextKey = tabNoteKey(group.name);
  if (!nextKey) {
    return;
  }
  const prevKey = tabNoteKey(previousName);
  if (prevKey === nextKey) {
    writeTabNote(sections, group.name, (group.note ?? "").trim() || noteForTabName(sections, group.name, group.id));
    return;
  }
  const existing = noteForTabName(sections, group.name, group.id);
  if (existing) {
    writeTabNote(sections, group.name, existing);
    return;
  }
  const previousStillUsed = prevKey !== "" && sections.some((section) => (
    section.groups.some((item) => item.id !== group.id && tabNoteKey(item.name) === prevKey)
  ));
  if (previousStillUsed) {
    delete group.note;
    return;
  }
  if ((group.note ?? "").trim()) {
    writeTabNote(sections, group.name, group.note ?? "");
  }
}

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
    .map((group) => {
      const note = (group.note ?? "").trim().slice(0, TAB_NOTE_MAX);
      return note
        ? { id: group.id, name: group.name.trim(), note }
        : { id: group.id, name: group.name.trim() };
    });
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
