import {
  collaborationNoteCounts,
  collaborationInbox,
  createCollaborationNote,
  deleteCollaborationNote,
  findValidSession,
  getAsset,
  getCollaborationNote,
  getGuidelinePage,
  getSampleBrand,
  listCategories,
  listAssetCollaborationNotes,
  listCollaborationNotes,
  listWorkspaceMembers,
  markCollaborationNotesRead,
  noteFiles,
  notePlaces,
  sectionTitle,
  setCollaborationNoteStatus,
  type AppDatabase,
  type CollaborationNote,
  type NoteFile,
  type NotePlace,
  type NoteTargetType,
} from "@tfhub/db";
import { z } from "zod";
import { noteListSchema, noteStatusSchema, noteWriteSchema } from "@tfhub/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { hashToken, readCookie } from "../auth/passwords.ts";

export function registerCollaborationRoutes(app: FastifyInstance, options: { db: AppDatabase }): void {
  app.get("/api/admin/notes/assets", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const brand = user ? await getSampleBrand(options.db) : null;
    if (!user || !brand) {
      return;
    }
    return collaborationNoteCounts(options.db, brand.id);
  });

  app.get("/api/admin/notes/inbox", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const inbox = await collaborationInbox(options.db, user.id);
    const presented = await presentNotes(options.db, [...inbox.assignments, ...inbox.mentions]);
    return {
      count: inbox.assignments.length + inbox.mentions.length,
      assignments: presented.slice(0, inbox.assignments.length),
      mentions: presented.slice(inbox.assignments.length),
      commented: inbox.commented.map((asset) => ({
        ...asset,
        latestAt: asset.latestAt.toISOString(),
      })),
    };
  });

  app.get("/api/admin/notes", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const query = noteListSchema.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ message: "Choose an asset, page, or section." });
    }
    const notes = await listCollaborationNotes(options.db, query.data.targetType, query.data.targetId);
    const peek = (request.query as { peek?: string }).peek === "1";
    if (!peek) {
      await markCollaborationNotesRead(options.db, user.id, notes.map((note) => note.id));
    }
    return presentNotes(options.db, notes);
  });

  app.post("/api/admin/notes/assets/list", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const body = z.object({
      assetIds: z.array(z.string().trim().min(1).max(80)).max(200),
    }).safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Choose the assets to open." });
    }
    return presentNotes(options.db, await listAssetCollaborationNotes(options.db, body.data.assetIds));
  });

  app.post("/api/admin/notes", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const brand = user ? await getSampleBrand(options.db) : null;
    if (!user || !brand) {
      return;
    }
    const body = noteWriteSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Write a short comment and choose where it belongs." });
    }
    const target = await resolveTarget(options.db, brand.id, body.data);
    if ("message" in target) {
      return reply.code(400).send({ message: target.message });
    }
    const members = await listWorkspaceMembers(options.db);
    const memberIds = new Set(members.map((member) => member.id));
    const mentionIds = [...new Set(body.data.mentionIds ?? [])];
    if (mentionIds.some((id) => !memberIds.has(id))) {
      return reply.code(400).send({ message: "Mention someone on the brand team." });
    }
    const assigneeId = body.data.assigneeId ?? null;
    if (assigneeId && !memberIds.has(assigneeId)) {
      return reply.code(400).send({ message: "Choose someone on the brand team." });
    }
    if (assigneeId && !mentionIds.includes(assigneeId)) {
      mentionIds.push(assigneeId);
    }
    const note = await createCollaborationNote(options.db, {
      brandId: brand.id,
      authorId: user.id,
      body: body.data.body,
      targetType: body.data.targetType,
      targetId: body.data.targetId,
      categoryId: target.categoryId,
      mentionIds,
      assigneeId,
    });
    reply.code(201);
    return presentOne(options.db, note);
  });

  app.post("/api/admin/notes/:id/status", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const brand = user ? await getSampleBrand(options.db) : null;
    if (!user || !brand) {
      return;
    }
    const body = noteStatusSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Choose whether the task is open or done." });
    }
    const current = await getCollaborationNote(options.db, (request.params as { id: string }).id);
    if (!current || current.brandId !== brand.id) {
      return reply.code(404).send({ message: "Note not found." });
    }
    if (!current.assigneeId) {
      return reply.code(400).send({ message: "This comment is not assigned to anyone." });
    }
    const note = await setCollaborationNoteStatus(options.db, current.id, body.data.status, user.id);
    if (!note) {
      return reply.code(404).send({ message: "Note not found." });
    }
    await markCollaborationNotesRead(options.db, user.id, [note.id]);
    return presentOne(options.db, note);
  });

  app.delete("/api/admin/notes/:id", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const brand = user ? await getSampleBrand(options.db) : null;
    if (!user || !brand) {
      return;
    }
    const current = await getCollaborationNote(options.db, (request.params as { id: string }).id);
    if (!current || current.brandId !== brand.id) {
      return reply.code(404).send({ message: "Note not found." });
    }
    if (current.authorId !== user.id) {
      return reply.code(403).send({ message: "You can remove your own comments." });
    }
    await deleteCollaborationNote(options.db, current.id);
    reply.code(204);
    return null;
  });
}

