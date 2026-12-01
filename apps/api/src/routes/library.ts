import { randomBytes } from "node:crypto";
import {
  getAssetFileRecord,
  getDownloadFile,
  getFontFile,
  categoryCoverKind,
  parseCategoryCover,
  getGuidelinePage,
  getSampleBrand,
  resolveCategoryCover,
  listAssets,
  findSimplifiedVersionByToken,
  simplifiedVersionActive,
  deleteSimplifiedVersion,
  purgeExpiredSimplifiedVersions,
  submitAccessRequest,
  addAccessPass,
  findAccessRequestByPass,
  findValidSession,
  readAppMeta,
  listCategories,
  listGuidelineOutlines,
  type AppDatabase,
} from "@tfhub/db";
import { accessRequestSchema, guidelinePageSchema } from "@tfhub/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { accessCookie, accessCookieName, hashToken, readCookie } from "../auth/passwords.ts";
import { sendAssetArchive } from "../asset-archive.ts";
import { canPreviewFile, contentDisposition, servedContentType } from "../file-response.ts";
import { searchIndex } from "../search-index.ts";
import type { FileStorage } from "../storage/file-storage.ts";

type LibraryOptions = {
  db: AppDatabase;
  storage: FileStorage;
  cookieSecure: boolean;
};

type CategoryRow = {
  id: string;
  parentId: string | null;
  name: string;
  description: string;
  sortOrder: number;
  visibility: string;
  cover?: string;
};

type PublicAsset = {
  id: string;
  name: string;
  description: string;
  categoryId: string | null;
  featured: boolean;
  includeInSimplified: boolean;
  status: string;
  createdAt: string;
  tags: string[];
  colors: { label: string; value: string }[];
  fonts: { id: string; style: string; file: { originalName: string; contentType: string; sizeBytes: number } | null }[];
  downloads: { id: string; name: string; href: string | null; file: { originalName: string; contentType: string; sizeBytes: number } | null }[];
  pack: boolean;
  file: { originalName: string; contentType: string; sizeBytes: number } | null;
  palette: { role: "group"; memberIds: string[] } | { role: "member"; groupId: string } | null;
  link: string | null;
  combination: { categoryId: string; id: string; label: string; note: string; colorIds: string[] } | null;
};

