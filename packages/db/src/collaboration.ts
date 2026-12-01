import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { AppDatabase } from "./client.ts";
import {
  assetFiles,
  assets,
  categories,
  collaborationMentions,
  collaborationNotes,
  collaborationReads,
  guidelinePages,
} from "./schema.ts";

export type NoteTargetType = "asset" | "category" | "section";
export type NoteStatus = "note" | "open" | "done";

export type CollaborationNote = {
  id: string;
  brandId: string;
  authorId: string;
  body: string;
  targetType: NoteTargetType;
  targetId: string;
  categoryId: string;
  mentionIds: string[];
  assigneeId: string | null;
  status: NoteStatus;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
  resolvedBy: string | null;
};

export type NotePlace = {
  label: string;
  href: string;
};

export type NoteFile = {
  originalName: string;
  contentType: string;
  sizeBytes: number;
};

export type CommentedAsset = {
  id: string;
  name: string;
  href: string;
  notes: number;
  open: number;
  latestBody: string;
  latestAt: Date;
  file: NoteFile | null;
};

type NoteRow = typeof collaborationNotes.$inferSelect;

function asTarget(value: string): NoteTargetType {
  if (value === "asset" || value === "category" || value === "section") {
    return value;
  }
  return "asset";
}

function asStatus(value: string): NoteStatus {
  if (value === "note" || value === "open" || value === "done") {
    return value;
  }
  return "note";
}

async function mentionMap(db: AppDatabase, noteIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (noteIds.length === 0) {
    return map;
  }
  const rows = await db.select().from(collaborationMentions).where(inArray(collaborationMentions.noteId, noteIds));
  for (const row of rows) {
    const list = map.get(row.noteId) ?? [];
    list.push(row.userId);
    map.set(row.noteId, list);
  }
  return map;
}

function present(row: NoteRow, mentionIds: string[]): CollaborationNote {
  return {
    id: row.id,
    brandId: row.brandId,
    authorId: row.authorId,
    body: row.body,
    targetType: asTarget(row.targetType),
    targetId: row.targetId,
    categoryId: row.categoryId,
    mentionIds,
    assigneeId: row.assigneeId,
    status: asStatus(row.status),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    resolvedAt: row.resolvedAt,
    resolvedBy: row.resolvedBy,
  };
}

async function presentRows(db: AppDatabase, rows: NoteRow[]): Promise<CollaborationNote[]> {
  const mentions = await mentionMap(db, rows.map((row) => row.id));
  return rows.map((row) => present(row, mentions.get(row.id) ?? []));
}

export async function getCollaborationNote(db: AppDatabase, id: string): Promise<CollaborationNote | null> {
  const rows = await db.select().from(collaborationNotes).where(eq(collaborationNotes.id, id));
  const row = rows[0];
  if (!row) {
    return null;
  }
  const notes = await presentRows(db, [row]);
  return notes[0] ?? null;
}

export async function createCollaborationNote(
  db: AppDatabase,
  input: {
    brandId: string;
    authorId: string;
    body: string;
    targetType: NoteTargetType;
    targetId: string;
    categoryId: string;
    mentionIds: string[];
    assigneeId: string | null;
  },
): Promise<CollaborationNote> {
  const now = new Date();
  const id = randomUUID();
  const mentionIds = [...new Set(input.mentionIds)];
  const status: NoteStatus = input.assigneeId ? "open" : "note";
  await db.insert(collaborationNotes).values({
    id,
    brandId: input.brandId,
    authorId: input.authorId,
    body: input.body,
    targetType: input.targetType,
    targetId: input.targetId,
    categoryId: input.categoryId,
    assigneeId: input.assigneeId,
    status,
    createdAt: now,
    updatedAt: now,
    resolvedAt: null,
    resolvedBy: null,
  });
  if (mentionIds.length > 0) {
    await db.insert(collaborationMentions).values(
      mentionIds.map((userId) => ({
        id: id + ":" + userId,
        noteId: id,
        userId,
      })),
    );
  }
  return {
    id,
    brandId: input.brandId,
    authorId: input.authorId,
    body: input.body,
    targetType: input.targetType,
    targetId: input.targetId,
    categoryId: input.categoryId,
    mentionIds,
    assigneeId: input.assigneeId,
    status,
    createdAt: now,
    updatedAt: now,
    resolvedAt: null,
    resolvedBy: null,
  };
}

