import {
  attachFontFile,
  attachDownloadFile,
  createAsset,
  createCategory,
  categoryCoverKind,
  createColorPalette,
  createSession,
  createSubBrand,
  createUser,
  deleteAsset,
  duplicateAsset,
  deleteCategory,
  clearGuidelinePage,
  listDeletedAssets,
  restoreAsset,
  deleteSessionByHash,
  findUserByEmail,
  findValidSession,
  getAsset,
  getAssetFileRecord,
  parseCategoryCover,
  resolveCategoryCover,
  writeCategoryCover,
  liveAssetForStorageKey,
  getFontFile,
  getDownloadFile,
  getGuidelinePage,
  getSampleBrand,
  librarySummary,
  readAppMeta,
  writeAppMeta,
  listAssets,
  listCategories,
  listGuidelineDocuments,
  listGuidelineOutlines,
  listSubBrands,
  listWorkspaceMembers,
  moveCategory,
  renameAsset,
  setAssetFeatured,
  setAssetSimplified,
  setBrandSimplified,
  setAssetCreator,
  reorderCategories,
  replaceAssetFile,
  saveGuidelinePage,
  syncPageAssetFilters,
  syncPageFileColors,
  syncCombinationAssets,
  updateAsset,
  updateCategory,
  type AppDatabase,
} from "@tfhub/db";
import {
  assetFileCopySchema,
  assetFeaturedSchema,
  assetSimplifiedSchema,
  assetCreatorSchema,
  assetRenameSchema,
  assetWriteSchema,
  normalizeAssetLink,
  categoryCoverSchema,
  categoryUpdateSchema,
  categoryWriteSchema,
  guidelinePageSchema,
  moveSectionsSchema,
  sectionParentId,
  type GuidelinePage,
  loginRequestSchema,
  registerRequestSchema,
  moveCategorySchema,
  reorderCategoriesSchema,
  subBrandWriteSchema,
} from "@tfhub/shared";
import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { sendAssetArchive } from "../asset-archive.ts";
import { movePageSections } from "../pages/move-sections.ts";
import {
  clearSessionCookie,
  hashPassword,
  hashToken,
  newSessionToken,
  readCookie,
  sessionCookie,
  verifyPassword,
} from "../auth/passwords.ts";
import { applyImportedPages, brandManualApplySchema } from "../brand-manual/apply-manual.ts";
import { canPreviewFile, contentDisposition, servedContentType } from "../file-response.ts";
import { pagesFromManual } from "../brand-manual/parse-manual.ts";
import { ManualReadError, readManualLines } from "../brand-manual/read-manual.ts";
import { PaletteReadError, readPalette } from "../palettes/read-palette.ts";
import { searchIndex } from "../search-index.ts";
import type { FileStorage, StoredObjectInfo } from "../storage/file-storage.ts";

const failedLogins = new Map<string, { count: number; resetAt: number }>();
const pageBodyLimit = 32 * 1024 * 1024;

function presentUser(user: { id: string; email: string; name: string; role?: string; team?: string }) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role || "Member",
    team: user.team || "Brand",
  };
}

function storedLink(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  return normalizeAssetLink(value) ?? "";
}