const accessAttempts = new Map<string, { count: number; resetAt: number }>();
const recipientEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function registerLibraryRoutes(app: FastifyInstance, options: LibraryOptions): void {
  app.addHook("onRequest", async (request, reply) => {
    const path = request.url.split("?")[0] ?? "";
    if (request.method === "OPTIONS" || !path.startsWith("/api/library")) {
      return;
    }
    await purgeExpiredSimplifiedVersions(options.db);
    if (await hasReader(request, options.db)) {
      return;
    }
    return reply.code(401).send({ message: "Request access to open the Brand Hub." });
  });

  app.get("/api/access", async (request) => {
    await purgeExpiredSimplifiedVersions(options.db);
    const token = readCookie(request.headers.cookie, accessCookieName);
    if (!token) {
      return { status: "none", name: "", declineReason: "" };
    }
    const found = await findAccessRequestByPass(options.db, hashToken(token));
    if (!found) {
      return { status: "none", name: "", declineReason: "" };
    }
    return {
      status: found.status,
      name: found.name,
      declineReason: found.status === "declined" ? found.declineReason : "",
    };
  });

  app.post("/api/access", async (request, reply) => {
    if (tooManyAccessAttempts(request.ip)) {
      return reply.code(429).send({ message: "Too many requests. Wait a moment and try again." });
    }
    recordAccessAttempt(request.ip);
    const body = accessRequestSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Enter a name and a valid email for each person." });
    }
    const email = body.data.email.trim().toLowerCase();
    const people = readAccessPeople(email, body.data.people ?? []);
    if (!recipientEmail.test(email)) {
      return reply.code(400).send({ message: "Enter a valid email." });
    }
    if (typeof people === "string") {
      return reply.code(400).send({ message: people });
    }
    return rememberAccess(reply, options, {
      versionId: null,
      versionName: "Brand Hub",
      expiresOn: "",
      name: body.data.name,
      email,
      note: body.data.note ?? "",
      people,
    });
  });

  app.get("/api/library/search", async () => {
    return { records: await searchIndex(options.db, "public") };
  });

  app.get("/api/share/:token", async (request, reply) => {
    const token = (request.params as { token: string }).token;
    const catalog = await loadCatalog(options.db);
    const version = await findSimplifiedVersionByToken(options.db, token);
    if (version) {
      if (!simplifiedVersionActive(version.expiresOn)) {
        await deleteSimplifiedVersion(options.db, version.id);
        return reply.code(410).send({ message: "This link expired on " + englishDay(version.expiresOn) + "." });
      }
      const assets = assetsForVersion(catalog.assets, version.assetIds);
      const used = new Set(assets.flatMap((asset) => (asset.categoryId ? [asset.categoryId] : [])));
      return {
        categories: sharedCategories(catalog.categories, used),
        assets,
        share: { name: version.name, expiresOn: version.expiresOn },
      };
    }
    const saved = await readAppMeta(options.db, "simplified_share_token");
    if (!saved || saved !== token) {
      return reply.code(404).send({ message: "This link is not available." });
    }
    const assets = catalog.assets.filter((asset) => asset.includeInSimplified);
    const used = new Set(assets.flatMap((asset) => (asset.categoryId ? [asset.categoryId] : [])));
    return {
      categories: sharedCategories(catalog.categories, used),
      assets,
      share: { name: "Simplified", expiresOn: "" },
    };
  });

  app.post("/api/share/:token/access", async (request, reply) => {
    if (tooManyAccessAttempts(request.ip)) {
      return reply.code(429).send({ message: "Too many requests. Wait a moment and try again." });
    }
    recordAccessAttempt(request.ip);
    const token = (request.params as { token: string }).token;
    const body = accessRequestSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Enter a name and a valid email for each person." });
    }
    const email = body.data.email.trim().toLowerCase();
    const people = readAccessPeople(email, body.data.people ?? []);
    if (!recipientEmail.test(email)) {
      return reply.code(400).send({ message: "Enter a valid email." });
    }
    if (typeof people === "string") {
      return reply.code(400).send({ message: people });
    }
    const version = await findSimplifiedVersionByToken(options.db, token);
    if (version) {
      if (!simplifiedVersionActive(version.expiresOn)) {
        await deleteSimplifiedVersion(options.db, version.id);
        return reply.code(410).send({ message: "This link expired on " + englishDay(version.expiresOn) + "." });
      }
      return rememberAccess(reply, options, {
        versionId: version.id,
        versionName: version.name,
        expiresOn: version.expiresOn,
        name: body.data.name,
        email,
        note: body.data.note ?? "",
        people,
      });
    }
    const saved = await readAppMeta(options.db, "simplified_share_token");
    if (!saved || saved !== token) {
      return reply.code(404).send({ message: "This link is not available." });
    }
    return rememberAccess(reply, options, {
      versionId: null,
      versionName: "Simplified",
      expiresOn: "",
      name: body.data.name,
      email,
      note: body.data.note ?? "",
      people,
    });
  });

  app.get("/api/library", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    const catalog = await loadCatalog(options.db);
    return {
      categories: catalog.categories.map(publicCategory),
      assets: catalog.assets.map(publicAsset),
      outlines: catalog.outlines,
    };
  });

  app.get("/api/library/categories/:id/cover", async (request, reply) => {
    const catalog = await loadCatalog(options.db);
    const categoryId = (request.params as { id: string }).id;
    if (!catalog.visible.has(categoryId)) {
      return reply.code(404).send({ message: "Folder not found." });
    }
    const file = await resolveCategoryCover(options.db, categoryId);
    if (!file) {
      return reply.code(404).send({ message: "This folder uses an automatic cover." });
    }
    const bytes = await options.storage.read(file.storageKey).catch(() => null);
    if (!bytes) {
      return reply.code(404).send({ message: "This cover image is missing." });
    }
    reply.header("x-content-type-options", "nosniff");
    reply.header("content-type", file.contentType);
    reply.header("content-disposition", "inline");
    reply.header("cache-control", "private, max-age=60");
    return reply.send(Buffer.from(bytes));
  });

  app.get("/api/library/categories/:id/page", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const catalog = await loadCatalog(options.db);
    const categoryId = (request.params as { id: string }).id;
    if (!catalog.visible.has(categoryId)) {
      return reply.code(404).send({ message: "Folder not found." });
    }
    const page = await getGuidelinePage(options.db, categoryId);
    if (!page) {
      return { document: null };
    }
    try {
      const document = guidelinePageSchema.safeParse(JSON.parse(page.document));
      return { document: document.success ? document.data : null };
    } catch {
      return { document: null };
    }
  });

  app.get("/api/library/categories/:id/page/images/:imageId", async (request, reply) => {
    const catalog = await loadCatalog(options.db);
    const params = request.params as { id: string; imageId: string };
    if (!catalog.visible.has(params.id)) {
      return reply.code(404).send({ message: "Image not found." });
    }
    const image = await pageImage(options.db, params.id, params.imageId);
    if (!image) {
      return reply.code(404).send({ message: "Image not found." });
    }
    const bytes = await options.storage.read(image.storageKey);
    reply.header("x-content-type-options", "nosniff");
    reply.header("content-type", image.contentType);
    reply.header("content-disposition", "inline");
    return reply.send(Buffer.from(bytes));
  });

  app.get("/api/library/categories/:id/page/files/:fileId", async (request, reply) => {
    const catalog = await loadCatalog(options.db);
    const params = request.params as { id: string; fileId: string };
    if (!catalog.visible.has(params.id)) {
      return reply.code(404).send({ message: "File not found." });
    }
    const file = await pageFile(options.db, params.id, params.fileId);
    if (!file) {
      return reply.code(404).send({ message: "File not found." });
    }
    if (file.assetId && !catalog.publicIds.has(file.assetId)) {
      return reply.code(404).send({ message: "File not found." });
    }
    let storageKey = file.storageKey;
    let contentType = file.contentType;
    let originalName = file.originalName;
    if (file.assetId) {
      const record = await getAssetFileRecord(options.db, file.assetId);
      if (!record) {
        return reply.code(404).send({ message: "File not found." });
      }
      storageKey = record.storageKey;
      contentType = record.contentType;
      originalName = record.originalName;
    }
    if (!storageKey) {
      return reply.code(404).send({ message: "File not found." });
    }
    const bytes = await options.storage.read(storageKey);
    return sendFile(reply, bytes, originalName, contentType, request.query);
  });

  app.get("/api/library/assets/:id/file", async (request, reply) => {
    const catalog = await loadCatalog(options.db);
    const assetId = (request.params as { id: string }).id;
    if (!catalog.publicIds.has(assetId)) {
      return reply.code(404).send({ message: "File not found." });
    }
    const file = await getAssetFileRecord(options.db, assetId);
    if (!file) {
      return reply.code(404).send({ message: "File not found." });
    }
    const bytes = await options.storage.read(file.storageKey);
    return sendFile(reply, bytes, file.originalName, file.contentType, request.query);
  });

  app.get("/api/library/assets/:id/fonts/:fontId/file", async (request, reply) => {
    const catalog = await loadCatalog(options.db);
    const params = request.params as { id: string; fontId: string };
    if (!catalog.publicIds.has(params.id)) {
      return reply.code(404).send({ message: "File not found." });
    }
    const file = await getFontFile(options.db, params.id, params.fontId);
    if (!file) {
      return reply.code(404).send({ message: "File not found." });
    }
    const bytes = await options.storage.read(file.storageKey);
    return sendFile(reply, bytes, file.originalName, file.contentType, request.query);
  });

  app.get("/api/library/assets/:id/downloads/:downloadId/file", async (request, reply) => {
    const catalog = await loadCatalog(options.db);
    const params = request.params as { id: string; downloadId: string };
    if (!catalog.publicIds.has(params.id)) {
      return reply.code(404).send({ message: "File not found." });
    }
    const file = await getDownloadFile(options.db, params.id, params.downloadId);
    if (!file) {
      return reply.code(404).send({ message: "File not found." });
    }
    const bytes = await options.storage.read(file.storageKey);
    return sendFile(reply, bytes, file.originalName, file.contentType, request.query);
  });

  app.get("/api/library/assets/:id/archive", async (request, reply) => {
    const catalog = await loadCatalog(options.db);
    const assetId = (request.params as { id: string }).id;
    if (!catalog.publicIds.has(assetId)) {
      return reply.code(404).send({ message: "File not found." });
    }
    return sendAssetArchive(reply, options.db, options.storage, assetId);
  });
}