export type NoteCount = { notes: number; open: number };

function tallyNotes(rows: { targetId: string; status: string }[]): Record<string, NoteCount> {
  const counts: Record<string, NoteCount> = {};
  for (const row of rows) {
    const current = counts[row.targetId] ?? { notes: 0, open: 0 };
    current.notes += 1;
    if (row.status === "open") {
      current.open += 1;
    }
    counts[row.targetId] = current;
  }
  return counts;
}

export async function collaborationNoteCounts(
  db: AppDatabase,
  brandId: string,
): Promise<{ assets: Record<string, NoteCount>; places: Record<string, NoteCount> }> {
  const rows = await db
    .select({
      targetId: collaborationNotes.targetId,
      targetType: collaborationNotes.targetType,
      status: collaborationNotes.status,
    })
    .from(collaborationNotes)
    .where(eq(collaborationNotes.brandId, brandId));
  return {
    assets: tallyNotes(rows.filter((row) => row.targetType === "asset")),
    places: tallyNotes(rows.filter((row) => row.targetType !== "asset")),
  };
}

export async function assetNoteCounts(db: AppDatabase, brandId: string): Promise<Record<string, NoteCount>> {
  return (await collaborationNoteCounts(db, brandId)).assets;
}

export async function listCollaborationNotes(
  db: AppDatabase,
  targetType: NoteTargetType,
  targetId: string,
): Promise<CollaborationNote[]> {
  const rows = await db
    .select()
    .from(collaborationNotes)
    .where(and(eq(collaborationNotes.targetType, targetType), eq(collaborationNotes.targetId, targetId)));
  const notes = await presentRows(db, rows);
  return notes.sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime());
}

export async function listAssetCollaborationNotes(db: AppDatabase, assetIds: string[]): Promise<CollaborationNote[]> {
  const ids = [...new Set(assetIds.filter(Boolean))].slice(0, 200);
  if (ids.length === 0) {
    return [];
  }
  const rows = await db
    .select()
    .from(collaborationNotes)
    .where(and(eq(collaborationNotes.targetType, "asset"), inArray(collaborationNotes.targetId, ids)));
  const notes = await presentRows(db, rows);
  return notes.sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime());
}

export async function deleteCollaborationNote(db: AppDatabase, id: string): Promise<boolean> {
  const rows = await db.select().from(collaborationNotes).where(eq(collaborationNotes.id, id));
  if (!rows[0]) {
    return false;
  }
  await db.delete(collaborationMentions).where(eq(collaborationMentions.noteId, id));
  await db.delete(collaborationReads).where(eq(collaborationReads.noteId, id));
  await db.delete(collaborationNotes).where(eq(collaborationNotes.id, id));
  return true;
}

export async function setCollaborationNoteStatus(
  db: AppDatabase,
  id: string,
  status: "open" | "done",
  actorId: string,
): Promise<CollaborationNote | null> {
  const current = await getCollaborationNote(db, id);
  if (!current || !current.assigneeId) {
    return null;
  }
  const now = new Date();
  await db
    .update(collaborationNotes)
    .set({
      status,
      updatedAt: now,
      resolvedAt: status === "done" ? now : null,
      resolvedBy: status === "done" ? actorId : null,
    })
    .where(eq(collaborationNotes.id, id));
  return {
    ...current,
    status,
    updatedAt: now,
    resolvedAt: status === "done" ? now : null,
    resolvedBy: status === "done" ? actorId : null,
  };
}