export function registerAdminRoutes(
  app: FastifyInstance,
  options: { db: AppDatabase; cookieSecure: boolean; storage: FileStorage },
): void {
  app.post("/api/admin/session", async (request, reply) => {
    if (tooManyAttempts(request.ip)) {
      return reply.code(429).send({ message: "Too many sign-in attempts. Wait a moment and try again." });
    }
    const body = loginRequestSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Enter your email and password." });
    }
    const user = await findUserByEmail(options.db, body.data.email);
    const valid = user ? await verifyPassword(body.data.password, user.passwordHash) : false;
    if (!user || !valid) {
      recordFailure(request.ip);
      return reply.code(401).send({ message: "The email or password is not correct." });
    }
    failedLogins.delete(request.ip);
    const created = newSessionToken();
    await createSession(options.db, { tokenHash: created.tokenHash, userId: user.id, expiresAt: created.expiresAt });
    reply.header("set-cookie", sessionCookie(created.token, options.cookieSecure));
    return presentUser(user);
  });

  app.post("/api/admin/users", async (request, reply) => {
    if (tooManyAttempts(request.ip)) {
      return reply.code(429).send({ message: "Too many attempts. Wait a moment and try again." });
    }
    const body = registerRequestSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Enter a name, an email, and a password of at least 8 characters." });
    }
    const user = await createUser(options.db, {
      email: body.data.email,
      name: body.data.name,
      passwordHash: await hashPassword(body.data.password),
    });
    if (!user) {
      recordFailure(request.ip);
      return reply.code(409).send({ message: "An account with this email already exists." });
    }
    const created = newSessionToken();
    await createSession(options.db, { tokenHash: created.tokenHash, userId: user.id, expiresAt: created.expiresAt });
    reply.header("set-cookie", sessionCookie(created.token, options.cookieSecure));
    return presentUser(user);
  });

  app.delete("/api/admin/session", async (request, reply) => {
    const token = readCookie(request.headers.cookie);
    if (token) {
      await deleteSessionByHash(options.db, hashToken(token));
    }
    reply.header("set-cookie", clearSessionCookie(options.cookieSecure));
    reply.code(204);
    return null;
  });

  app.get("/api/admin/session", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    return presentUser(user);
  });

  app.get("/api/admin/members", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    return listWorkspaceMembers(options.db);
  });

  app.get("/api/admin/summary", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const brand = await getSampleBrand(options.db);
    if (!brand) {
      return reply.code(404).send({ message: "The sample brand is not ready." });
    }
    return {
      brand: { id: brand.id, name: brand.name, slug: brand.slug, isSample: brand.isSample },
      counts: await librarySummary(options.db, brand.id),
    };
  });

  app.get("/api/admin/categories", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const brand = user ? await getSampleBrand(options.db) : null;
    if (!user || !brand) {
      return;
    }
    const rows = await listCategories(options.db, brand.id);
    return rows.map(presentCategory);
  });

  app.post("/api/admin/categories", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const brand = user ? await getSampleBrand(options.db) : null;
    if (!user || !brand) {
      return;
    }
    const body = categoryWriteSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Check the category name and try again." });
    }
    try {
      return await createCategory(options.db, {
        brandId: brand.id,
        parentId: body.data.parentId ?? null,
        name: body.data.name.trim(),
        description: body.data.description?.trim() ?? "",
        icon: body.data.icon?.trim() ?? "",
        visibility: body.data.visibility ?? "visible",
      });
    } catch (error) {
      return reply.code(400).send({ message: error instanceof Error ? error.message : "Could not create the category." });
    }
  });

  app.patch("/api/admin/categories/:id", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const body = categoryUpdateSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Check the category and try again." });
    }
    const current = await updateCategory(options.db, (request.params as { id: string }).id, {
      name: body.data.name.trim(),
      description: body.data.description?.trim() ?? "",
      icon: body.data.icon?.trim() ?? "",
      visibility: body.data.visibility ?? "visible",
    });
    if (!current) {
      return reply.code(404).send({ message: "Category not found." });
    }
    return current;
  });

  app.delete("/api/admin/categories/:id", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const result = await deleteCategory(options.db, (request.params as { id: string }).id);
    if (result === "missing") {
      return reply.code(404).send({ message: "Category not found." });
    }
    reply.code(204);
    return null;
  });

  app.post("/api/admin/categories/reorder", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const brand = user ? await getSampleBrand(options.db) : null;
    if (!user || !brand) {
      return;
    }
    const body = reorderCategoriesSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "The new order is not valid." });
    }
    try {
      await reorderCategories(options.db, brand.id, body.data.parentId, body.data.orderedIds);
      return { ok: true };
    } catch (error) {
      return reply.code(400).send({ message: error instanceof Error ? error.message : "Could not reorder categories." });
    }
  });

  app.post("/api/admin/categories/:id/move", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const brand = user ? await getSampleBrand(options.db) : null;
    if (!user || !brand) {
      return;
    }
    const body = moveCategorySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "The new place is not valid." });
    }
    try {
      await moveCategory(options.db, brand.id, (request.params as { id: string }).id, body.data.parentId, body.data.index);
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not move the folder.";
      return reply.code(message === "Category not found" ? 404 : 400).send({ message });
    }
  });

  app.get("/api/admin/categories/:id/cover", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const file = await resolveCategoryCover(options.db, (request.params as { id: string }).id);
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
    return reply.send(Buffer.from(bytes));
  });

  app.post("/api/admin/categories/:id/cover", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const categoryId = (request.params as { id: string }).id;
    if (!user || !(await categoryExists(options.db, categoryId))) {
      if (user) {
        return reply.code(404).send({ message: "Folder not found." });
      }
      return;
    }
    const header = request.headers["content-type"] ?? "";
    let next: { storageKey: string; contentType: string } | { assetId: string; contentType: string } | null = null;
    if (header.includes("multipart/form-data")) {
      let uploaded;
      try {
        uploaded = await request.file({ limits: { fileSize: 20 * 1024 * 1024 } });
      } catch {
        return reply.code(400).send({ message: "The image could not be read." });
      }
      if (!uploaded) {
        return reply.code(400).send({ message: "Choose an image." });
      }
      const contentType = coverContentType(uploaded.mimetype || "");
      if (!contentType) {
        return reply.code(400).send({ message: "Use a PNG, JPG, GIF, WebP, or SVG image." });
      }
      const stored = await storeUpload(options.storage, uploaded.file, contentType, "covers/");
      if (!stored) {
        return reply.code(400).send({ message: "The image is empty." });
      }
      next = { storageKey: stored.key, contentType };
    } else {
      const body = categoryCoverSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ message: "Choose a photo from this page or an image asset." });
      }
      if ("assetId" in body.data) {
        const asset = await getAsset(options.db, body.data.assetId);
        if (asset?.palette?.role === "group") {
          next = { assetId: asset.id, contentType: "palette" };
        } else {
          const file = await getAssetFileRecord(options.db, body.data.assetId);
          const contentType = file ? coverContentType(file.contentType) : "";
          if (!file || !contentType) {
            return reply.code(400).send({ message: "Choose an image asset." });
          }
          next = { assetId: body.data.assetId, contentType };
        }
      } else {
        next = { storageKey: body.data.storageKey, contentType: body.data.contentType };
      }
    }
    const saved = await writeCategoryCover(options.db, categoryId, next);
    if (!saved) {
      return reply.code(404).send({ message: "Folder not found." });
    }
    await deleteOwnedCover(options.storage, saved.previous, "storageKey" in next ? next.storageKey : undefined);
    return { cover: categoryCoverKindFrom(next) };
  });

  app.delete("/api/admin/categories/:id/cover", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const saved = await writeCategoryCover(options.db, (request.params as { id: string }).id, null);
    if (!saved) {
      return reply.code(404).send({ message: "Folder not found." });
    }
    await deleteOwnedCover(options.storage, saved.previous, undefined);
    reply.code(204);
    return null;
  });

  app.get("/api/admin/sub-brands", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const brand = user ? await getSampleBrand(options.db) : null;
    if (!user || !brand) {
      return;
    }
    return listSubBrands(options.db, brand.id);
  });

  app.post("/api/admin/sub-brands", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const brand = user ? await getSampleBrand(options.db) : null;
    if (!user || !brand) {
      return;
    }
    const body = subBrandWriteSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Enter a sub-brand name." });
    }
    return createSubBrand(options.db, brand.id, body.data.name.trim());
  });

  app.get("/api/admin/assets", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const brand = user ? await getSampleBrand(options.db) : null;
    if (!user || !brand) {
      return;
    }
    await publishAllPageUploads(options, user.id);
    return listAssets(options.db, brand.id);
  });

  app.patch("/api/admin/simplified", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const brand = user ? await getSampleBrand(options.db) : null;
    if (!user || !brand) {
      return;
    }
    const body = assetSimplifiedSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Choose whether these assets are in the simplified version." });
    }
    const ids = await setBrandSimplified(options.db, brand.id, body.data.includeInSimplified);
    return { includeInSimplified: body.data.includeInSimplified, ids };
  });

  app.get("/api/admin/simplified-share", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    return shareStatus(await readAppMeta(options.db, simplifiedShareKey));
  });

  app.post("/api/admin/simplified-share", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const current = await readAppMeta(options.db, simplifiedShareKey);
    const token = current || randomUUID();
    if (!current) {
      await writeAppMeta(options.db, simplifiedShareKey, token);
    }
    return shareStatus(token);
  });

  app.delete("/api/admin/simplified-share", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    await writeAppMeta(options.db, simplifiedShareKey, "");
    return shareStatus("");
  });

  app.get("/api/admin/assets/:id", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const asset = await getAsset(options.db, (request.params as { id: string }).id);
    if (!asset) {
      return reply.code(404).send({ message: "Asset not found." });
    }
    return asset;
  });

  app.post("/api/admin/assets", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const brand = user ? await getSampleBrand(options.db) : null;
    if (!user || !brand) {
      return;
    }
    const body = assetWriteSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Check the asset name and try again." });
    }
    try {
      reply.code(201);
      return await createAsset(options.db, {
        brandId: brand.id,
        createdBy: user.id,
        name: body.data.name.trim(),
        creator: body.data.creator?.trim() || user.id,
        description: body.data.description?.trim() ?? "",
        usageInstructions: body.data.usageInstructions?.trim() ?? "",
        categoryId: body.data.categoryId ?? null,
        subBrandId: body.data.subBrandId ?? null,
        status: body.data.status ?? "draft",
        includeInSimplified: body.data.includeInSimplified ?? false,
        featured: body.data.featured ?? false,
        tags: body.data.tags ?? [],
        colors: body.data.colors ?? [],
        fonts: body.data.fonts ?? [],
        pack: body.data.pack,
        downloads: body.data.downloads,
        link: storedLink(body.data.link),
      });
    } catch (error) {
      return reply.code(400).send({ message: error instanceof Error ? error.message : "Could not create the asset." });
    }
  });

  app.post("/api/admin/palettes", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const brand = user ? await getSampleBrand(options.db) : null;
    if (!user || !brand) {
      return;
    }
    const categoryId = typeof (request.query as { categoryId?: unknown }).categoryId === "string"
      ? (request.query as { categoryId: string }).categoryId
      : "";
    if (!categoryId || !(await categoryExists(options.db, categoryId))) {
      return reply.code(400).send({ message: "Choose the Color folder before uploading a palette." });
    }

    let uploaded;
    try {
      uploaded = await request.file({ limits: { fileSize: Number.POSITIVE_INFINITY } });
    } catch {
      return reply.code(400).send({ message: "The file could not be read." });
    }
    if (!uploaded) {
      return reply.code(400).send({ message: "Choose a palette file to upload." });
    }
    const body = await uploaded.toBuffer();
    if (body.byteLength === 0) {
      return reply.code(400).send({ message: "The file is empty." });
    }

    let parsed;
    try {
      parsed = readPalette(safeFileName(uploaded.filename), body);
    } catch (error) {
      const message = error instanceof PaletteReadError ? error.message : "That palette file could not be read.";
      return reply.code(400).send({ message });
    }

    let created;
    try {
      created = await createColorPalette(options.db, {
        brandId: brand.id,
        categoryId,
        name: parsed.title,
        description: "Each color in this file is its own asset. They stay together as one palette.",
        createdBy: user.id,
        swatches: parsed.swatches,
      });
    } catch (error) {
      return reply.code(400).send({ message: error instanceof Error ? error.message : "Could not create the palette." });
    }

    let storageKey = "";
    try {
      const stored = await options.storage.put({
        key: "objects/" + randomUUID(),
        body,
        contentType: uploaded.mimetype || "application/octet-stream",
      });
      storageKey = stored.key;
      const replaced = await replaceAssetFile(options.db, created.palette.id, {
        storageKey: stored.key,
        originalName: safeFileName(uploaded.filename),
        contentType: uploaded.mimetype || "application/octet-stream",
        sizeBytes: stored.size,
        checksumSha256: stored.checksumSha256,
      });
      if (!replaced) {
        throw new Error("The palette could not be saved.");
      }
    } catch (error) {
      if (storageKey) {
        await options.storage.delete(storageKey).catch(() => undefined);
      }
      const removed = await deleteAsset(options.db, created.palette.id, { purge: true });
      for (const key of removed?.storageKeys ?? []) {
        await options.storage.delete(key).catch(() => undefined);
      }
      return reply.code(400).send({ message: error instanceof Error ? error.message : "The palette could not be saved." });
    }

    const palette = await getAsset(options.db, created.palette.id);
    const colors = [];
    for (const color of created.colors) {
      const saved = await getAsset(options.db, color.id);
      if (saved) {
        colors.push(saved);
      }
    }
    reply.code(201);
    return { palette, colors };
  });

  app.patch("/api/admin/assets/:id", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const body = assetWriteSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Check the asset and try again." });
    }
    try {
      const updated = await updateAsset(options.db, (request.params as { id: string }).id, {
        name: body.data.name.trim(),
        creator: body.data.creator,
        description: body.data.description?.trim() ?? "",
        usageInstructions: body.data.usageInstructions?.trim() ?? "",
        categoryId: body.data.categoryId ?? null,
        subBrandId: body.data.subBrandId ?? null,
        status: body.data.status ?? "draft",
        includeInSimplified: body.data.includeInSimplified ?? false,
        featured: body.data.featured ?? false,
        tags: body.data.tags ?? [],
        colors: body.data.colors,
        fonts: body.data.fonts,
        pack: body.data.pack,
        downloads: body.data.downloads,
        link: storedLink(body.data.link),
      });
      if (!updated) {
        return reply.code(404).send({ message: "Asset not found." });
      }
      for (const key of updated.removedStorageKeys) {
        await options.storage.delete(key).catch(() => undefined);
      }
      return updated.asset;
    } catch (error) {
      return reply.code(400).send({ message: error instanceof Error ? error.message : "Could not update the asset." });
    }
  });

  app.patch("/api/admin/assets/:id/name", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const body = assetRenameSchema.safeParse(request.body);
    if (!body.success || body.data.name.includes("/") || body.data.name.includes("\\")) {
      return reply.code(400).send({ message: "Enter a name for this asset." });
    }
    const asset = await renameAsset(options.db, (request.params as { id: string }).id, body.data.name);
    if (!asset) {
      return reply.code(404).send({ message: "Asset not found." });
    }
    return asset;
  });

  app.patch("/api/admin/assets/:id/featured", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const body = assetFeaturedSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Choose whether this asset is a favorite." });
    }
    const asset = await setAssetFeatured(options.db, (request.params as { id: string }).id, body.data.featured);
    if (!asset) {
      return reply.code(404).send({ message: "Asset not found." });
    }
    return asset;
  });

  app.patch("/api/admin/assets/:id/simplified", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const body = assetSimplifiedSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Choose whether this asset is in the simplified version." });
    }
    const asset = await setAssetSimplified(options.db, (request.params as { id: string }).id, body.data.includeInSimplified);
    if (!asset) {
      return reply.code(404).send({ message: "Asset not found." });
    }
    return asset;
  });

  app.patch("/api/admin/assets/:id/creator", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const body = assetCreatorSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Choose a creator for this asset." });
    }
    const asset = await setAssetCreator(options.db, (request.params as { id: string }).id, body.data.creator);
    if (!asset) {
      return reply.code(404).send({ message: "Asset not found." });
    }
    return asset;
  });

  app.post("/api/admin/assets/:id/duplicate", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const sourceId = (request.params as { id: string }).id;
    const source = await getAsset(options.db, sourceId);
    if (!source) {
      return reply.code(404).send({ message: "Asset not found." });
    }
    const copied: string[] = [];
    try {
      const fileRecord = await getAssetFileRecord(options.db, sourceId);
      const file = fileRecord ? await copyStoredFile(options.storage, fileRecord) : null;
      if (file) {
        copied.push(file.storageKey);
      }
      const fontFiles: Record<string, CopiedObject> = {};
      for (const font of source.fonts) {
        const record = await getFontFile(options.db, sourceId, font.id);
        if (!record) {
          continue;
        }
        const blob = await copyStoredFile(options.storage, record);
        copied.push(blob.storageKey);
        fontFiles[font.id] = blob;
      }
      const downloadFiles: Record<string, CopiedObject> = {};
      for (const item of source.downloads) {
        const record = await getDownloadFile(options.db, sourceId, item.id);
        if (!record) {
          continue;
        }
        const blob = await copyStoredFile(options.storage, record);
        copied.push(blob.storageKey);
        downloadFiles[item.id] = blob;
      }
      const memberFiles: Record<string, CopiedObject> = {};
      if (source.palette?.role === "group") {
        for (const memberId of source.palette.memberIds) {
          const record = await getAssetFileRecord(options.db, memberId);
          if (!record) {
            continue;
          }
          const blob = await copyStoredFile(options.storage, record);
          copied.push(blob.storageKey);
          memberFiles[memberId] = blob;
        }
      }
      const created = await duplicateAsset(options.db, sourceId, {
        createdBy: user.id,
        file,
        fontFiles,
        downloadFiles,
        memberFiles,
      });
      if (!created) {
        for (const key of copied) {
          await options.storage.delete(key).catch(() => undefined);
        }
        return reply.code(404).send({ message: "Asset not found." });
      }
      reply.code(201);
      return created;
    } catch {
      for (const key of copied) {
        await options.storage.delete(key).catch(() => undefined);
      }
      return reply.code(400).send({ message: "Could not duplicate the asset." });
    }
  });

  app.delete("/api/admin/assets/:id", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const removed = await deleteAsset(options.db, (request.params as { id: string }).id);
    if (!removed) {
      return reply.code(404).send({ message: "Asset not found." });
    }
    for (const key of removed.storageKeys) {
      await options.storage.delete(key).catch(() => undefined);
    }
    reply.code(204);
    return null;
  });

  app.get("/api/admin/deleted-assets", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const brand = await getSampleBrand(options.db);
    if (!brand) {
      return [];
    }
    return listDeletedAssets(options.db, brand.id);
  });

  app.post("/api/admin/deleted-assets/:id/restore", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const restored = await restoreAsset(options.db, (request.params as { id: string }).id);
    if (!restored) {
      return reply.code(404).send({ message: "That deleted asset could not be restored." });
    }
    return restored;
  });

  app.post("/api/admin/assets/:id/file", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const assetId = (request.params as { id: string }).id;
    const asset = await getAsset(options.db, assetId);
    if (!asset) {
      return reply.code(404).send({ message: "Asset not found." });
    }

    let uploaded;
    try {
      uploaded = await request.file({ limits: { fileSize: Number.POSITIVE_INFINITY } });
    } catch {
      return reply.code(400).send({ message: "The file could not be read." });
    }
    if (!uploaded) {
      return reply.code(400).send({ message: "Choose a file to upload." });
    }

    const contentType = uploaded.mimetype || "application/octet-stream";
    const stored = await storeUpload(options.storage, uploaded.file, contentType, "objects/");
    if (!stored) {
      return reply.code(400).send({ message: "The file is empty." });
    }
    const replaced = await replaceAssetFile(options.db, assetId, {
      storageKey: stored.key,
      originalName: safeFileName(uploaded.filename),
      contentType,
      sizeBytes: stored.size,
      checksumSha256: stored.checksumSha256,
    });
    if (!replaced) {
      await options.storage.delete(stored.key).catch(() => undefined);
      return reply.code(404).send({ message: "Asset not found." });
    }
    if (replaced.previousKey) {
      await options.storage.delete(replaced.previousKey).catch(() => undefined);
    }
    const saved = await getAsset(options.db, assetId);
    return saved;
  });

  app.post("/api/admin/assets/:id/file/from", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const assetId = (request.params as { id: string }).id;
    const body = assetFileCopySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Choose an asset from the library." });
    }
    if (body.data.sourceId === assetId) {
      return reply.code(400).send({ message: "Choose a different asset." });
    }
    const target = await getAsset(options.db, assetId);
    const source = await getAssetFileRecord(options.db, body.data.sourceId);
    if (!target) {
      return reply.code(404).send({ message: "Asset not found." });
    }
    if (!source) {
      return reply.code(400).send({ message: "That asset has no file yet." });
    }
    const bytes = await options.storage.read(source.storageKey);
    const stored = await options.storage.put({
      key: "objects/" + randomUUID(),
      body: bytes,
      contentType: source.contentType,
    });
    const replaced = await replaceAssetFile(options.db, assetId, {
      storageKey: stored.key,
      originalName: source.originalName,
      contentType: source.contentType,
      sizeBytes: stored.size,
      checksumSha256: stored.checksumSha256,
    });
    if (!replaced) {
      await options.storage.delete(stored.key).catch(() => undefined);
      return reply.code(404).send({ message: "Asset not found." });
    }
    if (replaced.previousKey && replaced.previousKey !== source.storageKey) {
      await options.storage.delete(replaced.previousKey).catch(() => undefined);
    }
    return getAsset(options.db, assetId);
  });

  app.get("/api/admin/assets/:id/file", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const assetId = (request.params as { id: string }).id;
    const file = await getAssetFileRecord(options.db, assetId);
    if (!file) {
      return reply.code(404).send({ message: "This asset has no file yet." });
    }
    const bytes = await options.storage.read(file.storageKey);
    const inline = (request.query as { inline?: string }).inline === "1" && canPreviewFile(file.contentType, file.originalName);
    reply.header("x-content-type-options", "nosniff");
    reply.header("cache-control", "no-store");
    reply.header("content-type", servedContentType(file.contentType, file.originalName));
    reply.header("content-disposition", contentDisposition(inline ? "inline" : "attachment", file.originalName));
    return reply.send(Buffer.from(bytes));
  });

  app.post("/api/admin/assets/:id/fonts/:fontId/file", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const params = request.params as { id: string; fontId: string };
    const asset = await getAsset(options.db, params.id);
    if (!asset) {
      return reply.code(404).send({ message: "Asset not found." });
    }
    if (!asset.fonts.some((font) => font.id === params.fontId)) {
      return reply.code(404).send({ message: "Save this style before uploading its font file." });
    }
    let uploaded;
    try {
      uploaded = await request.file({ limits: { fileSize: Number.POSITIVE_INFINITY } });
    } catch {
      return reply.code(400).send({ message: "The file could not be read." });
    }
    if (!uploaded) {
      return reply.code(400).send({ message: "Choose a .ttf or .otf file." });
    }
    const originalName = safeFileName(uploaded.filename);
    const fontName = originalName.toLowerCase();
    if (!fontName.endsWith(".ttf") && !fontName.endsWith(".otf")) {
      uploaded.file.resume();
      return reply.code(400).send({ message: "Choose a .ttf or .otf file." });
    }
    const contentType = uploaded.mimetype || "font/ttf";
    const stored = await storeUpload(options.storage, uploaded.file, contentType, "objects/");
    if (!stored) {
      return reply.code(400).send({ message: "The file is empty." });
    }
    const attached = await attachFontFile(options.db, params.id, params.fontId, {
      storageKey: stored.key,
      originalName,
      contentType,
      sizeBytes: stored.size,
    });
    if (!attached) {
      await options.storage.delete(stored.key).catch(() => undefined);
      return reply.code(404).send({ message: "Save this style before uploading its font file." });
    }
    if (attached.previousKey) {
      await options.storage.delete(attached.previousKey).catch(() => undefined);
    }
    return attached.asset;
  });

  app.get("/api/admin/assets/:id/fonts/:fontId/file", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const params = request.params as { id: string; fontId: string };
    const file = await getFontFile(options.db, params.id, params.fontId);
    if (!file) {
      return reply.code(404).send({ message: "This style has no .ttf file yet." });
    }
    const bytes = await options.storage.read(file.storageKey);
    reply.header("x-content-type-options", "nosniff");
    reply.header("content-type", file.contentType || "font/ttf");
    reply.header("content-disposition", contentDisposition("attachment", file.originalName));
    return reply.send(Buffer.from(bytes));
  });

  app.post("/api/admin/assets/:id/downloads/:downloadId/file", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const params = request.params as { id: string; downloadId: string };
    const asset = await getAsset(options.db, params.id);
    if (!asset) {
      return reply.code(404).send({ message: "Asset not found." });
    }
    if (!asset.downloads.some((item) => item.id === params.downloadId)) {
      return reply.code(404).send({ message: "Save this file before uploading it." });
    }
    let uploaded;
    try {
      uploaded = await request.file({ limits: { fileSize: Number.POSITIVE_INFINITY } });
    } catch {
      return reply.code(400).send({ message: "The file could not be read." });
    }
    if (!uploaded) {
      return reply.code(400).send({ message: "Choose a file to upload." });
    }
    const originalName = safeFileName(uploaded.filename);
    const contentType = uploaded.mimetype || "application/octet-stream";
    const stored = await storeUpload(options.storage, uploaded.file, contentType, "objects/");
    if (!stored) {
      return reply.code(400).send({ message: "The file is empty." });
    }
    const attached = await attachDownloadFile(options.db, params.id, params.downloadId, {
      storageKey: stored.key,
      originalName,
      contentType,
      sizeBytes: stored.size,
    });
    if (!attached) {
      await options.storage.delete(stored.key).catch(() => undefined);
      return reply.code(404).send({ message: "Save this file before uploading it." });
    }
    if (attached.previousKey) {
      await options.storage.delete(attached.previousKey).catch(() => undefined);
    }
    return attached.asset;
  });

  app.get("/api/admin/assets/:id/downloads/:downloadId/file", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const params = request.params as { id: string; downloadId: string };
    const file = await getDownloadFile(options.db, params.id, params.downloadId);
    if (!file) {
      return reply.code(404).send({ message: "This file has not been uploaded yet." });
    }
    const bytes = await options.storage.read(file.storageKey);
    reply.header("x-content-type-options", "nosniff");
    reply.header("content-type", file.contentType || "application/octet-stream");
    reply.header("content-disposition", contentDisposition("attachment", file.originalName));
    return reply.send(Buffer.from(bytes));
  });

  app.get("/api/admin/assets/:id/archive", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    return sendAssetArchive(reply, options.db, options.storage, (request.params as { id: string }).id);
  });

  app.get("/api/admin/search", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    return { records: await searchIndex(options.db, "admin") };
  });

  app.get("/api/admin/category-outlines", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    return listGuidelineOutlines(options.db);
  });

  app.get("/api/admin/categories/:id/page", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const categoryId = (request.params as { id: string }).id;
    if (!user || !(await categoryExists(options.db, categoryId))) {
      if (user) {
        return reply.code(404).send({ message: "Folder not found." });
      }
      return;
    }
    const document = await publishPageUploads(options, categoryId, user.id);
    return { document };
  });

  app.put("/api/admin/categories/:id/page", { bodyLimit: pageBodyLimit }, async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const categoryId = (request.params as { id: string }).id;
    if (!user || !(await categoryExists(options.db, categoryId))) {
      if (user) {
        return reply.code(404).send({ message: "Folder not found." });
      }
      return;
    }
    const body = guidelinePageSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Check the page text and try again." });
    }
    const previous = await getGuidelinePage(options.db, categoryId);
    const previousKeys = previous ? imageKeys(previous.document) : [];
    const nextKeys = new Set(imageKeys(JSON.stringify(body.data)));
    await saveGuidelinePage(options.db, categoryId, JSON.stringify(body.data));
    await syncPageFileColors(options.db, body.data);
    await syncCombinationAssets(options.db, categoryId, user.id);
    await deleteUnusedPageKeys(options, previousKeys.filter((key) => !nextKeys.has(key)), categoryId);
    const document = await publishPageUploads(options, categoryId, user.id);
    return { document: document ?? body.data };
  });

  app.post("/api/admin/categories/:id/sections/move", { bodyLimit: pageBodyLimit }, async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const fromCategoryId = (request.params as { id: string }).id;
    if (!user) {
      return;
    }
    const body = moveSectionsSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "Save this page before moving the subcategory." });
    }
    const toCategoryId = body.data.toCategoryId;
    if (fromCategoryId === toCategoryId) {
      return reply.code(400).send({ message: "Drop the subcategory on another page." });
    }
    if (!(await categoryExists(options.db, fromCategoryId)) || !(await categoryExists(options.db, toCategoryId))) {
      return reply.code(404).send({ message: "Folder not found." });
    }
    const sourceRow = await getGuidelinePage(options.db, fromCategoryId);
    const destinationRow = await getGuidelinePage(options.db, toCategoryId);
    const source = readGuidelinePage(sourceRow?.document ?? "");
    const destination = readGuidelinePage(destinationRow?.document ?? "");
    if (!source || !destination) {
      return reply.code(400).send({ message: "This page could not be read." });
    }
    const moved = movePageSections(source, destination, body.data.sectionIds, body.data.index, body.data.sections);
    if (!moved.ok) {
      return reply.code(400).send({ message: moved.message });
    }
    const previousKeys = sourceRow ? imageKeys(sourceRow.document) : [];
    await saveGuidelinePage(options.db, toCategoryId, JSON.stringify(moved.destination));
    await syncPageFileColors(options.db, moved.destination);
    await syncCombinationAssets(options.db, toCategoryId, user.id);
    const publishedDestination = await publishPageUploads(options, toCategoryId, user.id);
    await saveGuidelinePage(options.db, fromCategoryId, JSON.stringify(moved.source));
    await syncPageFileColors(options.db, moved.source);
    await syncCombinationAssets(options.db, fromCategoryId, user.id);
    const publishedSource = await publishPageUploads(options, fromCategoryId, user.id);
    const sourceDocument = publishedSource ?? moved.source;
    const destinationDocument = publishedDestination ?? moved.destination;
    const kept = new Set(imageKeys(JSON.stringify(sourceDocument)));
    await deleteUnusedPageKeys(options, previousKeys.filter((key) => !kept.has(key)), fromCategoryId);
    const movedIds = new Set(moved.moved.map((section) => section.id));
    return {
      from: { categoryId: fromCategoryId, sections: outlineOf(sourceDocument) },
      to: { categoryId: toCategoryId, sections: outlineOf(destinationDocument) },
      moved: destinationDocument.sections.filter((section) => movedIds.has(section.id)),
    };
  });

  app.delete("/api/admin/categories/:id/page", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const categoryId = (request.params as { id: string }).id;
    if (!user || !(await categoryExists(options.db, categoryId))) {
      if (user) {
        return reply.code(404).send({ message: "Folder not found." });
      }
      return;
    }
    const cleared = await clearGuidelinePage(options.db, categoryId);
    if (!cleared) {
      return reply.code(404).send({ message: "Folder not found." });
    }
    await syncCombinationAssets(options.db, categoryId, user.id);
    for (const key of cleared.storageKeys) {
      await options.storage.delete(key).catch(() => undefined);
    }
    reply.code(204);
    return null;
  });

  app.post("/api/admin/categories/:id/page/images", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const categoryId = (request.params as { id: string }).id;
    if (!user || !(await categoryExists(options.db, categoryId))) {
      if (user) {
        return reply.code(404).send({ message: "Folder not found." });
      }
      return;
    }
    let uploaded;
    try {
      uploaded = await request.file({ limits: { fileSize: Number.POSITIVE_INFINITY } });
    } catch {
      return reply.code(400).send({ message: "The file could not be read." });
    }
    if (!uploaded) {
      return reply.code(400).send({ message: "Choose an image to upload." });
    }
    const contentType = uploaded.mimetype || "";
    if (!canPreview(contentType)) {
      uploaded.file.resume();
      return reply.code(400).send({ message: "Choose a PNG, JPG, GIF, or WEBP image." });
    }
    const stored = await storeUpload(options.storage, uploaded.file, contentType, "pages/");
    if (!stored) {
      return reply.code(400).send({ message: "The file is empty." });
    }
    return {
      id: randomUUID(),
      storageKey: stored.key,
      originalName: safeFileName(uploaded.filename),
      contentType,
    };
  });

  app.get("/api/admin/categories/:id/page/images/:imageId", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const params = request.params as { id: string; imageId: string };
    const page = await getGuidelinePage(options.db, params.id);
    let image: { id: string; storageKey: string; contentType: string } | undefined;
    try {
      const document = page ? guidelinePageSchema.safeParse(JSON.parse(page.document)) : null;
      image = document?.success
        ? document.data.sections.flatMap((section) => section.images).find((item) => item.id === params.imageId)
        : undefined;
    } catch {
      image = undefined;
    }
    if (!image) {
      return reply.code(404).send({ message: "Image not found." });
    }
    const bytes = await options.storage.read(image.storageKey);
    reply.header("x-content-type-options", "nosniff");
    reply.header("content-type", image.contentType);
    reply.header("content-disposition", "inline");
    return reply.send(Buffer.from(bytes));
  });

  app.post("/api/admin/categories/:id/page/files", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    const categoryId = (request.params as { id: string }).id;
    if (!user || !(await categoryExists(options.db, categoryId))) {
      if (user) {
        return reply.code(404).send({ message: "Folder not found." });
      }
      return;
    }
    let uploaded;
    try {
      uploaded = await request.file({ limits: { fileSize: Number.POSITIVE_INFINITY } });
    } catch {
      return reply.code(400).send({ message: "The file could not be read." });
    }
    if (!uploaded) {
      return reply.code(400).send({ message: "Choose a file to upload." });
    }
    const contentType = uploaded.mimetype || "application/octet-stream";
    const stored = await storeUpload(options.storage, uploaded.file, contentType, "pages/");
    if (!stored) {
      return reply.code(400).send({ message: "The file is empty." });
    }
    return {
      id: randomUUID(),
      storageKey: stored.key,
      originalName: safeFileName(uploaded.filename),
      contentType,
      sizeBytes: stored.size,
    };
  });

  app.get("/api/admin/categories/:id/page/files/:fileId", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const params = request.params as { id: string; fileId: string };
    const page = await getGuidelinePage(options.db, params.id);
    let file: { storageKey?: string; assetId?: string; originalName: string; contentType: string } | undefined;
    try {
      const document = page ? guidelinePageSchema.safeParse(JSON.parse(page.document)) : null;
      file = document?.success
        ? document.data.sections.flatMap((section) => section.files).find((item) => item.id === params.fileId)
        : undefined;
    } catch {
      file = undefined;
    }
    if (!file) {
      return reply.code(404).send({ message: "File not found." });
    }
    let storageKey = file.storageKey;
    let contentType = file.contentType;
    let originalName = file.originalName;
    if (file.assetId) {
      const record = await getAssetFileRecord(options.db, file.assetId);
      if (!record) {
        return reply.code(404).send({ message: "This asset is no longer in the library." });
      }
      storageKey = record.storageKey;
      contentType = record.contentType;
      originalName = record.originalName;
    }
    if (!storageKey) {
      return reply.code(404).send({ message: "File not found." });
    }
    const bytes = await options.storage.read(storageKey);
    const inline = (request.query as { inline?: string }).inline === "1" && canPreviewFile(contentType, originalName);
    reply.header("x-content-type-options", "nosniff");
    reply.header("content-type", servedContentType(contentType, originalName));
    reply.header("content-disposition", contentDisposition(inline ? "inline" : "attachment", originalName));
    return reply.send(Buffer.from(bytes));
  });

  app.post("/api/admin/brand-manual", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    let uploaded;
    try {
      uploaded = await request.file({ limits: { fileSize: 40 * 1024 * 1024 } });
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
      const message = code === "FST_REQ_FILE_TOO_LARGE"
        ? "This manual is larger than 40 MB."
        : "The file could not be read.";
      return reply.code(400).send({ message });
    }
    if (!uploaded) {
      return reply.code(400).send({ message: "Choose a brand manual to import." });
    }
    const bytes = await uploaded.toBuffer();
    let lines;
    try {
      lines = await readManualLines(uploaded.filename, uploaded.mimetype || "", bytes);
    } catch (error) {
      const message = error instanceof ManualReadError
        ? error.message
        : "This file could not be read. Use a PDF or Word file with selectable text.";
      return reply.code(400).send({ message });
    }
    const pages = pagesFromManual(lines);
    if (pages.length === 0) {
      return reply.code(400).send({
        message: "This file does not have enough readable text to set up the pages. Use a PDF or Word file with selectable text.",
      });
    }
    return { pages };
  });

  app.post("/api/admin/brand-manual/apply", async (request, reply) => {
    const user = await requireUser(request, reply, options);
    if (!user) {
      return;
    }
    const body = brandManualApplySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ message: "The pages from the manual could not be read. Import the file again." });
    }
    try {
      return await applyImportedPages(options.db, options.storage, user.id, body.data.pages);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The pages could not be updated.";
      return reply.code(400).send({ message });
    }
  });
}