async function loadCatalog(db: AppDatabase): Promise<{
  categories: CategoryRow[];
  assets: PublicAsset[];
  outlines: { categoryId: string; sections: { id: string; title: string }[] }[];
  visible: Set<string>;
  publicIds: Set<string>;
}> {
  const brand = await getSampleBrand(db);
  if (!brand) {
    return { categories: [], assets: [], outlines: [], visible: new Set(), publicIds: new Set() };
  }
  const categories = (await listCategories(db, brand.id)) as CategoryRow[];
  const visible = visibleCategoryIds(categories);
  const assets = (await listAssets(db, brand.id))
    .filter((asset) => asset.status === "published" && (!asset.categoryId || visible.has(asset.categoryId)))
    .map(publicAsset);
  const outlines = (await listGuidelineOutlines(db)).filter((outline) => visible.has(outline.categoryId));
  return {
    categories: categories.filter((category) => visible.has(category.id)),
    assets,
    outlines,
    visible,
    publicIds: new Set(assets.map((asset) => asset.id)),
  };
}

function visibleCategoryIds(categories: CategoryRow[]): Set<string> {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const visible = new Set<string>();
  for (const category of categories) {
    let current: CategoryRow | undefined = category;
    const seen = new Set<string>();
    let ok = true;
    while (current) {
      if (seen.has(current.id) || current.visibility !== "visible") {
        ok = false;
        break;
      }
      seen.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    if (ok) {
      visible.add(category.id);
    }
  }
  return visible;
}

function assetsForVersion(assets: PublicAsset[], ids: string[]): PublicAsset[] {
  const wanted = new Set(ids);
  for (const asset of assets) {
    if (wanted.has(asset.id) && asset.palette?.role === "group") {
      for (const memberId of asset.palette.memberIds) {
        wanted.add(memberId);
      }
    }
  }
  return assets.filter((asset) => wanted.has(asset.id)).map((asset) => ({ ...asset, includeInSimplified: true }));
}

function readAccessPeople(
  email: string,
  people: { name: string; email: string }[],
): { name: string; email: string }[] | string {
  const normalized = people.map((person) => ({
    name: person.name.trim(),
    email: person.email.trim().toLowerCase(),
  }));
  if (normalized.some((person) => !recipientEmail.test(person.email))) {
    return "Enter a valid email for each person.";
  }
  const emails = [email, ...normalized.map((person) => person.email)];
  if (new Set(emails).size !== emails.length) {
    return "Use a different email for each person.";
  }
  return normalized;
}

async function rememberAccess(
  reply: FastifyReply,
  options: LibraryOptions,
  input: {
    versionId: string | null;
    versionName: string;
    expiresOn: string;
    name: string;
    email: string;
    note: string;
    people: { name: string; email: string }[];
  },
): Promise<{
  outcome: "created" | "pending" | "approved";
  people: { name: string; email: string }[];
  already: { name: string; email: string; outcome: "pending" | "approved" }[];
}> {
  const result = await submitAccessRequest(options.db, input);
  const token = randomBytes(32).toString("base64url");
  await addAccessPass(options.db, result.requestId, hashToken(token));
  reply.header("set-cookie", accessCookie(token, options.cookieSecure));
  return { outcome: result.outcome, people: result.people, already: result.already };
}

async function hasReader(request: FastifyRequest, db: AppDatabase): Promise<boolean> {
  const adminToken = readCookie(request.headers.cookie);
  if (adminToken) {
    const session = await findValidSession(db, hashToken(adminToken));
    if (session) {
      return true;
    }
  }
  const token = readCookie(request.headers.cookie, accessCookieName);
  if (!token) {
    return false;
  }
  const found = await findAccessRequestByPass(db, hashToken(token));
  return found?.status === "approved";
}

function tooManyAccessAttempts(ip: string): boolean {
  const entry = accessAttempts.get(ip);
  return Boolean(entry && entry.resetAt > Date.now() && entry.count >= 20);
}

function recordAccessAttempt(ip: string): void {
  const now = Date.now();
  const entry = accessAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    accessAttempts.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
    return;
  }
  entry.count += 1;
}