async function presentNotes(db: AppDatabase, notes: CollaborationNote[]) {
  const [places, files] = await Promise.all([notePlaces(db, notes), noteFiles(db, notes)]);
  return notes.map((note) => presentNote(note, places.get(note.id), files.get(note.id) ?? null));
}

async function presentOne(db: AppDatabase, note: CollaborationNote) {
  const [presented] = await presentNotes(db, [note]);
  return presented;
}

function presentNote(note: CollaborationNote, place: NotePlace | undefined, file: NoteFile | null) {
  return {
    id: note.id,
    authorId: note.authorId,
    body: note.body,
    targetType: note.targetType,
    targetId: note.targetId,
    categoryId: note.categoryId,
    mentionIds: note.mentionIds,
    assigneeId: note.assigneeId,
    status: note.status,
    createdAt: note.createdAt.toISOString(),
    resolvedAt: note.resolvedAt ? note.resolvedAt.toISOString() : null,
    file: note.targetType === "asset" ? file : null,
    place: place ?? { label: "Brand hub", href: "/admin" },
  };
}

async function resolveTarget(
  db: AppDatabase,
  brandId: string,
  input: { targetType: NoteTargetType; targetId: string; categoryId?: string },
): Promise<{ categoryId: string } | { message: string }> {
  if (input.targetType === "asset") {
    const asset = await getAsset(db, input.targetId);
    if (!asset || asset.brandId !== brandId) {
      return { message: "Asset not found." };
    }
    return { categoryId: asset.categoryId ?? "" };
  }
  const folders = await listCategories(db, brandId);
  if (input.targetType === "category") {
    if (!folders.some((category) => category.id === input.targetId)) {
      return { message: "Folder not found." };
    }
    return { categoryId: input.targetId };
  }
  const categoryId = input.categoryId?.trim() ?? "";
  if (!categoryId || !folders.some((category) => category.id === categoryId)) {
    return { message: "Choose the page this section belongs to." };
  }
  const page = await getGuidelinePage(db, categoryId);
  if (!page || !sectionTitle(page.document, input.targetId)) {
    return { message: "That section is not on this page." };
  }
  return { categoryId };
}

async function requireUser(request: FastifyRequest, reply: FastifyReply, options: { db: AppDatabase }) {
  const token = readCookie(request.headers.cookie);
  if (!token) {
    reply.code(401).send({ message: "Sign in required." });
    return null;
  }
  const found = await findValidSession(options.db, hashToken(token));
  if (!found) {
    reply.code(401).send({ message: "Sign in required." });
    return null;
  }
  return found.user;
}