export async function markCollaborationNotesRead(db: AppDatabase, userId: string, noteIds: string[]): Promise<void> {
  const unique = [...new Set(noteIds)];
  if (unique.length === 0) {
    return;
  }
  const existing = await db
    .select()
    .from(collaborationReads)
    .where(and(eq(collaborationReads.userId, userId), inArray(collaborationReads.noteId, unique)));
  const seen = new Set(existing.map((row) => row.noteId));
  const fresh = unique.filter((noteId) => !seen.has(noteId));
  if (fresh.length === 0) {
    return;
  }
  const now = new Date();
  await db.insert(collaborationReads).values(
    fresh.map((noteId) => ({
      id: userId + ":" + noteId,
      userId,
      noteId,
      readAt: now,
    })),
  );
}

export async function collaborationInbox(
  db: AppDatabase,
  userId: string,
): Promise<{ assignments: CollaborationNote[]; mentions: CollaborationNote[]; commented: CommentedAsset[] }> {
  const assignedRows = await db
    .select()
    .from(collaborationNotes)
    .where(and(eq(collaborationNotes.assigneeId, userId), eq(collaborationNotes.status, "open")));
  const mentionRows = await db.select().from(collaborationMentions).where(eq(collaborationMentions.userId, userId));
  const mentionedIds = mentionRows.map((row) => row.noteId);
  const mentionedRows = mentionedIds.length
    ? await db.select().from(collaborationNotes).where(inArray(collaborationNotes.id, mentionedIds))
    : [];
  const readRows = await db.select().from(collaborationReads).where(eq(collaborationReads.userId, userId));
  const read = new Set(readRows.map((row) => row.noteId));
  const assignments = (await presentRows(db, assignedRows)).sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
  const openIds = new Set(assignments.map((note) => note.id));
  const mentions = (
    await presentRows(
      db,
      mentionedRows.filter((row) => row.authorId !== userId && !read.has(row.id) && !openIds.has(row.id)),
    )
  ).sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
  const commented = await commentedAssets(db, userId);
  return { assignments, mentions, commented };
}

async function commentedAssets(db: AppDatabase, userId: string): Promise<CommentedAsset[]> {
  const rows = await db
    .select()
    .from(collaborationNotes)
    .where(and(eq(collaborationNotes.authorId, userId), eq(collaborationNotes.targetType, "asset")));
  if (rows.length === 0) {
    return [];
  }
  const assetIds = [...new Set(rows.map((row) => row.targetId))];
  const assetRows = await db
    .select({ id: assets.id, name: assets.name, deletedAt: assets.deletedAt })
    .from(assets)
    .where(inArray(assets.id, assetIds));
  const live = new Map(assetRows.filter((asset) => !asset.deletedAt).map((asset) => [asset.id, asset.name]));
  const liveIds = [...live.keys()];
  const fileRows = liveIds.length
    ? await db
        .select({
          assetId: assetFiles.assetId,
          originalName: assetFiles.originalName,
          contentType: assetFiles.contentType,
          sizeBytes: assetFiles.sizeBytes,
        })
        .from(assetFiles)
        .where(inArray(assetFiles.assetId, liveIds))
    : [];
  const files = new Map(
    fileRows.map((file) => [
      file.assetId,
      { originalName: file.originalName, contentType: file.contentType, sizeBytes: file.sizeBytes },
    ]),
  );
  const grouped = new Map<string, CommentedAsset>();
  const newestFirst = [...rows].sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
  for (const row of newestFirst) {
    const name = live.get(row.targetId);
    if (!name) {
      continue;
    }
    const current = grouped.get(row.targetId);
    if (!current) {
      grouped.set(row.targetId, {
        id: row.targetId,
        name,
        href: "/admin/assets/" + encodeURIComponent(row.targetId) + "?note=" + encodeURIComponent(row.id),
        notes: 1,
        open: row.status === "open" ? 1 : 0,
        latestBody: row.body,
        latestAt: row.createdAt,
        file: files.get(row.targetId) ?? null,
      });
      continue;
    }
    current.notes += 1;
    if (row.status === "open") {
      current.open += 1;
    }
  }
  return [...grouped.values()];
}

type SectionHeading = { id: string; title: string };

