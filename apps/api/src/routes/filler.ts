import { randomUUID } from "node:crypto";
import { deletePageAssets, findValidSession, getGuidelinePage, getSampleBrand, listCategories, listGuidelineDocuments, saveGuidelinePage, type AppDatabase } from "@tfhub/db";
import { guidelinePageSchema } from "@tfhub/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { hashToken, readCookie } from "../auth/passwords.ts";
import { applyFillerChange, describeAssetClear, isSpanish, resolveFiller, type FillerDraft, type FillerFolder, type FillerImage, type FillerPage } from "../filler/plan.ts";
import type { FileStorage } from "../storage/file-storage.ts";

const messageSchema = z.object({
  message: z.string().trim().min(1).max(4000),
});

const maxImages = 12;
const maxImageBytes = 12 * 1024 * 1024;

type IncomingImage = {
  originalName: string;
  contentType: FillerImage["contentType"];
  body: Buffer;
};

type FillerOptions = {
  db: AppDatabase;
  storage: FileStorage;
  draft?: FillerDraft;
};

export function registerFillerRoutes(app: FastifyInstance, options: FillerOptions): void {
  app.post("/api/admin/filler", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const incoming = await readFillerRequest(request);
    if ("error" in incoming) {
      return reply.code(400).send({ message: incoming.error });
    }
    const pages = await loadPages(options.db);
    const folders = await loadFolders(options.db);
    const plan = await resolveFiller(incoming.message, pages, options.draft, incoming.images.length, folders);
    if (plan.clearAssets?.length) {
      const results: { categoryId: string; name: string; count: number }[] = [];
      for (const folder of plan.clearAssets) {
        const removed = await deletePageAssets(options.db, folder.categoryId);
        results.push({ categoryId: folder.categoryId, name: folder.name, count: removed?.count ?? 0 });
      }
      return {
        reply: describeAssetClear(isSpanish(incoming.message), results),
        applied: results.filter((item) => item.count > 0).map((item) => ({
          categoryId: item.categoryId,
          name: item.name,
          action: "remove" as const,
          title: item.count === 1 ? "1 asset" : item.count + " assets",
        })),
      };
    }
    const storedKeys = await attachStoredImages(options.storage, plan.changes, incoming.images);
    const usedKeys = new Set<string>();
    const applied: { categoryId: string; name: string; action: "add" | "update" | "remove"; title: string }[] = [];
    try {
    for (const page of pages) {
      const mine = plan.changes.filter((change) => change.categoryId === page.categoryId);
      if (mine.length === 0) {
        continue;
      }
      let document = page.document;
      const done: { action: "add" | "update" | "remove"; title: string }[] = [];
      for (const change of mine) {
        const result = applyFillerChange(document, change);
        if (result.result !== "added" && result.result !== "updated" && result.result !== "removed") {
          continue;
        }
        const parsed = guidelinePageSchema.safeParse(result.document);
        if (!parsed.success) {
          continue;
        }
        document = parsed.data;
        done.push({ action: change.action, title: change.title });
      }
      if (done.length === 0) {
        continue;
      }
      await saveGuidelinePage(options.db, page.categoryId, JSON.stringify(document));
      for (const change of mine) {
        if (!done.some((item) => item.action === change.action && item.title === change.title)) {
          continue;
        }
        for (const image of change.images ?? []) {
          usedKeys.add(image.storageKey);
        }
      }
      for (const item of done) {
        applied.push({ categoryId: page.categoryId, name: page.name, action: item.action, title: item.title });
      }
    }
    return { reply: plan.reply, applied };
    } finally {
      for (const key of storedKeys) {
        if (!usedKeys.has(key)) {
          await options.storage.delete(key).catch(() => undefined);
        }
      }
    }
  });
}

