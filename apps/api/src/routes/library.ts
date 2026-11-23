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
  readAppMeta,
  listCategories,
  listGuidelineOutlines,
  type AppDatabase,
} from "@tfhub/db";
import { guidelinePageSchema } from "@tfhub/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { sendAssetArchive } from "../asset-archive.ts";
import { canPreviewFile, contentDisposition, servedContentType } from "../file-response.ts";
import { searchIndex } from "../search-index.ts";
import type { FileStorage } from "../storage/file-storage.ts";

type LibraryOptions = {
  db: AppDatabase;
  storage: FileStorage;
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

export function registerLibraryRoutes(app: FastifyInstance, options: LibraryOptions): void {
  app.get("/api/library/search", async () => {
    return { records: await searchIndex(options.db, "public") };
  });

  app.get("/api/share/:token", async (request, reply) => {
    const token = (request.params as { token: string }).token;
    const saved = await readAppMeta(options.db, "simplified_share_token");
    if (!saved || saved !== token) {
      return reply.code(404).send({ message: "This link is not available." });
    }
    const catalog = await loadCatalog(options.db);
    const assets = catalog.assets.filter((asset) => asset.includeInSimplified);
    const used = new Set(assets.flatMap((asset) => (asset.categoryId ? [asset.categoryId] : [])));
    return {
      categories: sharedCategories(catalog.categories, used),
      assets,
    };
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
