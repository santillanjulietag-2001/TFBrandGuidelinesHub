export type CommentedAsset = {
  id: string;
  name: string;
  href: string;
  notes: number;
  open: number;
  latestBody: string;
  latestAt: string;
  file: { originalName: string; contentType: string; sizeBytes: number } | null;
};

export type CollaborationNote = {
  id: string;
  authorId: string;
  body: string;
  targetType: "asset" | "category" | "section";
  targetId: string;
  categoryId: string;
  mentionIds: string[];
  assigneeId: string | null;
  status: "note" | "open" | "done";
  createdAt: string;
  resolvedAt: string | null;
  file: { originalName: string; contentType: string; sizeBytes: number } | null;
  place: { label: string; href: string };
};

export type NoteBodyPart =
  | { type: "text"; text: string }
  | { type: "mention"; userId: string; label: string };

const MENTION_TAIL = /[\s.,!?;:)\]'"]/;

function mentionAt(text: string, label: string, from: number): number {
  let at = text.indexOf(label, from);
  while (at !== -1) {
    const next = text[at + label.length] ?? "";
    if (!next || MENTION_TAIL.test(next)) {
      return at;
    }
    at = text.indexOf(label, at + label.length);
  }
  return -1;
}

export function noteBodyParts(
  body: string,
  mentionIds: string[],
  members: { id: string; name: string }[],
): NoteBodyPart[] {
  const names = members
    .filter((member) => mentionIds.includes(member.id) && member.name.trim())
    .map((member) => ({ userId: member.id, label: "@" + member.name.trim() }))
    .sort((left, right) => right.label.length - left.label.length);
  if (names.length === 0 || !body) {
    return body ? [{ type: "text", text: body }] : [];
  }

  const parts: NoteBodyPart[] = [];
  let rest = body;
  while (rest.length > 0) {
    let foundAt = -1;
    let found: { userId: string; label: string } | null = null;
    for (const name of names) {
      const at = mentionAt(rest, name.label, 0);
      if (at === -1) {
        continue;
      }
      if (foundAt === -1 || at < foundAt || (at === foundAt && name.label.length > (found?.label.length ?? 0))) {
        foundAt = at;
        found = name;
      }
    }
    if (!found || foundAt === -1) {
      parts.push({ type: "text", text: rest });
      break;
    }
    if (foundAt > 0) {
      parts.push({ type: "text", text: rest.slice(0, foundAt) });
    }
    parts.push({ type: "mention", userId: found.userId, label: found.label });
    rest = rest.slice(foundAt + found.label.length);
  }
  return parts;
}

export function mentionQuery(value: string, caret: number): { start: number; query: string } | null {
  const before = value.slice(0, caret);
  const match = /(^|\s)@([^\s@]*)$/.exec(before);
  if (!match) {
    return null;
  }
  const query = match[2] ?? "";
  return { start: caret - query.length - 1, query };
}

export type NoteCount = { notes: number; open: number };

export function noteCountMark(count: NoteCount | undefined): { label: string; task: boolean } | null {
  if (!count || count.notes < 1) {
    return null;
  }
  const notes = count.notes === 1 ? "1 comment" : count.notes + " comments";
  const tasks = count.open === 1 ? "1 task" : count.open + " tasks";
  if (count.open < 1) {
    return { label: notes, task: false };
  }
  if (count.open === count.notes) {
    return { label: tasks, task: true };
  }
  return { label: notes + " · " + tasks, task: true };
}

export function sumNoteCounts(counts: (NoteCount | undefined)[]): NoteCount {
  let notes = 0;
  let open = 0;
  for (const count of counts) {
    notes += count?.notes ?? 0;
    open += count?.open ?? 0;
  }
  return { notes, open };
}

export function noteWhen(iso: string, now = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) {
    return "";
  }
  const minutes = Math.round((now - then) / 60000);
  if (minutes < 1) {
    return "Just now";
  }
  if (minutes < 60) {
    return minutes + "m ago";
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return hours + "h ago";
  }
  const days = Math.round(hours / 24);
  if (days < 7) {
    return days + "d ago";
  }
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
