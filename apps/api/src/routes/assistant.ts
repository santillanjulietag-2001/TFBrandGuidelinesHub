import { randomUUID } from "node:crypto";
import { findValidSession, createAssistantSource, deleteAssistantSource, getGuidelinePage, getSampleBrand, listAssistantSources, listCategories, type AppDatabase } from "@tfhub/db";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { hashToken, readCookie } from "../auth/passwords.ts";
import { resolveAssistant } from "../assistant/answer.ts";
import type { AssistantCompletion } from "../assistant/model.ts";
import { guidelineText, loadAssistantMaterial } from "../assistant/knowledge.ts";
import { readUploadedText } from "../assistant/read-file-text.ts";
import type { FileStorage } from "../storage/file-storage.ts";

const maxFileBytes = 20 * 1024 * 1024;
const pageSourceType = "application/x-tfhub-page";

const messageSchema = z.object({
  message: z.string().trim().min(1).max(500),
});

const pageSchema = z.object({
  categoryId: z.string().trim().min(1).max(80),
});

type AssistantOptions = {
  db: AppDatabase;
  storage: FileStorage;
  complete?: AssistantCompletion;
};

export function registerAssistantRoutes(app: FastifyInstance, options: AssistantOptions): void {
  app.get("/api/admin/assistant", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const material = await loadAssistantMaterial(options.db);
    const files = await listAssistantSources(options.db);
    const brand = await getSampleBrand(options.db);
    const categories = brand ? await listCategories(options.db, brand.id) : [];
    const addedPages = new Set(files.flatMap((file) => pageCategoryId(file.storageKey) ? [pageCategoryId(file.storageKey)] : []));
    const included = new Set(material.pages.map((page) => page.categoryId));
    return {
      pages: material.pages,
      pageChoices: categories
        .map((category) => ({
          categoryId: category.id,
          name: category.name,
          state: included.has(category.id) ? "included" as const : addedPages.has(category.id) ? "added" as const : "available" as const,
        }))
        .sort((left, right) => left.name.localeCompare(right.name)),
      files: files.map((file) => ({
        id: file.id,
        name: file.name,
        originalName: file.originalName,
        sizeBytes: file.sizeBytes,
        createdAt: file.createdAt.getTime(),
        kind: file.contentType === pageSourceType ? "page" as const : "file" as const,
      })),
    };
  });

  app.post("/api/admin/assistant/files", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    let uploaded;
    try {
      uploaded = await request.file({ limits: { fileSize: maxFileBytes } });
    } catch {
      return reply.code(413).send({ message: "The file is too large. The limit is 20 MB." });
    }
    if (!uploaded) {
      return reply.code(400).send({ message: "Choose a file to upload." });
    }
    const body = await uploaded.toBuffer();
    if (uploaded.file.truncated || body.byteLength > maxFileBytes) {
      return reply.code(413).send({ message: "The file is too large. The limit is 20 MB." });
    }
    const filename = safeFileName(uploaded.filename);
    const contentType = uploaded.mimetype || "application/octet-stream";
    let text: string | null = null;
    try {
      text = await readUploadedText(filename, contentType, body);
    } catch {
      return reply.code(400).send({ message: "This file could not be read." });
    }
    if (!text) {
      return reply.code(400).send({ message: "This file has no readable text. AskForkie can use text, PDF, Word, PowerPoint and Excel files." });
    }
    const stored = await options.storage.put({
      key: "objects/" + randomUUID(),
      body,
      contentType,
    });
    try {
      const created = await createAssistantSource(options.db, {
        name: filename.replace(/\.[^.]+$/, "") || filename,
        storageKey: stored.key,
        originalName: filename,
        contentType,
        sizeBytes: stored.size,
        textContent: text,
      });
      return presentSource(created);
    } catch (error) {
      await options.storage.delete(stored.key).catch(() => undefined);
      throw error;
    }
  });

  app.post("/api/admin/assistant/pages", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const parsed = pageSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ message: "Choose a page from this site." });
    }
    const brand = await getSampleBrand(options.db);
    const categories = brand ? await listCategories(options.db, brand.id) : [];
    const category = categories.find((item) => item.id === parsed.data.categoryId);
    if (!category) {
      return reply.code(404).send({ message: "That page is not on this site." });
    }
    const material = await loadAssistantMaterial(options.db);
    if (material.pages.some((page) => page.categoryId === category.id)) {
      return reply.code(409).send({ message: "This page is already included because it is published." });
    }
    const existing = (await listAssistantSources(options.db)).find((source) => pageCategoryId(source.storageKey) === category.id);
    if (existing) {
      return reply.code(409).send({ message: "This page is already added." });
    }
    const page = await getGuidelinePage(options.db, category.id);
    const text = guidelineText(page?.document ?? "");
    if (text.length < 20) {
      return reply.code(400).send({ message: "This page has no text for AskForkie yet." });
    }
    const body = Buffer.from(text);
    const stored = await options.storage.put({
      key: "assistant-pages/" + category.id,
      body,
      contentType: pageSourceType,
    });
    try {
      const created = await createAssistantSource(options.db, {
        name: category.name,
        storageKey: stored.key,
        originalName: category.name,
        contentType: pageSourceType,
        sizeBytes: stored.size,
        textContent: text.slice(0, 100_000),
      });
      return presentSource(created);
    } catch (error) {
      await options.storage.delete(stored.key).catch(() => undefined);
      throw error;
    }
  });

  app.delete("/api/admin/assistant/files/:id", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const id = (request.params as { id: string }).id;
    const removed = await deleteAssistantSource(options.db, id);
    if (!removed) {
      return reply.code(404).send({ message: "Source not found." });
    }
    await options.storage.delete(removed.storageKey).catch(() => undefined);
    reply.code(204);
    return null;
  });

  app.post("/api/library/assistant", async (request, reply) => {
    const parsed = messageSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ message: "Write a question of up to 500 characters." });
    }
    const material = await loadAssistantMaterial(options.db);
    return resolveAssistant(material.chunks, material.library, parsed.data.message, options.complete);
  });
}

async function requireUser(request: FastifyRequest, reply: FastifyReply, db: AppDatabase) {
  const token = readCookie(request.headers.cookie);
  if (!token) {
    reply.code(401).send({ message: "Sign in required." });
    return null;
  }
  const found = await findValidSession(db, hashToken(token));
  if (!found) {
    reply.code(401).send({ message: "Sign in required." });
    return null;
  }
  return found.user;
}

function presentSource(created: { id: string; name: string; originalName: string; contentType: string; sizeBytes: number; createdAt: Date }) {
  return {
    id: created.id,
    name: created.name,
    originalName: created.originalName,
    sizeBytes: created.sizeBytes,
    createdAt: created.createdAt.getTime(),
    kind: created.contentType === pageSourceType ? "page" as const : "file" as const,
  };
}

function pageCategoryId(storageKey: string): string {
  return storageKey.startsWith("assistant-pages/") ? storageKey.slice("assistant-pages/".length) : "";
}

function safeFileName(filename: string): string {
  const base = filename.replaceAll("\\", "/").split("/").pop() ?? "file";
  let cleaned = "";
  for (const char of base) {
    if (char.charCodeAt(0) >= 32) {
      cleaned += char;
    }
  }
  return cleaned.trim().slice(0, 180) || "file";
}
