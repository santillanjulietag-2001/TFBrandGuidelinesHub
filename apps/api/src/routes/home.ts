import { randomUUID } from "node:crypto";
import { homeScreenMetaKey, readAppMeta, writeAppMeta, findValidSession, getAsset, getSampleBrand, listCategories, type AppDatabase } from "@tfhub/db";
import { defaultHomeScreen, homeScreenInputSchema } from "@tfhub/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { hashToken, readCookie } from "../auth/passwords.ts";
import { contentDisposition, servedContentType } from "../file-response.ts";
import type { FileStorage } from "../storage/file-storage.ts";

const maxMediaBytes = 80 * 1024 * 1024;

const storedMediaSchema = z.object({
  storageKey: z.string().min(1),
  contentType: z.string().min(1),
  originalName: z.string().min(1),
});

const storedHomeSchema = homeScreenInputSchema.extend({
  media: storedMediaSchema.nullable(),
  eyebrowImage: storedMediaSchema.nullable().default(null),
});

type StoredHome = z.infer<typeof storedHomeSchema>;
type MediaKind = "image" | "video";

type HomeOptions = {
  db: AppDatabase;
  storage: FileStorage;
};

const imageTypes = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/gif", "gif"],
  ["image/webp", "webp"],
]);

const videoTypes = new Map([
  ["video/mp4", "mp4"],
  ["video/webm", "webm"],
]);

export function registerHomeRoutes(app: FastifyInstance, options: HomeOptions): void {
  app.get("/api/home", async () => presentPublic(options.db, await loadHome(options.db)));

  app.get("/api/home/media", async (_request, reply) => sendStored(reply, options.storage, (await loadHome(options.db)).media, "No home background file yet."));

  app.get("/api/home/eyebrow", async (_request, reply) => sendStored(reply, options.storage, (await loadHome(options.db)).eyebrowImage, "No eyebrow image yet."));

  app.get("/api/admin/home", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    return presentAdmin(await loadHome(options.db));
  });

  app.put("/api/admin/home", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const parsed = homeScreenInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ message: "Check the home text and the colour, then try again." });
    }
    const current = await loadHome(options.db);
    const next: StoredHome = { ...parsed.data, media: current.media, eyebrowImage: current.eyebrowImage };
    await writeAppMeta(options.db, homeScreenMetaKey, JSON.stringify(next));
    return presentAdmin(next);
  });

  app.post("/api/admin/home/media", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    let uploaded;
    try {
      uploaded = await request.file({ limits: { fileSize: maxMediaBytes } });
    } catch {
      return reply.code(413).send({ message: "That file is too large. The limit is 80 MB." });
    }
    if (!uploaded) {
      return reply.code(400).send({ message: "Choose a photo or a video." });
    }
    const body = await uploaded.toBuffer();
    if (uploaded.file.truncated || body.byteLength > maxMediaBytes) {
      return reply.code(413).send({ message: "That file is too large. The limit is 80 MB." });
    }
    const kind = mediaKind(uploaded.mimetype, uploaded.filename);
    if (!kind) {
      return reply.code(400).send({ message: "Use a PNG, JPG, GIF or WebP photo, or an MP4 or WebM video." });
    }
    const stored = await options.storage.put({
      key: "objects/" + randomUUID(),
      body,
      contentType: kind.contentType,
    });
    const current = await loadHome(options.db);
    const next: StoredHome = {
      ...current,
      media: {
        storageKey: stored.key,
        contentType: kind.contentType,
        originalName: safeFileName(uploaded.filename),
      },
    };
    try {
      await writeAppMeta(options.db, homeScreenMetaKey, JSON.stringify(next));
    } catch (error) {
      await options.storage.delete(stored.key).catch(() => undefined);
      throw error;
    }
    if (current.media) {
      await options.storage.delete(current.media.storageKey).catch(() => undefined);
    }
    return presentAdmin(next);
  });

  app.delete("/api/admin/home/media", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const current = await loadHome(options.db);
    if (!current.media) {
      return presentAdmin(current);
    }
    const next: StoredHome = {
      ...current,
      background: "color",
      media: null,
    };
    await writeAppMeta(options.db, homeScreenMetaKey, JSON.stringify(next));
    await options.storage.delete(current.media.storageKey).catch(() => undefined);
    return presentAdmin(next);
  });

  app.post("/api/admin/home/eyebrow", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const uploaded = await readUpload(request, reply, 20 * 1024 * 1024, "That image is too large. The limit is 20 MB.");
    if (!uploaded) {
      return;
    }
    const kind = mediaKind(uploaded.type, uploaded.name);
    if (!kind || kind.kind !== "image") {
      return reply.code(400).send({ message: "Use a PNG, JPG, GIF or WebP image." });
    }
    const stored = await options.storage.put({
      key: "objects/" + randomUUID(),
      body: uploaded.body,
      contentType: kind.contentType,
    });
    const current = await loadHome(options.db);
    const next: StoredHome = {
      ...current,
      eyebrowKind: "image",
      eyebrowImage: {
        storageKey: stored.key,
        contentType: kind.contentType,
        originalName: safeFileName(uploaded.name),
      },
    };
    try {
      await writeAppMeta(options.db, homeScreenMetaKey, JSON.stringify(next));
    } catch (error) {
      await options.storage.delete(stored.key).catch(() => undefined);
      throw error;
    }
    if (current.eyebrowImage) {
      await options.storage.delete(current.eyebrowImage.storageKey).catch(() => undefined);
    }
    return presentAdmin(next);
  });

  app.delete("/api/admin/home/eyebrow", async (request, reply) => {
    const user = await requireUser(request, reply, options.db);
    if (!user) {
      return;
    }
    const current = await loadHome(options.db);
    if (!current.eyebrowImage) {
      return presentAdmin(current);
    }
    const next: StoredHome = {
      ...current,
      eyebrowKind: current.eyebrowKind === "image" ? "text" : current.eyebrowKind,
      eyebrowImage: null,
    };
    await writeAppMeta(options.db, homeScreenMetaKey, JSON.stringify(next));
    await options.storage.delete(current.eyebrowImage.storageKey).catch(() => undefined);
    return presentAdmin(next);
  });
}