function englishDay(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1)));
}

function sharedCategories(categories: CategoryRow[], used: Set<string>) {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const keep = new Set<string>();
  for (const id of used) {
    let current = byId.get(id);
    const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      keep.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
  }
  return categories.filter((category) => keep.has(category.id)).map(publicCategory);
}

function publicCategory(category: CategoryRow) {
  const parsed = parseCategoryCover(category.cover);
  return {
    id: category.id,
    parentId: category.parentId,
    name: category.name,
    description: category.description,
    sortOrder: category.sortOrder,
    cover: categoryCoverKind(category.cover),
    coverAssetId: parsed?.contentType === "palette" ? parsed.assetId ?? "" : "",
  };
}

function publicAsset(asset: {
  id: string;
  name: string;
  description: string;
  categoryId: string | null;
  featured: boolean;
  includeInSimplified: boolean;
  status: string;
  createdAt: string | Date;
  tags: string[];
  colors: { label: string; value: string }[];
  fonts: PublicAsset["fonts"];
  downloads: PublicAsset["downloads"];
  pack: boolean;
  file: PublicAsset["file"];
  palette: PublicAsset["palette"];
  link: string | null;
  combination: PublicAsset["combination"];
}): PublicAsset {
  return {
    id: asset.id,
    name: asset.name,
    description: asset.description,
    categoryId: asset.categoryId,
    featured: asset.featured,
    includeInSimplified: asset.includeInSimplified,
    status: asset.status,
    createdAt: asset.createdAt instanceof Date ? asset.createdAt.toISOString() : asset.createdAt,
    tags: asset.tags,
    colors: asset.colors,
    fonts: asset.fonts,
    downloads: asset.downloads,
    pack: asset.pack,
    file: asset.file,
    palette: asset.palette,
    link: asset.link,
    combination: asset.combination,
  };
}