async function readFillerRequest(request: FastifyRequest): Promise<{ message: string; images: IncomingImage[] } | { error: string }> {
  if (!request.isMultipart()) {
    const body = messageSchema.safeParse(request.body);
    if (!body.success) {
      return { error: "Write the change you want, in one message." };
    }
    return { message: body.data.message, images: [] };
  }
  let message = "";
  const images: IncomingImage[] = [];
  let error = "";
  try {
    const parts = request.parts({ limits: { fileSize: maxImageBytes, files: maxImages, fields: 4 } });
    for await (const part of parts) {
      if (part.type === "file") {
        if (error || part.fieldname !== "images") {
          part.file.resume();
          continue;
        }
        const contentType = imageContentType(part.mimetype);
        if (!contentType) {
          part.file.resume();
          error = "Paste a PNG, JPG, GIF, or WEBP image.";
          continue;
        }
        const body = await part.toBuffer();
        if (part.file.truncated || body.byteLength > maxImageBytes) {
          error = "That image is too large. The limit is 12 MB.";
          continue;
        }
        if (body.byteLength === 0) {
          error = "The image is empty.";
          continue;
        }
        if (images.length >= maxImages) {
          error = "Paste up to 12 images.";
          continue;
        }
        images.push({ originalName: imageName(part.filename, contentType), contentType, body });
        continue;
      }
      if (part.fieldname === "message" && typeof part.value === "string") {
        message = part.value;
      }
    }
  } catch {
    return { error: "Paste up to 12 images, each up to 12 MB." };
  }
  if (error) {
    return { error };
  }
  const parsed = z.string().trim().max(4000).safeParse(message);
  if (!parsed.success || (!parsed.data && images.length === 0)) {
    return { error: "Write the change you want, in one message." };
  }
  return { message: parsed.data, images };
}

async function attachStoredImages(storage: FileStorage, changes: { imageSlots?: number; images?: FillerImage[] }[], files: IncomingImage[]): Promise<string[]> {
  const storedKeys: string[] = [];
  if (files.length === 0) {
    return storedKeys;
  }
  try {
    for (const change of changes) {
      const slots = change.imageSlots ?? 0;
      if (slots <= 0) {
        continue;
      }
      const copies: FillerImage[] = [];
      for (const file of files.slice(0, slots)) {
        const stored = await storage.put({
          key: "pages/" + randomUUID(),
          body: file.body,
          contentType: file.contentType,
        });
        storedKeys.push(stored.key);
        copies.push({
          id: randomUUID(),
          storageKey: stored.key,
          originalName: file.originalName,
          contentType: file.contentType,
        });
      }
      change.images = copies;
    }
  } catch (caught) {
    for (const key of storedKeys) {
      await storage.delete(key).catch(() => undefined);
    }
    throw caught;
  }
  return storedKeys;
}

function imageContentType(value: string): FillerImage["contentType"] | null {
  const type = (value === "image/jpg" ? "image/jpeg" : value).split(";")[0]?.trim() ?? "";
  if (type === "image/jpeg" || type === "image/png" || type === "image/gif" || type === "image/webp") {
    return type;
  }
  return null;
}

function imageName(filename: string, type: FillerImage["contentType"]): string {
  const extension = type === "image/jpeg" ? "jpg" : type === "image/gif" ? "gif" : type === "image/webp" ? "webp" : "png";
  const cleaned = safeFileName(filename);
  if (!cleaned || cleaned === "file") {
    return "Pasted image." + extension;
  }
  return cleaned;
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

async function loadFolders(db: AppDatabase): Promise<FillerFolder[]> {
  const brand = await getSampleBrand(db);
  const categories = brand ? await listCategories(db, brand.id) : [];
  return categories.map((category) => ({ categoryId: category.id, name: category.name }));
}

async function loadPages(db: AppDatabase): Promise<FillerPage[]> {
  const brand = await getSampleBrand(db);
  const categories = brand ? await listCategories(db, brand.id) : [];
  const names = new Map(categories.map((category) => [category.id, category]));
  const documents = await listGuidelineDocuments(db);
  const pages: FillerPage[] = [];
  for (const row of documents) {
    const category = names.get(row.categoryId);
    if (!category) {
      continue;
    }
    let parsed;
    try {
      parsed = guidelinePageSchema.safeParse(JSON.parse(row.document));
    } catch {
      continue;
    }
    if (!parsed.success) {
      continue;
    }
    pages.push({ categoryId: row.categoryId, name: category.name, document: parsed.data });
  }
  return pages.sort((left, right) => {
    const leftOrder = names.get(left.categoryId)?.sortOrder ?? 0;
    const rightOrder = names.get(right.categoryId)?.sortOrder ?? 0;
    return leftOrder - rightOrder || left.name.localeCompare(right.name);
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

export async function readPage(db: AppDatabase, categoryId: string) {
  const page = await getGuidelinePage(db, categoryId);
  if (!page) {
    return null;
  }
  const parsed = guidelinePageSchema.safeParse(JSON.parse(page.document));
  return parsed.success ? parsed.data : null;
}