async function loadHome(db: AppDatabase): Promise<StoredHome> {
  const raw = await readAppMeta(db, homeScreenMetaKey);
  if (!raw) {
    return { ...defaultHomeScreen, cards: [...defaultHomeScreen.cards] as StoredHome["cards"], media: null, eyebrowImage: null };
  }
  try {
    const parsed = storedHomeSchema.safeParse(JSON.parse(raw));
    if (parsed.success) {
      return parsed.data;
    }
  } catch {
    // A broken row falls back to the original screen.
  }
  return { ...defaultHomeScreen, cards: [...defaultHomeScreen.cards] as StoredHome["cards"], media: null, eyebrowImage: null };
}

async function presentPublic(db: AppDatabase, stored: StoredHome) {
  const kind = stored.media ? mediaKind(stored.media.contentType, stored.media.originalName)?.kind ?? null : null;
  const showMedia = kind !== null && stored.background === kind;
  const eyebrowImage = stored.eyebrowImage && mediaKind(stored.eyebrowImage.contentType, stored.eyebrowImage.originalName)?.kind === "image"
    ? stored.eyebrowImage
    : null;
  const assetVisible = stored.eyebrowKind === "asset" && stored.eyebrowAssetId
    ? await publishedImage(db, stored.eyebrowAssetId)
    : false;
  const eyebrowUrl = stored.eyebrowKind === "image" && eyebrowImage
    ? "/api/home/eyebrow"
    : assetVisible && stored.eyebrowAssetId
      ? "/api/library/assets/" + stored.eyebrowAssetId + "/file?inline=1"
      : null;
  return {
    eyebrow: stored.eyebrow,
    eyebrowUrl,
    title: stored.title,
    intro: stored.intro,
    eyebrowColor: stored.eyebrowColor,
    titleColor: stored.titleColor,
    introColor: stored.introColor,
    background: showMedia ? stored.background : "color",
    color: stored.color,
    mediaUrl: showMedia ? "/api/home/media" : null,
    cards: stored.cards,
  };
}