async function pageImage(db: AppDatabase, categoryId: string, imageId: string) {
  const page = await getGuidelinePage(db, categoryId);
  try {
    const document = page ? guidelinePageSchema.safeParse(JSON.parse(page.document)) : null;
    return document?.success
      ? document.data.sections.flatMap((section) => section.images).find((item) => item.id === imageId)
      : undefined;
  } catch {
    return undefined;
  }
}

async function pageFile(db: AppDatabase, categoryId: string, fileId: string) {
  const page = await getGuidelinePage(db, categoryId);
  try {
    const document = page ? guidelinePageSchema.safeParse(JSON.parse(page.document)) : null;
    return document?.success
      ? document.data.sections.flatMap((section) => section.files).find((item) => item.id === fileId)
      : undefined;
  } catch {
    return undefined;
  }
}

function sendFile(
  reply: FastifyReply,
  bytes: Uint8Array,
  originalName: string,
  contentType: string,
  query: unknown,
): FastifyReply {
  const inline = (query as { inline?: string }).inline === "1" && canPreviewFile(contentType, originalName);
  reply.header("x-content-type-options", "nosniff");
  reply.header("cache-control", "no-store");
  reply.header("content-type", servedContentType(contentType, originalName));
  reply.header("content-disposition", contentDisposition(inline ? "inline" : "attachment", originalName));
  return reply.send(Buffer.from(bytes));
}