function canPreview(contentType: string): boolean {
  return contentType === "image/jpeg" || contentType === "image/png" || contentType === "image/gif" || contentType === "image/webp";
}

function readGuidelinePage(document: string): GuidelinePage | null {
  if (!document) {
    return { intro: "", sections: [] };
  }
  try {
    const parsed = guidelinePageSchema.safeParse(JSON.parse(document));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function outlineOf(document: GuidelinePage): { id: string; title: string; assetIds: string[]; parentId?: string }[] {
  return document.sections.flatMap((section) => {
    const title = section.title.trim() || "Untitled";
    if (!section.id) {
      return [];
    }
    const parentId = sectionParentId(document.sections, section.id);
    return [{
      id: section.id,
      title,
      assetIds: section.files.flatMap((file) => (file.assetId ? [file.assetId] : [])),
      ...(parentId ? { parentId } : {}),
    }];
  });
}

async function deleteUnusedPageKeys(
  options: { db: AppDatabase; storage: { delete(key: string): Promise<void> } },
  keys: string[],
  categoryId: string,
): Promise<void> {
  if (keys.length === 0) {
    return;
  }
  const pending = new Set(keys);
  const pages = await listGuidelineDocuments(options.db);
  for (const page of pages) {
    if (page.categoryId === categoryId) {
      continue;
    }
    for (const key of imageKeys(page.document)) {
      pending.delete(key);
    }
  }
  for (const key of pending) {
    await options.storage.delete(key).catch(() => undefined);
  }
}

function imageKeys(document: string): string[] {
  try {
    const parsed = guidelinePageSchema.safeParse(JSON.parse(document));
    if (!parsed.success) {
      return [];
    }
    return parsed.data.sections.flatMap((section) => [
      ...section.images.map((image) => image.storageKey),
      ...section.files.flatMap((file) => (file.storageKey ? [file.storageKey] : [])),
    ]);
  } catch {
    return [];
  }
}

async function publishAllPageUploads(
  options: { db: AppDatabase; storage: { read(key: string): Promise<Uint8Array> } },
  createdBy: string,
): Promise<void> {
  const pages = await listGuidelineDocuments(options.db);
  for (const page of pages) {
    await publishPageUploads(options, page.categoryId, createdBy).catch(() => undefined);
  }
}

async function publishPageUploads(
  options: { db: AppDatabase; storage: { read(key: string): Promise<Uint8Array> } },
  categoryId: string,
  createdBy: string,
) {
  const page = await getGuidelinePage(options.db, categoryId);
  if (!page) {
    return null;
  }
  let parsed;
  try {
    parsed = guidelinePageSchema.safeParse(JSON.parse(page.document));
  } catch {
    return null;
  }
  if (!parsed.success) {
    return null;
  }
  const brand = await getSampleBrand(options.db);
  if (!brand) {
    return null;
  }
  let changed = false;
  const sections = [];
  for (const section of parsed.data.sections) {
    const files = [];
    for (const file of section.files) {
      if (!file.storageKey) {
        files.push(file);
        continue;
      }
      const assetId = await adoptUploadedFile(options, brand.id, categoryId, createdBy, file).catch(() => null);
      if (!assetId) {
        files.push(file);
        continue;
      }
      changed = true;
      const next = { ...file, assetId };
      delete next.storageKey;
      files.push(next);
    }
    sections.push({ ...section, files });
  }
  const document = { ...parsed.data, sections };
  if (changed) {
    await saveGuidelinePage(options.db, categoryId, JSON.stringify(document));
  }
  await syncPageAssetFilters(options.db, document);
  return document;
}

async function adoptUploadedFile(
  options: { db: AppDatabase; storage: { read(key: string): Promise<Uint8Array> } },
  brandId: string,
  categoryId: string,
  createdBy: string,
  file: { storageKey?: string; originalName: string; contentType: string; sizeBytes: number; colors?: { label: string; value: string }[]; styles?: string[] },
): Promise<string | null> {
  const storageKey = file.storageKey;
  if (!storageKey) {
    return null;
  }
  const existing = await liveAssetForStorageKey(options.db, storageKey);
  if (existing) {
    return existing;
  }
  const bytes = await options.storage.read(storageKey);
  const created = await createAsset(options.db, {
    brandId,
    subBrandId: null,
    categoryId,
    name: assetNameFromFile(file.originalName),
    description: "",
    usageInstructions: "",
    status: "published",
    includeInSimplified: false,
    featured: false,
    createdBy,
    creator: createdBy,
    tags: [],
    colors: file.colors ?? [],
    fonts: (file.styles ?? []).map((style) => ({ id: randomUUID(), style })),
  });
  try {
    await replaceAssetFile(options.db, created.id, {
      storageKey,
      originalName: file.originalName,
      contentType: file.contentType,
      sizeBytes: file.sizeBytes || bytes.byteLength,
      checksumSha256: createHash("sha256").update(bytes).digest("hex"),
    });
  } catch {
    await deleteAsset(options.db, created.id, { purge: true });
    return liveAssetForStorageKey(options.db, storageKey);
  }
  return created.id;
}

type CopiedObject = {
  storageKey: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string;
};

async function copyStoredFile(
  storage: FileStorage,
  source: { storageKey: string; contentType: string },
): Promise<CopiedObject> {
  const bytes = await storage.read(source.storageKey);
  const stored = await storage.put({
    key: "objects/" + randomUUID(),
    body: bytes,
    contentType: source.contentType,
  });
  return {
    storageKey: stored.key,
    contentType: source.contentType,
    sizeBytes: stored.size,
    checksumSha256: stored.checksumSha256,
  };
}

function assetNameFromFile(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? filename;
  const dot = base.lastIndexOf(".");
  const stem = (dot > 0 ? base.slice(0, dot) : base).replace(/\s+/g, " ").trim();
  return (stem || "Asset").slice(0, 180);
}

async function categoryExists(db: AppDatabase, categoryId: string): Promise<boolean> {
  const brand = await getSampleBrand(db);
  if (!brand) {
    return false;
  }
  const rows = await listCategories(db, brand.id);
  return rows.some((category) => category.id === categoryId);
}

function coverContentType(value: string): string {
  const type = value === "image/jpg" ? "image/jpeg" : value;
  return ["image/jpeg", "image/png", "image/gif", "image/webp", "image/svg+xml"].includes(type) ? type : "";
}

function presentCategory<T extends { cover: string }>(category: T) {
  const parsed = parseCategoryCover(category.cover);
  return {
    ...category,
    cover: categoryCoverKind(category.cover),
    coverAssetId: parsed?.contentType === "palette" ? parsed.assetId ?? "" : "",
  };
}

function categoryCoverKindFrom(cover: { contentType: string }): "image" | "svg" | "palette" {
  if (cover.contentType === "palette") {
    return "palette";
  }
  return cover.contentType === "image/svg+xml" ? "svg" : "image";
}

async function deleteOwnedCover(
  storage: { delete(key: string): Promise<void> },
  previous: { storageKey?: string } | null,
  nextKey: string | undefined,
): Promise<void> {
  const key = previous?.storageKey;
  if (!key?.startsWith("covers/") || key === nextKey) {
    return;
  }
  await storage.delete(key).catch(() => undefined);
}

async function storeUpload(
  storage: FileStorage,
  file: AsyncIterable<Uint8Array>,
  contentType: string,
  keyPrefix: string,
): Promise<StoredObjectInfo | null> {
  const stored = await storage.putStream({
    key: keyPrefix + randomUUID(),
    body: file,
    contentType,
  });
  if (stored.size === 0) {
    await storage.delete(stored.key).catch(() => undefined);
    return null;
  }
  return stored;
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

const simplifiedShareKey = "simplified_share_token";

function shareStatus(token: string | null): { published: boolean; token: string } {
  return { published: Boolean(token), token: token ?? "" };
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

function tooManyAttempts(ip: string): boolean {
  const entry = failedLogins.get(ip);
  return Boolean(entry && entry.resetAt > Date.now() && entry.count >= 8);
}

function recordFailure(ip: string): void {
  const now = Date.now();
  const entry = failedLogins.get(ip);
  if (!entry || entry.resetAt <= now) {
    failedLogins.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
    return;
  }
  entry.count += 1;
}