function presentAdmin(stored: StoredHome) {
  const kind = stored.media ? mediaKind(stored.media.contentType, stored.media.originalName) : null;
  const eyebrowReady = stored.eyebrowImage && mediaKind(stored.eyebrowImage.contentType, stored.eyebrowImage.originalName)?.kind === "image";
  return {
    eyebrow: stored.eyebrow,
    eyebrowKind: stored.eyebrowKind,
    eyebrowAssetId: stored.eyebrowAssetId,
    eyebrowColor: stored.eyebrowColor,
    eyebrowImage: eyebrowReady && stored.eyebrowImage ? { name: stored.eyebrowImage.originalName } : null,
    title: stored.title,
    intro: stored.intro,
    titleColor: stored.titleColor,
    introColor: stored.introColor,
    background: stored.background,
    color: stored.color,
    cards: stored.cards,
    media: kind && stored.media ? { kind: kind.kind, name: stored.media.originalName } : null,
  };
}

async function publishedImage(db: AppDatabase, id: string): Promise<boolean> {
  const asset = await getAsset(db, id);
  if (!asset || asset.status !== "published" || !asset.file) {
    return false;
  }
  if (mediaKind(asset.file.contentType, asset.file.originalName)?.kind !== "image" && !asset.file.originalName.toLowerCase().endsWith(".svg") && asset.file.contentType !== "image/svg+xml") {
    return false;
  }
  if (!asset.categoryId) {
    return true;
  }
  const brand = await getSampleBrand(db);
  if (!brand) {
    return false;
  }
  const folders = await listCategories(db, brand.id);
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const seen = new Set<string>();
  let current = byId.get(asset.categoryId);
  while (current) {
    if (seen.has(current.id) || current.visibility === "hidden") {
      return false;
    }
    seen.add(current.id);
    if (!current.parentId) {
      return true;
    }
    current = byId.get(current.parentId);
  }
  return false;
}

async function sendStored(
  reply: FastifyReply,
  storage: FileStorage,
  file: { storageKey: string; contentType: string; originalName: string } | null,
  missing: string,
) {
  if (!file) {
    return reply.code(404).send({ message: missing });
  }
  const bytes = await storage.read(file.storageKey);
  reply.header("x-content-type-options", "nosniff");
  reply.header("content-type", servedContentType(file.contentType, file.originalName));
  reply.header("content-disposition", contentDisposition("inline", file.originalName));
  reply.header("cache-control", "no-cache");
  return reply.send(Buffer.from(bytes));
}

async function readUpload(request: FastifyRequest, reply: FastifyReply, limit: number, tooLarge: string) {
  let uploaded;
  try {
    uploaded = await request.file({ limits: { fileSize: limit } });
  } catch {
    reply.code(413).send({ message: tooLarge });
    return null;
  }
  if (!uploaded) {
    reply.code(400).send({ message: "Choose an image." });
    return null;
  }
  const body = await uploaded.toBuffer();
  if (uploaded.file.truncated || body.byteLength > limit) {
    reply.code(413).send({ message: tooLarge });
    return null;
  }
  return { body, type: uploaded.mimetype, name: uploaded.filename };
}

function mediaKind(contentType: string, filename: string): { kind: MediaKind; contentType: string } | null {
  const type = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  const extension = filename.split(".").pop()?.toLowerCase() ?? "";
  if (imageTypes.has(type) || ["png", "jpg", "jpeg", "gif", "webp"].includes(extension)) {
    const content = imageTypes.has(type) ? type : extension === "jpg" || extension === "jpeg" ? "image/jpeg" : "image/" + extension;
    return { kind: "image", contentType: content === "image/jpg" ? "image/jpeg" : content };
  }
  if (videoTypes.has(type) || extension === "mp4" || extension === "webm") {
    const content = videoTypes.has(type) ? type : extension === "mp4" ? "video/mp4" : "video/webm";
    return { kind: "video", contentType: content };
  }
  return null;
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

function safeFileName(filename: string): string {
  const base = filename.replaceAll("\\", "/").split("/").pop() ?? "background";
  let cleaned = "";
  for (const char of base) {
    if (char.charCodeAt(0) >= 32) {
      cleaned += char;
    }
  }
  return cleaned.trim().slice(0, 180) || "background";
}