export function sectionHeadings(document: string): SectionHeading[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(document);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== "object" || !("sections" in parsed) || !Array.isArray(parsed.sections)) {
    return [];
  }
  const headings: SectionHeading[] = [];
  for (const section of parsed.sections) {
    if (!section || typeof section !== "object" || !("id" in section) || typeof section.id !== "string" || !section.id) {
      continue;
    }
    const title = "title" in section && typeof section.title === "string" ? section.title.trim() : "";
    headings.push({ id: section.id, title: title || "Untitled section" });
  }
  return headings;
}

export function sectionTitle(document: string, sectionId: string): string | null {
  return sectionHeadings(document).find((section) => section.id === sectionId)?.title ?? null;
}

function placeHref(note: CollaborationNote): string {
  const noteQuery = "note=" + encodeURIComponent(note.id);
  if (note.targetType === "asset") {
    return "/admin/assets/" + encodeURIComponent(note.targetId) + "?" + noteQuery;
  }
  const folder = "folder=" + encodeURIComponent(note.targetType === "category" ? note.targetId : note.categoryId);
  if (note.targetType === "section") {
    return "/admin?" + folder + "&section=" + encodeURIComponent(note.targetId) + "&" + noteQuery;
  }
  return "/admin?" + folder + "&" + noteQuery;
}

export async function noteFiles(db: AppDatabase, notes: CollaborationNote[]): Promise<Map<string, NoteFile | null>> {
  const assetIds = [...new Set(notes.filter((note) => note.targetType === "asset").map((note) => note.targetId))];
  const fileRows = assetIds.length
    ? await db
        .select({
          assetId: assetFiles.assetId,
          originalName: assetFiles.originalName,
          contentType: assetFiles.contentType,
          sizeBytes: assetFiles.sizeBytes,
        })
        .from(assetFiles)
        .where(inArray(assetFiles.assetId, assetIds))
    : [];
  const byAsset = new Map(
    fileRows.map((file) => [
      file.assetId,
      { originalName: file.originalName, contentType: file.contentType, sizeBytes: file.sizeBytes },
    ]),
  );
  const files = new Map<string, NoteFile | null>();
  for (const note of notes) {
    if (note.targetType !== "asset") {
      continue;
    }
    files.set(note.id, byAsset.get(note.targetId) ?? null);
  }
  return files;
}

export async function notePlaces(db: AppDatabase, notes: CollaborationNote[]): Promise<Map<string, NotePlace>> {
  const assetIds = [...new Set(notes.filter((note) => note.targetType === "asset").map((note) => note.targetId))];
  const categoryIds = [
    ...new Set(
      notes
        .map((note) => (note.targetType === "category" ? note.targetId : note.categoryId))
        .filter((id) => id.length > 0),
    ),
  ];
  const pageIds = [...new Set(notes.filter((note) => note.targetType === "section" && note.categoryId).map((note) => note.categoryId))];
  const assetRows = assetIds.length
    ? await db.select({ id: assets.id, name: assets.name }).from(assets).where(inArray(assets.id, assetIds))
    : [];
  const categoryRows = categoryIds.length
    ? await db.select({ id: categories.id, name: categories.name }).from(categories).where(inArray(categories.id, categoryIds))
    : [];
  const pages = pageIds.length
    ? await db.select().from(guidelinePages).where(inArray(guidelinePages.categoryId, pageIds))
    : [];
  const assetName = new Map(assetRows.map((row) => [row.id, row.name]));
  const categoryName = new Map(categoryRows.map((row) => [row.id, row.name]));
  const sectionName = new Map<string, string>();
  for (const page of pages) {
    for (const section of sectionHeadings(page.document)) {
      sectionName.set(page.categoryId + ":" + section.id, section.title);
    }
  }

  const places = new Map<string, NotePlace>();
  for (const note of notes) {
    let label = "Brand hub";
    if (note.targetType === "asset") {
      label = assetName.get(note.targetId) || "Asset";
    } else if (note.targetType === "category") {
      const name = categoryName.get(note.targetId);
      label = name ? name + " page" : "Page";
    } else {
      const title = sectionName.get(note.categoryId + ":" + note.targetId) || "Section";
      const page = categoryName.get(note.categoryId);
      label = page ? title + " · " + page : title;
    }
    places.set(note.id, { label, href: placeHref(note) });
  }
  return places;
}
