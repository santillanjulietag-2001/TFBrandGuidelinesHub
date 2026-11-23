import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { AppDatabase } from "./client.ts";
import { retireCompanyFolders } from "./company-folders.ts";
import { assetFiles, assetTags, assets, brands, categories, guidelinePages, sessions, subBrands, tags, users } from "./schema.ts";
import { BRAND_SLUG, slugify } from "./seed.ts";

export type AssetFileSummary = {
  originalName: string;
  contentType: string;
  sizeBytes: number;
};

export type ColorValue = { label: string; value: string };

export type FontStyleSummary = { id: string; style: string; file: AssetFileSummary | null };

export type DownloadSummary = { id: string; name: string; href: string | null; file: AssetFileSummary | null };

type StoredFont = {
  id: string;
  style: string;
  storageKey?: string;
  originalName?: string;
  contentType?: string;
  sizeBytes?: number;
};

type StoredDownload = {
  id: string;
  name: string;
  href?: string;
  storageKey?: string;
  originalName?: string;
  contentType?: string;
  sizeBytes?: number;
};

type StoredPalette =
  | { role: "group"; memberIds: string[] }
  | { role: "member"; groupId: string };

type StoredCombination = {
  categoryId: string;
  id: string;
  label: string;
  note: string;
  colorIds: string[];
};

type StoredDetails = {
  colors: ColorValue[];
  fonts: StoredFont[];
  downloads: StoredDownload[];
  pack?: boolean;
  palette?: StoredPalette;
  link?: string;
  combination?: StoredCombination;
  filter?: string;
};

export type LibrarySummary = {
  assets: number;
  published: number;
  archived: number;
  pendingClassification: number;
  categories: number;
  subBrands: number;
  simplified: number;
};

export async function findUserByEmail(db: AppDatabase, email: string) {
  const rows = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  return rows[0] ?? null;
}

export async function createUser(
  db: AppDatabase,
  input: { email: string; name: string; passwordHash: string },
) {
  const email = input.email.trim().toLowerCase();
  const existing = await findUserByEmail(db, email);
  if (existing) {
    return null;
  }
  const user = {
    id: randomUUID(),
    email,
    name: input.name.trim(),
    passwordHash: input.passwordHash,
    role: "Member",
    team: "Brand",
    createdAt: new Date(),
  };
  await db.insert(users).values(user);
  return user;
}

export async function createSession(db: AppDatabase, input: { tokenHash: string; userId: string; expiresAt: Date }) {
  const session = {
    id: randomUUID(),
    tokenHash: input.tokenHash,
    userId: input.userId,
    expiresAt: input.expiresAt,
    createdAt: new Date(),
  };
  await db.insert(sessions).values(session);
  return session;
}

export async function findValidSession(db: AppDatabase, tokenHash: string) {
  const rows = await db.select().from(sessions).where(eq(sessions.tokenHash, tokenHash));
  const session = rows[0];
  if (!session || session.expiresAt.getTime() <= Date.now()) {
    if (session) {
      await db.delete(sessions).where(eq(sessions.id, session.id));
    }
    return null;
  }
  const userRows = await db.select().from(users).where(eq(users.id, session.userId));
  const user = userRows[0];
  if (!user) {
    return null;
  }
  return { session, user };
}

export async function deleteSessionByHash(db: AppDatabase, tokenHash: string) {
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

export async function listWorkspaceMembers(db: AppDatabase) {
  const rows = await db.select().from(users).orderBy(asc(users.name));
  return rows.map((user) => ({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    team: user.team,
  }));
}

export async function getSampleBrand(db: AppDatabase) {
  const rows = await db.select().from(brands).where(eq(brands.slug, BRAND_SLUG));
  return rows[0] ?? null;
}

export async function librarySummary(db: AppDatabase, brandId: string): Promise<LibrarySummary> {
  const assetRows = await db.select().from(assets).where(and(eq(assets.brandId, brandId), isNull(assets.deletedAt)));
  const categoryRows = await db.select().from(categories).where(eq(categories.brandId, brandId));
  const subBrandRows = await db.select().from(subBrands).where(eq(subBrands.brandId, brandId));
  return {
    assets: assetRows.length,
    published: assetRows.filter((asset) => asset.status === "published").length,
    archived: assetRows.filter((asset) => asset.status === "archived").length,
    pendingClassification: assetRows.filter((asset) => asset.categoryId === null && asset.status !== "archived").length,
    categories: categoryRows.length,
    subBrands: subBrandRows.length,
    simplified: assetRows.filter((asset) => asset.includeInSimplified && asset.status !== "archived").length,
  };
}

export async function listCategories(db: AppDatabase, brandId: string) {
  return db.select().from(categories).where(eq(categories.brandId, brandId)).orderBy(asc(categories.sortOrder));
}

export async function createCategory(
  db: AppDatabase,
  input: {
    brandId: string;
    parentId: string | null;
    name: string;
    description: string;
    icon: string;
    visibility: string;
  },
) {
  if (input.parentId) {
    const parent = await findCategory(db, input.parentId);
    if (!parent || parent.brandId !== input.brandId || parent.parentId) {
      throw new Error("Choose a top-level category as the parent");
    }
  }
  const siblings = await siblingCategories(db, input.brandId, input.parentId);
  const now = new Date();
  const category = {
    id: randomUUID(),
    brandId: input.brandId,
    parentId: input.parentId,
    name: input.name,
    slug: uniqueSlug(input.name, siblings.map((item) => item.slug)),
    description: input.description,
    icon: input.icon,
    sortOrder: siblings.length,
    visibility: input.visibility,
    cover: "",
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(categories).values(category);
  return category;
}

export async function updateCategory(
  db: AppDatabase,
  id: string,
  input: { name: string; description: string; icon: string; visibility: string },
) {
  const current = await findCategory(db, id);
  if (!current) {
    return null;
  }
  const siblings = (await siblingCategories(db, current.brandId, current.parentId)).filter((item) => item.id !== id);
  const next = {
    name: input.name,
    slug: uniqueSlug(input.name, siblings.map((item) => item.slug)),
    description: input.description,
    icon: input.icon,
    visibility: input.visibility,
    updatedAt: new Date(),
  };
  await db.update(categories).set(next).where(eq(categories.id, id));
  if (current.name !== input.name) {
    await retireCompanyFolders(db, [current.name]);
  }
  return { ...current, ...next };
}

const COVER_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/svg+xml"]);
const PALETTE_COVER = "palette";
const COVER_STORAGE_KEY = /^(pages|covers)\/[A-Za-z0-9-]+$/;

export type CategoryCover = {
  storageKey?: string;
  assetId?: string;
  contentType: string;
};

export function parseCategoryCover(raw: string | null | undefined): CategoryCover | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as { storageKey?: unknown; assetId?: unknown; contentType?: unknown };
    const contentType = typeof parsed.contentType === "string" ? parsed.contentType : "";
    const assetId = typeof parsed.assetId === "string" ? parsed.assetId.trim() : "";
    if (contentType === PALETTE_COVER && assetId) {
      return { assetId, contentType: PALETTE_COVER };
    }
    if (!COVER_IMAGE_TYPES.has(contentType)) {
      return null;
    }
    if (assetId) {
      return { assetId, contentType };
    }
    if (typeof parsed.storageKey === "string" && COVER_STORAGE_KEY.test(parsed.storageKey)) {
      return { storageKey: parsed.storageKey, contentType };
    }
  } catch {
    return null;
  }
  return null;
}

export function categoryCoverKind(raw: string | null | undefined): "" | "image" | "svg" | "palette" {
  const cover = parseCategoryCover(raw);
  if (!cover) {
    return "";
  }
  if (cover.contentType === PALETTE_COVER) {
    return "palette";
  }
  return cover.contentType === "image/svg+xml" ? "svg" : "image";
}

export async function writeCategoryCover(
  db: AppDatabase,
  id: string,
  cover: CategoryCover | null,
): Promise<{ previous: CategoryCover | null } | null> {
  const current = await findCategory(db, id);
  if (!current) {
    return null;
  }
  const previous = parseCategoryCover(current.cover);
  await db.update(categories).set({
    cover: cover ? JSON.stringify(cover) : "",
    updatedAt: new Date(),
  }).where(eq(categories.id, id));
  return { previous };
}

export async function resolveCategoryCover(
  db: AppDatabase,
  categoryId: string,
): Promise<{ storageKey: string; contentType: string } | null> {
  const category = await findCategory(db, categoryId);
  const cover = parseCategoryCover(category?.cover);
  if (!cover) {
    return null;
  }
  if (cover.assetId) {
    const file = await getAssetFileRecord(db, cover.assetId);
    if (!file || !COVER_IMAGE_TYPES.has(file.contentType)) {
      return null;
    }
    return { storageKey: file.storageKey, contentType: file.contentType };
  }
  if (!cover.storageKey) {
    return null;
  }
  return { storageKey: cover.storageKey, contentType: cover.contentType };
}

export async function getGuidelinePage(db: AppDatabase, categoryId: string) {
  const rows = await db.select().from(guidelinePages).where(eq(guidelinePages.categoryId, categoryId));
  return rows[0] ?? null;
}

export async function syncCombinationAssets(db: AppDatabase, categoryId: string, createdBy: string): Promise<void> {
  const category = await findCategory(db, categoryId);
  if (!category) {
    return;
  }
  const page = await getGuidelinePage(db, categoryId);
  const combos = pageCombinations(page?.document ?? "");
  const rows = await db.select().from(assets).where(eq(assets.brandId, category.brandId));
  const owned = rows.filter((row) => !row.deletedAt && readDetails(row.details).combination?.categoryId === categoryId);
  const keep = new Set<string>();
  for (const combo of combos) {
    const current = owned.find((row) => readDetails(row.details).combination?.id === combo.id);
    if (current) {
      keep.add(current.id);
      const details = readDetails(current.details);
      details.combination = { ...combo, categoryId };
      await db.update(assets).set({
        name: combo.label,
        categoryId,
        details: writeDetails(details),
        updatedAt: new Date(),
      }).where(eq(assets.id, current.id));
      const tags = await tagsForAsset(db, current.id);
      if (!tags.includes("combination")) {
        await replaceTags(db, category.brandId, current.id, [...tags, "combination"]);
      }
      continue;
    }
    const created = await createAsset(db, {
      brandId: category.brandId,
      subBrandId: null,
      categoryId,
      name: combo.label,
      description: combo.note,
      usageInstructions: "",
      status: "published",
      includeInSimplified: false,
      featured: false,
      createdBy,
      tags: ["combination"],
      colors: [],
      fonts: [],
    });
    keep.add(created.id);
    const details = readDetails((await db.select().from(assets).where(eq(assets.id, created.id)))[0]?.details);
    details.combination = { ...combo, categoryId };
    await db.update(assets).set({ details: writeDetails(details) }).where(eq(assets.id, created.id));
  }
  for (const row of owned) {
    if (!keep.has(row.id)) {
      await deleteAsset(db, row.id);
    }
  }
}

export async function syncAllCombinationAssets(db: AppDatabase): Promise<void> {
  const user = (await db.select().from(users).limit(1))[0];
  if (!user) {
    return;
  }
  const pages = await db.select().from(guidelinePages);
  for (const page of pages) {
    await syncCombinationAssets(db, page.categoryId, user.id);
  }
}

function pageCombinations(document: string): Array<{ id: string; label: string; note: string; colorIds: string[] }> {
  try {
    const parsed = JSON.parse(document) as { sections?: unknown };
    if (!Array.isArray(parsed.sections)) {
      return [];
    }
    const combos: Array<{ id: string; label: string; note: string; colorIds: string[] }> = [];
    const seen = new Set<string>();
    for (const section of parsed.sections) {
      if (!section || typeof section !== "object" || !("combinations" in section) || !Array.isArray(section.combinations)) {
        continue;
      }
      for (const combo of section.combinations) {
        if (!combo || typeof combo !== "object") {
          continue;
        }
        const sectionTitle = "title" in section && typeof section.title === "string" ? section.title.trim() : "";
        const record = combo as { id?: unknown; label?: unknown; note?: unknown; colorIds?: unknown };
        const id = typeof record.id === "string" ? record.id.trim() : "";
        const colorIds = Array.isArray(record.colorIds)
          ? record.colorIds.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 8)
          : [];
        if (!id || seen.has(id) || colorIds.length === 0) {
          continue;
        }
        seen.add(id);
        const ownLabel = typeof record.label === "string" && record.label.trim() ? record.label.trim() : "Color combination";
        const label = (sectionTitle && sectionTitle.toLowerCase() !== ownLabel.toLowerCase() ? sectionTitle + " · " + ownLabel : ownLabel).slice(0, 180);
        const note = typeof record.note === "string" ? record.note.slice(0, 4000) : "";
        combos.push({ id, label, note, colorIds });
      }
    }
    return combos;
  } catch {
    return [];
  }
}

export type GuidelineOutline = {
  categoryId: string;
  sections: { id: string; title: string; assetIds: string[]; parentId?: string }[];
};

function sectionTitles(document: string): { id: string; title: string; assetIds: string[]; parentId?: string }[] {
  try {
    const parsed = JSON.parse(document) as { sections?: unknown };
    if (!Array.isArray(parsed.sections)) {
      return [];
    }
    const sections: { id: string; title: string; assetIds: string[]; parentId: string }[] = [];
    for (const item of parsed.sections) {
      if (!item || typeof item !== "object") {
        continue;
      }
      const record = item as { id?: unknown; title?: unknown; parentId?: unknown; files?: unknown };
      const title = typeof record.title === "string" ? record.title.trim() : "";
      if (typeof record.id !== "string" || !record.id || !title) {
        continue;
      }
      const assetIds = Array.isArray(record.files)
        ? record.files.flatMap((file) => {
          if (!file || typeof file !== "object") {
            return [];
          }
          const assetId = (file as { assetId?: unknown }).assetId;
          return typeof assetId === "string" && assetId ? [assetId] : [];
        })
        : [];
      sections.push({
        id: record.id,
        title,
        assetIds,
        parentId: typeof record.parentId === "string" ? record.parentId.trim() : "",
      });
    }
    const ids = new Set(sections.map((section) => section.id));
    return sections.map((section) => {
      const parentId = section.parentId && ids.has(section.parentId) && section.parentId !== section.id ? section.parentId : "";
      const parent = parentId ? sections.find((item) => item.id === parentId) : undefined;
      const grand = parent && parent.parentId && ids.has(parent.parentId) && parent.parentId !== parent.id ? parent.parentId : "";
      const kept = parentId && !grand ? parentId : "";
      return {
        id: section.id,
        title: section.title,
        assetIds: section.assetIds,
        ...(kept ? { parentId: kept } : {}),
      };
    });
  } catch {
    return [];
  }
}

export async function listGuidelineDocuments(db: AppDatabase): Promise<{ categoryId: string; document: string }[]> {
  const rows = await db.select().from(guidelinePages);
  return rows.map((row) => ({ categoryId: row.categoryId, document: row.document }));
}

export async function listGuidelineOutlines(db: AppDatabase): Promise<GuidelineOutline[]> {
  const rows = await db.select().from(guidelinePages);
  return rows.flatMap((row) => {
    const sections = sectionTitles(row.document);
    return sections.length > 0 ? [{ categoryId: row.categoryId, sections }] : [];
  });
}

const COLOR_ORDER = ["hex", "rgb", "cmyk", "pantone", "ral"];

export async function syncPageFileColors(
  db: AppDatabase,
  document: { sections: { files: { assetId?: string; colors?: ColorValue[] }[] }[] },
): Promise<void> {
  const seen = new Set<string>();
  for (const section of document.sections) {
    for (const file of section.files) {
      const assetId = file.assetId?.trim() ?? "";
      const colors = (file.colors ?? [])
        .map((row) => ({ label: row.label.trim(), value: row.value.trim() }))
        .filter((row) => row.label && row.value)
        .slice(0, 12);
      if (!assetId || colors.length === 0 || seen.has(assetId)) {
        continue;
      }
      seen.add(assetId);
      await writeAssetColors(db, assetId, colors);
    }
  }
}

async function writeAssetColors(db: AppDatabase, assetId: string, colors: ColorValue[]): Promise<void> {
  const rows = await db.select().from(assets).where(eq(assets.id, assetId));
  const current = rows[0];
  if (!current || current.deletedAt) {
    return;
  }
  const stored = readDetails(current.details);
  const next = mergeColors(stored.colors, colors);
  if (sameColorList(stored.colors, next)) {
    return;
  }
  await db
    .update(assets)
    .set({ details: writeDetails({ ...stored, colors: next }), updatedAt: new Date() })
    .where(eq(assets.id, assetId));
}

function mergeColors(base: ColorValue[], overlay: ColorValue[]): ColorValue[] {
  const map = new Map<string, ColorValue>();
  for (const row of base) {
    const label = row.label.trim();
    const value = row.value.trim();
    if (label && value) {
      map.set(label.toLowerCase(), { label, value });
    }
  }
  for (const row of overlay) {
    map.set(row.label.toLowerCase(), { label: row.label.trim(), value: row.value.trim() });
  }
  return [...map.values()].sort((left, right) => colorRank(left.label) - colorRank(right.label));
}

function colorRank(label: string): number {
  const index = COLOR_ORDER.indexOf(label.toLowerCase());
  return index === -1 ? COLOR_ORDER.length : index;
}

function sameColorList(left: ColorValue[], right: ColorValue[]): boolean {
  return left.length === right.length && left.every((row, index) => row.label === right[index]?.label && row.value === right[index]?.value);
}

export async function syncPageAssetFilters(
  db: AppDatabase,
  document: {
    sections: {
      groups?: { id: string; name: string }[];
      files: { assetId?: string; groupId?: string }[];
    }[];
  },
): Promise<void> {
  const assigned = new Map<string, string>();
  for (const section of document.sections) {
    const names = new Map(
      (section.groups ?? [])
        .filter((group) => group.name.trim())
        .map((group) => [group.id, group.name.trim().slice(0, 40)]),
    );
    for (const file of section.files) {
      if (!file.assetId) {
        continue;
      }
      const name = file.groupId ? names.get(file.groupId) ?? "" : "";
      if (name) {
        assigned.set(file.assetId, name);
      } else if (!assigned.has(file.assetId)) {
        assigned.set(file.assetId, "");
      }
    }
  }
  for (const [assetId, filter] of assigned) {
    await setAssetFilter(db, assetId, filter);
  }
}

async function setAssetFilter(db: AppDatabase, assetId: string, filter: string): Promise<void> {
  const rows = await db.select().from(assets).where(eq(assets.id, assetId));
  const current = rows[0];
  if (!current || current.deletedAt) {
    return;
  }
  const details = readDetails(current.details);
  const next = filter.trim().slice(0, 40);
  if ((details.filter ?? "") === next) {
    return;
  }
  if (next) {
    details.filter = next;
  } else {
    delete details.filter;
  }
  await db.update(assets).set({ details: writeDetails(details), updatedAt: new Date() }).where(eq(assets.id, assetId));
}

export async function saveGuidelinePage(db: AppDatabase, categoryId: string, document: string) {
  const current = await getGuidelinePage(db, categoryId);
  const updatedAt = new Date();
  if (current) {
    await db.update(guidelinePages).set({ document, updatedAt }).where(eq(guidelinePages.categoryId, categoryId));
    return { ...current, document, updatedAt };
  }
  const page = { categoryId, document, updatedAt };
  await db.insert(guidelinePages).values(page);
  return page;
}

async function categoryTreeIds(db: AppDatabase, id: string): Promise<string[]> {
  const children = await db.select().from(categories).where(eq(categories.parentId, id));
  const nested: string[] = [];
  for (const child of children) {
    nested.push(...(await categoryTreeIds(db, child.id)));
  }
  return [...nested, id];
}

export async function deleteCategory(db: AppDatabase, id: string) {
  const current = await findCategory(db, id);
  if (!current) {
    return "missing" as const;
  }
  const ids = await categoryTreeIds(db, id);
  const rows = await db.select({ name: categories.name }).from(categories).where(inArray(categories.id, ids));
  await retireCompanyFolders(db, rows.map((row) => row.name));
  const updatedAt = new Date();
  for (const categoryId of ids) {
    await db.update(assets).set({ categoryId: null, updatedAt }).where(eq(assets.categoryId, categoryId));
  }
  for (const categoryId of ids) {
    await db.delete(categories).where(eq(categories.id, categoryId));
  }
  return "deleted" as const;
}

export async function reorderCategories(db: AppDatabase, brandId: string, parentId: string | null, orderedIds: string[]) {
  const siblings = await siblingCategories(db, brandId, parentId);
  const siblingIds = siblings.map((item) => item.id).sort();
  const requested = [...orderedIds].sort();
  if (siblingIds.length !== requested.length || siblingIds.some((id, index) => id !== requested[index])) {
    throw new Error("Reorder the categories that share the same parent");
  }
  for (const [index, id] of orderedIds.entries()) {
    await db.update(categories).set({ sortOrder: index, updatedAt: new Date() }).where(eq(categories.id, id));
  }
}

export async function moveCategory(
  db: AppDatabase,
  brandId: string,
  id: string,
  parentId: string | null,
  index: number,
) {
  const current = await findCategory(db, id);
  if (!current || current.brandId !== brandId) {
    throw new Error("Category not found");
  }
  if (parentId) {
    const parent = await findCategory(db, parentId);
    if (!parent || parent.brandId !== brandId || parent.parentId) {
      throw new Error("Choose a top-level folder as the parent");
    }
    if (parent.id === id) {
      throw new Error("A folder cannot move into itself");
    }
    const children = await db.select().from(categories).where(eq(categories.parentId, id));
    if (children.length > 0) {
      throw new Error("Move the folders inside this one first");
    }
  }

  const sourceParentId = current.parentId;
  if (sourceParentId !== parentId) {
    await db.update(categories).set({ parentId, updatedAt: new Date() }).where(eq(categories.id, id));
  }

  const destination = (await siblingCategories(db, brandId, parentId)).filter((item) => item.id !== id);
  const clamped = Math.max(0, Math.min(index, destination.length));
  const ordered = [
    ...destination.slice(0, clamped).map((item) => item.id),
    id,
    ...destination.slice(clamped).map((item) => item.id),
  ];
  const now = new Date();
  for (const [sortOrder, categoryId] of ordered.entries()) {
    await db.update(categories).set({ sortOrder, updatedAt: now }).where(eq(categories.id, categoryId));
  }
  if (sourceParentId !== parentId) {
    const remaining = await siblingCategories(db, brandId, sourceParentId);
    for (const [sortOrder, category] of remaining.entries()) {
      await db.update(categories).set({ sortOrder, updatedAt: now }).where(eq(categories.id, category.id));
    }
  }
}

export async function listSubBrands(db: AppDatabase, brandId: string) {
  return db.select().from(subBrands).where(eq(subBrands.brandId, brandId)).orderBy(asc(subBrands.createdAt));
}

export async function createSubBrand(db: AppDatabase, brandId: string, name: string) {
  const existing = await listSubBrands(db, brandId);
  const subBrand = {
    id: randomUUID(),
    brandId,
    name,
    slug: uniqueSlug(name, existing.map((item) => item.slug)),
    createdAt: new Date(),
  };
  await db.insert(subBrands).values(subBrand);
  return subBrand;
}

export async function listAssets(db: AppDatabase, brandId: string) {
  const rows = await db.select().from(assets).where(and(eq(assets.brandId, brandId), isNull(assets.deletedAt))).orderBy(asc(assets.name));
  return Promise.all(rows.map(async (asset) => presentAsset(asset, await tagsForAsset(db, asset.id), await fileSummary(db, asset.id))));
}

export async function listDeletedAssets(db: AppDatabase, brandId: string) {
  const rows = await db.select().from(assets).where(and(eq(assets.brandId, brandId), isNotNull(assets.deletedAt)));
  const folders = await db.select().from(categories).where(eq(categories.brandId, brandId));
  const names = new Map(folders.map((folder) => [folder.id, folder.name]));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const visible = rows
    .filter((row) => {
      const palette = readDetails(row.details).palette;
      if (palette?.role !== "member") {
        return true;
      }
      const group = byId.get(palette.groupId);
      return !group?.deletedAt || group.deletedAt.getTime() !== row.deletedAt?.getTime();
    })
    .sort((left, right) => (right.deletedAt?.getTime() ?? 0) - (left.deletedAt?.getTime() ?? 0));
  return Promise.all(visible.map(async (asset) => ({
    ...presentAsset(asset, await tagsForAsset(db, asset.id), await fileSummary(db, asset.id)),
    deletedAt: asset.deletedAt?.getTime() ?? 0,
    categoryName: asset.categoryId ? names.get(asset.categoryId) ?? null : null,
  })));
}

export async function getAsset(db: AppDatabase, id: string) {
  const rows = await db.select().from(assets).where(eq(assets.id, id));
  const asset = rows[0];
  if (!asset || asset.deletedAt) {
    return null;
  }
  return presentAsset(asset, await tagsForAsset(db, asset.id), await fileSummary(db, asset.id));
}

export async function getAssetFileRecord(db: AppDatabase, assetId: string) {
  const rows = await db.select().from(assetFiles).where(eq(assetFiles.assetId, assetId));
  return rows[0] ?? null;
}

export async function liveAssetForStorageKey(db: AppDatabase, storageKey: string): Promise<string | null> {
  const rows = await db.select().from(assetFiles).where(eq(assetFiles.storageKey, storageKey));
  const file = rows[0];
  if (!file) {
    return null;
  }
  const asset = (await db.select().from(assets).where(eq(assets.id, file.assetId)))[0];
  if (asset && !asset.deletedAt) {
    return asset.id;
  }
  await db.update(assetFiles).set({ storageKey: storageKey + "-released-" + file.id }).where(eq(assetFiles.id, file.id));
  return null;
}

export async function replaceAssetFile(
  db: AppDatabase,
  assetId: string,
  input: {
    storageKey: string;
    originalName: string;
    contentType: string;
    sizeBytes: number;
    checksumSha256: string;
  },
) {
  const asset = await db.select().from(assets).where(eq(assets.id, assetId));
  if (!asset[0] || asset[0].deletedAt) {
    return null;
  }
  const current = await getAssetFileRecord(db, assetId);
  const previousKey = current?.storageKey ?? null;
  if (current) {
    await db
      .update(assetFiles)
      .set({
        storageKey: input.storageKey,
        originalName: input.originalName,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        checksumSha256: input.checksumSha256,
        createdAt: new Date(),
      })
      .where(eq(assetFiles.id, current.id));
  } else {
    await db.insert(assetFiles).values({
      id: randomUUID(),
      assetId,
      storageKey: input.storageKey,
      originalName: input.originalName,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
      checksumSha256: input.checksumSha256,
      createdAt: new Date(),
    });
  }
  return { previousKey };
}

export async function createAsset(
  db: AppDatabase,
  input: {
    brandId: string;
    subBrandId: string | null;
    categoryId: string | null;
    name: string;
    description: string;
    usageInstructions: string;
    status: string;
    includeInSimplified: boolean;
    featured: boolean;
    createdBy: string;
    creator?: string;
    tags: string[];
    colors: ColorValue[];
    fonts: { id: string; style: string }[];
    pack?: boolean;
    downloads?: { id: string; name: string; href?: string }[];
    link?: string;
  },
) {
  await assertAssetLinks(db, input.brandId, input.subBrandId, input.categoryId);
  const existing = await db.select().from(assets).where(eq(assets.brandId, input.brandId));
  const now = new Date();
  const asset = {
    id: randomUUID(),
    brandId: input.brandId,
    subBrandId: input.subBrandId,
    categoryId: input.categoryId,
    name: input.name,
    slug: uniqueSlug(input.name, existing.map((item) => item.slug)),
    description: input.description,
    usageInstructions: input.usageInstructions,
    status: input.status,
    includeInSimplified: input.includeInSimplified,
    featured: input.featured,
    createdBy: input.createdBy,
    creator: input.creator?.trim().slice(0, 180) ?? "",
    createdAt: now,
    updatedAt: now,
    details: writeDetails({
      colors: input.colors,
      fonts: input.fonts.map((font) => ({ id: font.id, style: font.style })),
      downloads: (input.downloads ?? []).map((item) => storedDownloadFromWrite(item)),
      ...(input.pack ? { pack: true } : {}),
      ...(input.link ? { link: input.link } : {}),
    }),
  };
  await db.insert(assets).values(asset);
  const savedTags = await replaceTags(db, input.brandId, asset.id, input.tags);
  return presentAsset(asset, savedTags, null);
}

export async function createColorPalette(
  db: AppDatabase,
  input: {
    brandId: string;
    categoryId: string | null;
    name: string;
    description: string;
    createdBy: string;
    swatches: { name: string; colors: ColorValue[] }[];
  },
) {
  if (input.swatches.length < 2 || input.swatches.length > 24) {
    throw new Error("A palette needs between 2 and 24 colors.");
  }
  await assertAssetLinks(db, input.brandId, null, input.categoryId);
  const existing = await db.select().from(assets).where(eq(assets.brandId, input.brandId));
  const used = existing.map((item) => item.slug);
  const now = new Date();
  const groupId = randomUUID();
  const memberIds = input.swatches.map(() => randomUUID());
  const group = {
    id: groupId,
    brandId: input.brandId,
    subBrandId: null,
    categoryId: input.categoryId,
    name: input.name.trim().slice(0, 180) || "Palette",
    slug: takeSlug(input.name, used),
    description: input.description,
    usageInstructions: "",
    status: "published",
    includeInSimplified: false,
    featured: false,
    createdBy: input.createdBy,
    creator: "",
    createdAt: now,
    updatedAt: now,
    details: writeDetails({
      colors: [],
      fonts: [],
      downloads: [],
      palette: { role: "group", memberIds },
    }),
  };
  await db.insert(assets).values(group);
  const members = [];
  for (const [index, swatch] of input.swatches.entries()) {
    const id = memberIds[index];
    if (!id) {
      continue;
    }
    const name = swatch.name.trim().slice(0, 180) || "Color " + (index + 1);
    const asset = {
      id,
      brandId: input.brandId,
      subBrandId: null,
      categoryId: input.categoryId,
      name,
      slug: takeSlug(name, used),
      description: "",
      usageInstructions: "",
      status: "published",
      includeInSimplified: false,
      featured: false,
      createdBy: input.createdBy,
      creator: "",
      createdAt: now,
      updatedAt: now,
      details: writeDetails({
        colors: swatch.colors.slice(0, 12),
        fonts: [],
        downloads: [],
        palette: { role: "member", groupId },
      }),
    };
    await db.insert(assets).values(asset);
    members.push(presentAsset(asset, [], null));
  }
  return { palette: presentAsset(group, [], null), colors: members };
}

type CopiedObject = {
  storageKey: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string;
};

export async function duplicateAsset(
  db: AppDatabase,
  sourceId: string,
  input: {
    createdBy: string;
    file: CopiedObject | null;
    fontFiles: Record<string, CopiedObject>;
    downloadFiles: Record<string, CopiedObject>;
    memberFiles: Record<string, CopiedObject>;
  },
) {
  const source = (await db.select().from(assets).where(eq(assets.id, sourceId)))[0];
  if (!source || source.deletedAt) {
    return null;
  }
  const details = readDetails(source.details);
  const existing = await db.select().from(assets).where(eq(assets.brandId, source.brandId));
  const taken = new Set(existing.map((item) => item.name.trim().toLowerCase()));
  const used = existing.map((item) => item.slug);
  const now = new Date();
  const id = randomUUID();
  const name = nextCopyName(source.name, taken);
  const fileRecord = await getAssetFileRecord(db, sourceId);
  const copiedDetails = copyDetails(details, input.fontFiles, input.downloadFiles);

  if (details.palette?.role === "group") {
    const memberIds: string[] = [];
    for (const memberId of details.palette.memberIds) {
      const member = existing.find((item) => item.id === memberId);
      if (!member || member.deletedAt) {
        continue;
      }
      const memberDetails = readDetails(member.details);
      const copyId = randomUUID();
      memberIds.push(copyId);
      await insertAssetCopy(db, member, {
        id: copyId,
        name: member.name,
        slug: takeSlug(member.name, used),
        createdBy: input.createdBy,
        now,
        details: {
          colors: memberDetails.colors,
          fonts: memberDetails.fonts.map((font) => ({ id: randomUUID(), style: font.style })),
          downloads: memberDetails.downloads.map((item) => ({
            id: randomUUID(),
            name: item.name,
            ...(item.href ? { href: item.href } : {}),
          })),
          ...(memberDetails.pack ? { pack: true } : {}),
          palette: { role: "member", groupId: id },
          ...(memberDetails.link ? { link: memberDetails.link } : {}),
          ...(memberDetails.combination ? { combination: memberDetails.combination } : {}),
          ...(memberDetails.filter ? { filter: memberDetails.filter } : {}),
        },
      });
      const memberFile = input.memberFiles[memberId];
      const memberRecord = memberFile ? await getAssetFileRecord(db, memberId) : null;
      if (memberFile && memberRecord) {
        await insertCopiedFile(db, copyId, memberFile, memberRecord.originalName, now);
      }
    }
    copiedDetails.palette = { role: "group", memberIds };
  }

  await insertAssetCopy(db, source, {
    id,
    name,
    slug: takeSlug(name, used),
    createdBy: input.createdBy,
    now,
    details: copiedDetails,
  });
  if (input.file && fileRecord) {
    await insertCopiedFile(db, id, input.file, copyFileName(fileRecord.originalName), now);
  }
  if (details.palette?.role === "member") {
    await attachPaletteMember(db, details.palette.groupId, id);
  }
  const asset = await getAsset(db, id);
  if (!asset) {
    return null;
  }
  const members = [];
  if (asset.palette?.role === "group") {
    for (const memberId of asset.palette.memberIds) {
      const member = await getAsset(db, memberId);
      if (member) {
        members.push(member);
      }
    }
  }
  return { asset, members };
}

function copyDetails(
  details: StoredDetails,
  fontFiles: Record<string, CopiedObject>,
  downloadFiles: Record<string, CopiedObject>,
): StoredDetails {
  return {
    colors: details.colors,
    fonts: details.fonts.map((font) => copiedFont(font, fontFiles[font.id])),
    downloads: details.downloads.map((item) => copiedDownload(item, downloadFiles[item.id])),
    ...(details.pack ? { pack: true } : {}),
    ...(details.palette?.role === "member" ? { palette: { role: "member" as const, groupId: details.palette.groupId } } : {}),
    ...(details.link ? { link: details.link } : {}),
    ...(details.combination ? { combination: details.combination } : {}),
    ...(details.filter ? { filter: details.filter } : {}),
  };
}

function copiedFont(font: StoredFont, blob: CopiedObject | undefined): StoredFont {
  const id = randomUUID();
  if (!blob || !font.originalName) {
    return { id, style: font.style };
  }
  return {
    id,
    style: font.style,
    storageKey: blob.storageKey,
    originalName: font.originalName,
    contentType: blob.contentType || font.contentType,
    sizeBytes: blob.sizeBytes,
  };
}

function copiedDownload(download: StoredDownload, blob: CopiedObject | undefined): StoredDownload {
  const id = randomUUID();
  const href = download.href ? { href: download.href } : {};
  if (!blob || !download.originalName) {
    return { id, name: download.name, ...href };
  }
  return {
    id,
    name: download.name,
    ...href,
    storageKey: blob.storageKey,
    originalName: download.originalName,
    contentType: blob.contentType || download.contentType,
    sizeBytes: blob.sizeBytes,
  };
}

async function insertAssetCopy(
  db: AppDatabase,
  source: typeof assets.$inferSelect,
  input: { id: string; name: string; slug: string; createdBy: string; now: Date; details: StoredDetails },
) {
  await db.insert(assets).values({
    id: input.id,
    brandId: source.brandId,
    subBrandId: source.subBrandId,
    categoryId: source.categoryId,
    name: input.name,
    slug: input.slug,
    description: source.description,
    usageInstructions: source.usageInstructions,
    status: source.status,
    includeInSimplified: source.includeInSimplified,
    featured: false,
    createdBy: input.createdBy,
    creator: source.creator,
    createdAt: input.now,
    updatedAt: input.now,
    details: writeDetails(input.details),
  });
  await replaceTags(db, source.brandId, input.id, await tagsForAsset(db, source.id));
}

async function insertCopiedFile(
  db: AppDatabase,
  assetId: string,
  blob: CopiedObject,
  originalName: string,
  now: Date,
) {
  await db.insert(assetFiles).values({
    id: randomUUID(),
    assetId,
    storageKey: blob.storageKey,
    originalName,
    contentType: blob.contentType,
    sizeBytes: blob.sizeBytes,
    checksumSha256: blob.checksumSha256,
    createdAt: now,
  });
}

function nextCopyName(name: string, taken: Set<string>): string {
  const trimmed = name.trim() || "Asset";
  const stem = trimmed.replace(/ copy(?: \d+)?$/i, "").trim() || trimmed;
  for (let index = 1; index <= 100; index += 1) {
    const suffix = index === 1 ? " copy" : " copy " + index;
    const candidate = (stem.slice(0, Math.max(1, 180 - suffix.length)) + suffix).slice(0, 180);
    if (!taken.has(candidate.toLowerCase())) {
      taken.add(candidate.toLowerCase());
      return candidate;
    }
  }
  return (stem.slice(0, 160) + " " + randomUUID().slice(0, 8)).slice(0, 180);
}

function copyFileName(name: string): string {
  const base = (name.split(/[/\\]/).pop() ?? name).trim() || "file";
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : "";
  const numbered = stem.match(/^(.*?) copy (\d+)$/i);
  const plain = stem.match(/^(.*?) copy$/i);
  const root = (numbered?.[1] ?? plain?.[1] ?? stem).trim() || stem;
  const next = numbered ? Number(numbered[2]) + 1 : plain ? 2 : 1;
  const suffix = next === 1 ? " copy" : " copy " + next;
  return (root.slice(0, Math.max(1, 180 - suffix.length - ext.length)) + suffix + ext).slice(0, 180);
}

export async function renameAsset(db: AppDatabase, id: string, name: string) {
  const current = await getAsset(db, id);
  if (!current) {
    return null;
  }
  const existing = await db.select().from(assets).where(eq(assets.brandId, current.brandId));
  await db
    .update(assets)
    .set({
      name,
      slug: uniqueSlug(
        name,
        existing.filter((item) => item.id !== id).map((item) => item.slug),
      ),
      updatedAt: new Date(),
    })
    .where(eq(assets.id, id));
  const originalName = current.file ? fileNameKeepingExtension(current.file.originalName, name) : name;
  if (current.file) {
    await db.update(assetFiles).set({ originalName }).where(eq(assetFiles.assetId, id));
  }
  const pages = await db.select().from(guidelinePages);
  for (const page of pages) {
    const next = documentWithAssetName(page.document, id, originalName);
    if (next !== null) {
      await saveGuidelinePage(db, page.categoryId, next);
    }
  }
  return getAsset(db, id);
}

export async function setAssetFeatured(db: AppDatabase, id: string, featured: boolean) {
  const rows = await db.select().from(assets).where(eq(assets.id, id));
  if (!rows[0] || rows[0].deletedAt) {
    return null;
  }
  await db.update(assets).set({ featured, updatedAt: new Date() }).where(eq(assets.id, id));
  return getAsset(db, id);
}

export async function setAssetSimplified(db: AppDatabase, id: string, includeInSimplified: boolean) {
  const rows = await db.select().from(assets).where(eq(assets.id, id));
  if (!rows[0] || rows[0].deletedAt) {
    return null;
  }
  await db.update(assets).set({ includeInSimplified, updatedAt: new Date() }).where(eq(assets.id, id));
  return getAsset(db, id);
}

export async function setBrandSimplified(db: AppDatabase, brandId: string, includeInSimplified: boolean): Promise<string[]> {
  const now = new Date();
  if (!includeInSimplified) {
    await db.update(assets).set({ includeInSimplified: false, updatedAt: now }).where(eq(assets.brandId, brandId));
    return [];
  }
  const listed = await listAssets(db, brandId);
  const selected = listed
    .filter((asset) => asset.status !== "archived" && !asset.tags.includes("download"))
    .map((asset) => asset.id);
  await db.update(assets).set({ includeInSimplified: false, updatedAt: now }).where(eq(assets.brandId, brandId));
  for (let index = 0; index < selected.length; index += 400) {
    const chunk = selected.slice(index, index + 400);
    await db
      .update(assets)
      .set({ includeInSimplified: true, updatedAt: now })
      .where(and(eq(assets.brandId, brandId), inArray(assets.id, chunk)));
  }
  return selected;
}

export async function setAssetCreator(db: AppDatabase, id: string, creator: string) {
  const rows = await db.select().from(assets).where(eq(assets.id, id));
  if (!rows[0] || rows[0].deletedAt) {
    return null;
  }
  await db.update(assets).set({ creator: creator.trim().slice(0, 180), updatedAt: new Date() }).where(eq(assets.id, id));
  return getAsset(db, id);
}

export async function deleteAsset(db: AppDatabase, id: string, options?: { purge?: boolean }) {
  const rows = await db.select().from(assets).where(eq(assets.id, id));
  const current = rows[0];
  if (!current || current.deletedAt) {
    return null;
  }
  const details = readDetails(current.details);
  if (options?.purge) {
    if (details.palette?.role === "member") {
      await detachPaletteMember(db, details.palette.groupId, id);
    }
    const memberIds = details.palette?.role === "group" ? details.palette.memberIds : [];
    const storageKeys: string[] = [];
    for (const assetId of [...memberIds, id]) {
      storageKeys.push(...(await deleteAssetRow(db, assetId)));
    }
    return { storageKeys };
  }
  const now = new Date();
  if (details.palette?.role === "member") {
    await detachPaletteMember(db, details.palette.groupId, id);
  }
  const memberIds = details.palette?.role === "group" ? details.palette.memberIds : [];
  for (const assetId of [...memberIds, id]) {
    const row = assetId === id ? current : (await db.select().from(assets).where(eq(assets.id, assetId)))[0];
    if (!row || row.deletedAt) {
      continue;
    }
    await db.update(assets).set({ deletedAt: now, updatedAt: now }).where(eq(assets.id, assetId));
  }
  return { storageKeys: [] as string[] };
}

export async function restoreAsset(db: AppDatabase, id: string) {
  const rows = await db.select().from(assets).where(eq(assets.id, id));
  const current = rows[0];
  if (!current?.deletedAt) {
    return null;
  }
  const stamp = current.deletedAt.getTime();
  const details = readDetails(current.details);
  const ids = [id];
  if (details.palette?.role === "group") {
    for (const memberId of details.palette.memberIds) {
      const member = (await db.select().from(assets).where(eq(assets.id, memberId)))[0];
      if (member?.deletedAt && member.deletedAt.getTime() === stamp) {
        ids.push(memberId);
      }
    }
  }
  const now = new Date();
  for (const assetId of ids) {
    await db.update(assets).set({ deletedAt: null, updatedAt: now }).where(eq(assets.id, assetId));
  }
  if (details.palette?.role === "member") {
    await attachPaletteMember(db, details.palette.groupId, id);
  }
  return getAsset(db, id);
}

export async function clearGuidelinePage(db: AppDatabase, categoryId: string): Promise<{ storageKeys: string[] } | null> {
  const category = await findCategory(db, categoryId);
  if (!category) {
    return null;
  }
  const page = await getGuidelinePage(db, categoryId);
  const assetIds = new Set<string>();
  const storageKeys: string[] = [];
  if (page) {
    collectPageAssets(page.document, assetIds, storageKeys);
  }
  const rows = await db.select().from(assets).where(eq(assets.brandId, category.brandId));
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const row of rows) {
    if (row.deletedAt) {
      continue;
    }
    const details = readDetails(row.details);
    if (row.categoryId === categoryId || details.combination?.categoryId === categoryId) {
      assetIds.add(row.id);
    }
  }
  for (const id of [...assetIds]) {
    const palette = readDetails(byId.get(id)?.details).palette;
    if (palette?.role === "group") {
      for (const memberId of palette.memberIds) {
        assetIds.add(memberId);
      }
    }
  }
  await saveGuidelinePage(db, categoryId, JSON.stringify({ intro: "", sections: [] }));
  const documents = await db.select().from(guidelinePages);
  for (const item of documents) {
    if (item.categoryId === categoryId) {
      continue;
    }
    const next = documentWithoutAssets(item.document, assetIds);
    if (next !== null) {
      await saveGuidelinePage(db, item.categoryId, next);
    }
  }
  const topLevel = [...assetIds].filter((id) => {
    const palette = readDetails(byId.get(id)?.details).palette;
    return !(palette?.role === "member" && assetIds.has(palette.groupId));
  });
  for (const id of topLevel) {
    await deleteAsset(db, id);
  }
  return { storageKeys };
}

export async function deletePageAssets(db: AppDatabase, categoryId: string): Promise<{ count: number } | null> {
  const category = await findCategory(db, categoryId);
  if (!category) {
    return null;
  }
  const rows = await db.select().from(assets).where(eq(assets.brandId, category.brandId));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const assetIds = new Set<string>();
  for (const row of rows) {
    if (row.deletedAt) {
      continue;
    }
    const details = readDetails(row.details);
    if (row.categoryId === categoryId || details.combination?.categoryId === categoryId) {
      assetIds.add(row.id);
    }
  }
  for (const id of [...assetIds]) {
    const palette = readDetails(byId.get(id)?.details).palette;
    if (palette?.role === "group") {
      for (const memberId of palette.memberIds) {
        assetIds.add(memberId);
      }
    }
  }
  const documents = await db.select().from(guidelinePages);
  for (const item of documents) {
    const next = documentWithoutAssets(item.document, assetIds);
    if (next !== null) {
      await saveGuidelinePage(db, item.categoryId, next);
    }
  }
  const topLevel = [...assetIds].filter((id) => {
    const row = byId.get(id);
    if (!row || row.deletedAt) {
      return false;
    }
    const palette = readDetails(row.details).palette;
    return !(palette?.role === "member" && assetIds.has(palette.groupId));
  });
  let count = 0;
  for (const id of topLevel) {
    const removed = await deleteAsset(db, id);
    if (removed) {
      count += 1;
    }
  }
  return { count };
}

export async function updateAsset(
  db: AppDatabase,
  id: string,
  input: {
    subBrandId: string | null;
    categoryId: string | null;
    name: string;
    description: string;
    usageInstructions: string;
    status: string;
    includeInSimplified: boolean;
    featured: boolean;
    creator?: string;
    tags: string[];
    colors?: ColorValue[];
    fonts?: { id: string; style: string }[];
    pack?: boolean;
    downloads?: { id: string; name: string; href?: string }[];
    link?: string;
  },
) {
  const rows = await db.select().from(assets).where(eq(assets.id, id));
  const current = rows[0];
  if (!current || current.deletedAt) {
    return null;
  }
  await assertAssetLinks(db, current.brandId, input.subBrandId, input.categoryId);
  const existing = await db.select().from(assets).where(eq(assets.brandId, current.brandId));
  const stored = readDetails(current.details);
  const applied = input.fonts === undefined
    ? { fonts: stored.fonts, removedStorageKeys: [] as string[] }
    : applyFontStyles(stored.fonts, input.fonts);
  const appliedDownloads = input.downloads === undefined
    ? { downloads: stored.downloads, removedStorageKeys: [] as string[] }
    : applyDownloads(stored.downloads, input.downloads);
  const pack = input.pack === undefined ? stored.pack : input.pack;
  const link = input.link === undefined ? stored.link : input.link;
  const details = writeDetails({
    colors: input.colors === undefined ? stored.colors : input.colors,
    fonts: applied.fonts,
    downloads: appliedDownloads.downloads,
    ...(pack ? { pack: true } : {}),
    ...(stored.palette ? { palette: stored.palette } : {}),
    ...(link ? { link } : {}),
    ...(stored.filter ? { filter: stored.filter } : {}),
  });
  const next = {
    subBrandId: input.subBrandId,
    categoryId: input.categoryId,
    name: input.name,
    slug: uniqueSlug(
      input.name,
      existing.filter((item) => item.id !== id).map((item) => item.slug),
    ),
    description: input.description,
    usageInstructions: input.usageInstructions,
    status: input.status,
    includeInSimplified: input.includeInSimplified,
    featured: input.featured,
    creator: input.creator === undefined ? current.creator : input.creator.trim().slice(0, 180),
    details,
    updatedAt: new Date(),
  };
  await db.update(assets).set(next).where(eq(assets.id, id));
  const savedTags = await replaceTags(db, current.brandId, id, input.tags);
  return {
    asset: presentAsset({ ...current, ...next }, savedTags, await fileSummary(db, id)),
    removedStorageKeys: [...applied.removedStorageKeys, ...appliedDownloads.removedStorageKeys],
  };
}

export async function attachFontFile(
  db: AppDatabase,
  assetId: string,
  fontId: string,
  input: { storageKey: string; originalName: string; contentType: string; sizeBytes: number },
) {
  const rows = await db.select().from(assets).where(eq(assets.id, assetId));
  const current = rows[0];
  if (!current || current.deletedAt) {
    return null;
  }
  const stored = readDetails(current.details);
  const index = stored.fonts.findIndex((font) => font.id === fontId);
  const currentFont = stored.fonts[index];
  if (!currentFont) {
    return null;
  }
  const previousKey = currentFont.storageKey ?? null;
  stored.fonts[index] = {
    id: currentFont.id,
    style: currentFont.style,
    storageKey: input.storageKey,
    originalName: input.originalName,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
  };
  await db
    .update(assets)
    .set({ details: writeDetails(stored), updatedAt: new Date() })
    .where(eq(assets.id, assetId));
  const updated = (await db.select().from(assets).where(eq(assets.id, assetId)))[0];
  if (!updated) {
    return null;
  }
  return {
    previousKey,
    asset: presentAsset(updated, await tagsForAsset(db, assetId), await fileSummary(db, assetId)),
  };
}

export async function getFontFile(db: AppDatabase, assetId: string, fontId: string) {
  const rows = await db.select().from(assets).where(eq(assets.id, assetId));
  if (!rows[0] || rows[0].deletedAt) {
    return null;
  }
  const font = readDetails(rows[0].details).fonts.find((item) => item.id === fontId);
  if (!font?.storageKey || !font.originalName) {
    return null;
  }
  return {
    storageKey: font.storageKey,
    originalName: font.originalName,
    contentType: font.contentType ?? "font/ttf",
    sizeBytes: font.sizeBytes ?? 0,
  };
}

export async function attachDownloadFile(
  db: AppDatabase,
  assetId: string,
  downloadId: string,
  input: { storageKey: string; originalName: string; contentType: string; sizeBytes: number },
) {
  const rows = await db.select().from(assets).where(eq(assets.id, assetId));
  const current = rows[0];
  if (!current || current.deletedAt) {
    return null;
  }
  const stored = readDetails(current.details);
  const index = stored.downloads.findIndex((item) => item.id === downloadId);
  const currentDownload = stored.downloads[index];
  if (!currentDownload) {
    return null;
  }
  const previousKey = currentDownload.storageKey ?? null;
  stored.downloads[index] = {
    id: currentDownload.id,
    name: currentDownload.name,
    storageKey: input.storageKey,
    originalName: input.originalName,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
  };
  await db
    .update(assets)
    .set({ details: writeDetails(stored), updatedAt: new Date() })
    .where(eq(assets.id, assetId));
  const updated = (await db.select().from(assets).where(eq(assets.id, assetId)))[0];
  if (!updated) {
    return null;
  }
  return {
    previousKey,
    asset: presentAsset(updated, await tagsForAsset(db, assetId), await fileSummary(db, assetId)),
  };
}

export async function getDownloadFile(db: AppDatabase, assetId: string, downloadId: string) {
  const rows = await db.select().from(assets).where(eq(assets.id, assetId));
  if (!rows[0] || rows[0].deletedAt) {
    return null;
  }
  const download = readDetails(rows[0].details).downloads.find((item) => item.id === downloadId);
  if (!download?.storageKey || !download.originalName) {
    return null;
  }
  return {
    storageKey: download.storageKey,
    originalName: download.originalName,
    contentType: download.contentType ?? "application/octet-stream",
    sizeBytes: download.sizeBytes ?? 0,
  };
}

export async function listAssetDownloadFiles(db: AppDatabase, assetId: string) {
  const rows = await db.select().from(assets).where(eq(assets.id, assetId));
  if (!rows[0] || rows[0].deletedAt) {
    return null;
  }
  const stored = readDetails(rows[0].details);
  const files: { originalName: string; storageKey: string }[] = [];
  for (const download of stored.downloads) {
    if (download.storageKey && download.originalName) {
      files.push({ originalName: download.originalName, storageKey: download.storageKey });
    }
  }
  for (const font of stored.fonts) {
    if (font.storageKey && font.originalName) {
      files.push({ originalName: font.originalName, storageKey: font.storageKey });
    }
  }
  return files;
}

async function findCategory(db: AppDatabase, id: string) {
  const rows = await db.select().from(categories).where(eq(categories.id, id));
  return rows[0] ?? null;
}

async function siblingCategories(db: AppDatabase, brandId: string, parentId: string | null) {
  const rows = await listCategories(db, brandId);
  return rows
    .filter((category) => category.parentId === parentId)
    .sort((left, right) => left.sortOrder - right.sortOrder);
}

function readDetails(raw: unknown): StoredDetails {
  if (typeof raw !== "string" || !raw) {
    return { colors: [], fonts: [], downloads: [] };
  }
  try {
    const parsed = JSON.parse(raw) as {
      colors?: unknown;
      fonts?: unknown;
      downloads?: unknown;
      pack?: unknown;
      palette?: unknown;
      link?: unknown;
      combination?: unknown;
      filter?: unknown;
    };
    const palette = readPalette(parsed.palette);
    const link = readLink(parsed.link);
    const combination = readCombination(parsed.combination);
    const filter = readFilter(parsed.filter);
    return {
      colors: colorValues(parsed.colors),
      fonts: storedFonts(parsed.fonts),
      downloads: storedDownloads(parsed.downloads),
      ...(parsed.pack === true ? { pack: true } : {}),
      ...(palette ? { palette } : {}),
      ...(link ? { link } : {}),
      ...(combination ? { combination } : {}),
      ...(filter ? { filter } : {}),
    };
  } catch {
    return { colors: [], fonts: [], downloads: [] };
  }
}

function readCombination(value: unknown): StoredCombination | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const record = value as { categoryId?: unknown; id?: unknown; label?: unknown; note?: unknown; colorIds?: unknown };
  const categoryId = typeof record.categoryId === "string" ? record.categoryId.trim() : "";
  const id = typeof record.id === "string" ? record.id.trim() : "";
  const colorIds = Array.isArray(record.colorIds)
    ? record.colorIds.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 8)
    : [];
  if (!categoryId || !id || colorIds.length === 0) {
    return undefined;
  }
  return {
    categoryId,
    id,
    label: typeof record.label === "string" && record.label.trim() ? record.label.trim().slice(0, 180) : "Color combination",
    note: typeof record.note === "string" ? record.note.slice(0, 4000) : "",
    colorIds,
  };
}

function readPalette(value: unknown): StoredPalette | undefined {
  if (!value || typeof value !== "object" || !("role" in value)) {
    return undefined;
  }
  if (value.role === "group" && "memberIds" in value && Array.isArray(value.memberIds)) {
    const memberIds = value.memberIds
      .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      .slice(0, 64);
    return { role: "group", memberIds };
  }
  if (value.role === "member" && "groupId" in value && typeof value.groupId === "string" && value.groupId.trim()) {
    return { role: "member", groupId: value.groupId };
  }
  return undefined;
}

function colorValues(value: unknown): ColorValue[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const colors: ColorValue[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const label = "label" in item && typeof item.label === "string" ? item.label.trim() : "";
    const code = "value" in item && typeof item.value === "string" ? item.value.trim() : "";
    if (label && code) {
      colors.push({ label, value: code });
    }
  }
  return colors;
}

function storedFonts(value: unknown): StoredFont[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const fonts: StoredFont[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || !("id" in item) || !("style" in item)) {
      continue;
    }
    if (typeof item.id !== "string" || typeof item.style !== "string") {
      continue;
    }
    const id = item.id.trim();
    const style = item.style.trim();
    if (!id || !style) {
      continue;
    }
    const font: StoredFont = { id, style };
    if ("storageKey" in item && typeof item.storageKey === "string" && item.storageKey && "originalName" in item && typeof item.originalName === "string") {
      font.storageKey = item.storageKey;
      font.originalName = item.originalName;
      font.contentType = "contentType" in item && typeof item.contentType === "string" ? item.contentType : "font/ttf";
      font.sizeBytes = "sizeBytes" in item && typeof item.sizeBytes === "number" ? item.sizeBytes : 0;
    }
    fonts.push(font);
  }
  return fonts;
}

function storedDownloads(value: unknown): StoredDownload[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const downloads: StoredDownload[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || !("id" in item) || !("name" in item)) {
      continue;
    }
    if (typeof item.id !== "string" || typeof item.name !== "string") {
      continue;
    }
    const id = item.id.trim();
    const name = item.name.trim();
    if (!id || !name) {
      continue;
    }
    const download: StoredDownload = { id, name: name.slice(0, 80) };
    const href = "href" in item && typeof item.href === "string" ? readLink(item.href) : "";
    if (href) {
      download.href = href;
    }
    if ("storageKey" in item && typeof item.storageKey === "string" && item.storageKey && "originalName" in item && typeof item.originalName === "string") {
      download.storageKey = item.storageKey;
      download.originalName = item.originalName;
      download.contentType = "contentType" in item && typeof item.contentType === "string" ? item.contentType : "application/octet-stream";
      download.sizeBytes = "sizeBytes" in item && typeof item.sizeBytes === "number" ? item.sizeBytes : 0;
    }
    downloads.push(download);
  }
  return downloads;
}

function readLink(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  const trimmed = value.trim();
  if ((!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) || trimmed.length > 2000) {
    return "";
  }
  try {
    const url = new URL(trimmed);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) {
      return "";
    }
    return url.href;
  } catch {
    return "";
  }
}

function writeDetails(details: StoredDetails): string {
  return JSON.stringify({
    colors: details.colors,
    fonts: details.fonts.map((font) => (
      font.storageKey && font.originalName
        ? {
            id: font.id,
            style: font.style,
            storageKey: font.storageKey,
            originalName: font.originalName,
            contentType: font.contentType ?? "font/ttf",
            sizeBytes: font.sizeBytes ?? 0,
          }
        : { id: font.id, style: font.style }
    )),
    ...((details.downloads ?? []).length
      ? {
          downloads: details.downloads.map((download) => storedDownloadJson(download)),
        }
      : {}),
    ...(details.pack ? { pack: true } : {}),
    ...(details.palette ? { palette: details.palette } : {}),
    ...(details.link ? { link: details.link } : {}),
    ...(details.combination ? { combination: details.combination } : {}),
    ...(details.filter ? { filter: details.filter } : {}),
  });
}

function readFilter(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim().slice(0, 40);
}

function toPublicFont(font: StoredFont): FontStyleSummary {
  return {
    id: font.id,
    style: font.style,
    file: font.storageKey && font.originalName
      ? {
          originalName: font.originalName,
          contentType: font.contentType ?? "font/ttf",
          sizeBytes: font.sizeBytes ?? 0,
        }
      : null,
  };
}

function presentAsset<T extends { details: string }>(asset: T, tags: string[], file: AssetFileSummary | null) {
  const parsed = readDetails(asset.details);
  const { details, ...rest } = asset;
  void details;
  return {
    ...rest,
    tags,
    file,
    colors: parsed.colors,
    fonts: parsed.fonts.map(toPublicFont),
    downloads: parsed.downloads.map(toPublicDownload),
    pack: parsed.pack === true,
    palette: parsed.palette ?? null,
    link: parsed.link ?? null,
    combination: parsed.combination ?? null,
    filter: parsed.filter ?? "",
  };
}

function storedDownloadFromWrite(item: { id: string; name: string; href?: string }): StoredDownload {
  const href = item.href ? readLink(item.href) : "";
  return href ? { id: item.id, name: item.name, href } : { id: item.id, name: item.name };
}

function storedDownloadJson(download: StoredDownload) {
  const href = download.href ? { href: download.href } : {};
  if (download.storageKey && download.originalName) {
    return {
      id: download.id,
      name: download.name,
      ...href,
      storageKey: download.storageKey,
      originalName: download.originalName,
      contentType: download.contentType ?? "application/octet-stream",
      sizeBytes: download.sizeBytes ?? 0,
    };
  }
  return { id: download.id, name: download.name, ...href };
}

function toPublicDownload(download: StoredDownload): DownloadSummary {
  return {
    id: download.id,
    name: download.name,
    href: download.href ?? null,
    file: download.storageKey && download.originalName
      ? {
          originalName: download.originalName,
          contentType: download.contentType ?? "application/octet-stream",
          sizeBytes: download.sizeBytes ?? 0,
        }
      : null,
  };
}

function applyDownloads(previous: StoredDownload[], next: { id: string; name: string; href?: string }[]) {
  const nextIds = new Set(next.map((item) => item.id));
  const removedStorageKeys = previous.flatMap((item) => (!nextIds.has(item.id) && item.storageKey ? [item.storageKey] : []));
  const downloads = next.map((item) => {
    const old = previous.find((current) => current.id === item.id);
    if (item.href === undefined) {
      if (!old) {
        return { id: item.id, name: item.name };
      }
      return { ...old, id: item.id, name: item.name };
    }
    const href = readLink(item.href);
    if (href) {
      if (old?.storageKey) {
        removedStorageKeys.push(old.storageKey);
      }
      return { id: item.id, name: item.name, href };
    }
    if (!old?.storageKey || !old.originalName) {
      return { id: item.id, name: item.name };
    }
    return {
      id: item.id,
      name: item.name,
      storageKey: old.storageKey,
      originalName: old.originalName,
      contentType: old.contentType,
      sizeBytes: old.sizeBytes,
    };
  });
  return { downloads, removedStorageKeys };
}

function applyFontStyles(previous: StoredFont[], next: { id: string; style: string }[]) {
  const nextIds = new Set(next.map((font) => font.id));
  const removedStorageKeys = previous.flatMap((font) => (!nextIds.has(font.id) && font.storageKey ? [font.storageKey] : []));
  const fonts = next.map((font) => {
    const old = previous.find((item) => item.id === font.id);
    if (!old?.storageKey || !old.originalName) {
      return { id: font.id, style: font.style };
    }
    return {
      id: font.id,
      style: font.style,
      storageKey: old.storageKey,
      originalName: old.originalName,
      contentType: old.contentType,
      sizeBytes: old.sizeBytes,
    };
  });
  return { fonts, removedStorageKeys };
}

async function fileSummary(db: AppDatabase, assetId: string): Promise<AssetFileSummary | null> {
  const file = await getAssetFileRecord(db, assetId);
  if (!file) {
    return null;
  }
  return { originalName: file.originalName, contentType: file.contentType, sizeBytes: file.sizeBytes };
}

async function tagsForAsset(db: AppDatabase, assetId: string) {
  const links = await db.select().from(assetTags).where(eq(assetTags.assetId, assetId));
  if (links.length === 0) {
    return [];
  }
  const names: string[] = [];
  for (const link of links) {
    const rows = await db.select().from(tags).where(eq(tags.id, link.tagId));
    if (rows[0]) {
      names.push(rows[0].name);
    }
  }
  return names.sort();
}

async function replaceTags(db: AppDatabase, brandId: string, assetId: string, names: string[]) {
  await db.delete(assetTags).where(eq(assetTags.assetId, assetId));
  const unique = [...new Set(names.map((name) => name.trim().toLowerCase()).filter(Boolean))];
  for (const name of unique) {
    const found = await db.select().from(tags).where(and(eq(tags.brandId, brandId), eq(tags.name, name)));
    const tag =
      found[0] ??
      ({
        id: randomUUID(),
        brandId,
        name,
      } as const);
    if (!found[0]) {
      await db.insert(tags).values(tag);
    }
    await db.insert(assetTags).values({ assetId, tagId: tag.id });
  }
  return unique.sort();
}

async function assertAssetLinks(db: AppDatabase, brandId: string, subBrandId: string | null, categoryId: string | null) {
  if (subBrandId) {
    const rows = await db.select().from(subBrands).where(eq(subBrands.id, subBrandId));
    if (!rows[0] || rows[0].brandId !== brandId) {
      throw new Error("Choose a sub-brand from this sample brand");
    }
  }
  if (categoryId) {
    const category = await findCategory(db, categoryId);
    if (!category || category.brandId !== brandId) {
      throw new Error("Choose a category from this sample brand");
    }
  }
}

async function detachPaletteMember(db: AppDatabase, groupId: string, memberId: string) {
  const rows = await db.select().from(assets).where(eq(assets.id, groupId));
  const group = rows[0];
  if (!group) {
    return;
  }
  const details = readDetails(group.details);
  if (details.palette?.role !== "group") {
    return;
  }
  await db
    .update(assets)
    .set({
      details: writeDetails({
        ...details,
        palette: { role: "group", memberIds: details.palette.memberIds.filter((item) => item !== memberId) },
      }),
      updatedAt: new Date(),
    })
    .where(eq(assets.id, groupId));
}

async function attachPaletteMember(db: AppDatabase, groupId: string, memberId: string) {
  const rows = await db.select().from(assets).where(eq(assets.id, groupId));
  const group = rows[0];
  if (!group || group.deletedAt) {
    return;
  }
  const details = readDetails(group.details);
  if (details.palette?.role !== "group" || details.palette.memberIds.includes(memberId)) {
    return;
  }
  await db
    .update(assets)
    .set({
      details: writeDetails({
        ...details,
        palette: { role: "group", memberIds: [...details.palette.memberIds, memberId] },
      }),
      updatedAt: new Date(),
    })
    .where(eq(assets.id, groupId));
}

function collectPageAssets(document: string, assetIds: Set<string>, storageKeys: string[]): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(document);
  } catch {
    return;
  }
  if (!parsed || typeof parsed !== "object" || !("sections" in parsed) || !Array.isArray(parsed.sections)) {
    return;
  }
  for (const section of parsed.sections) {
    if (!section || typeof section !== "object") {
      continue;
    }
    const record = section as { images?: unknown; files?: unknown };
    if (Array.isArray(record.images)) {
      for (const image of record.images) {
        if (image && typeof image === "object" && typeof (image as { storageKey?: unknown }).storageKey === "string") {
          storageKeys.push((image as { storageKey: string }).storageKey);
        }
      }
    }
    if (Array.isArray(record.files)) {
      for (const file of record.files) {
        if (!file || typeof file !== "object") {
          continue;
        }
        const item = file as { assetId?: unknown; storageKey?: unknown };
        if (typeof item.assetId === "string" && item.assetId) {
          assetIds.add(item.assetId);
        }
        if (typeof item.storageKey === "string" && item.storageKey) {
          storageKeys.push(item.storageKey);
        }
      }
    }
  }
}

function fileNameKeepingExtension(currentName: string, nextName: string): string {
  const base = currentName.split(/[/\\]/).pop() ?? currentName;
  const dot = base.lastIndexOf(".");
  if (dot <= 0) {
    return nextName;
  }
  const extension = base.slice(dot);
  if (nextName.toLowerCase().endsWith(extension.toLowerCase())) {
    return nextName;
  }
  return nextName + extension;
}

function documentWithAssetName(document: string, assetId: string, originalName: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(document);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || !("sections" in parsed) || !Array.isArray(parsed.sections)) {
    return null;
  }
  let changed = false;
  for (const section of parsed.sections) {
    if (!section || typeof section !== "object" || !("files" in section) || !Array.isArray(section.files)) {
      continue;
    }
    for (const file of section.files) {
      if (!file || typeof file !== "object") {
        continue;
      }
      const record = file as { assetId?: unknown; originalName?: unknown };
      if (record.assetId === assetId && record.originalName !== originalName) {
        record.originalName = originalName;
        changed = true;
      }
    }
  }
  return changed ? JSON.stringify(parsed) : null;
}

function documentWithoutAssets(document: string, assetIds: Set<string>): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(document);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || !("sections" in parsed) || !Array.isArray(parsed.sections)) {
    return null;
  }
  let changed = false;
  for (const section of parsed.sections) {
    if (!section || typeof section !== "object" || !("files" in section) || !Array.isArray(section.files)) {
      continue;
    }
    const files = section.files.filter((file: unknown) => {
      if (!file || typeof file !== "object") {
        return true;
      }
      const assetId = (file as { assetId?: unknown }).assetId;
      if (typeof assetId === "string" && assetIds.has(assetId)) {
        changed = true;
        return false;
      }
      return true;
    });
    section.files = files;
  }
  return changed ? JSON.stringify(parsed) : null;
}

async function deleteAssetRow(db: AppDatabase, id: string): Promise<string[]> {
  const rows = await db.select().from(assets).where(eq(assets.id, id));
  const current = rows[0];
  if (!current) {
    return [];
  }
  const file = await getAssetFileRecord(db, id);
  const stored = readDetails(current.details);
  const fontKeys = stored.fonts.flatMap((font) => (font.storageKey ? [font.storageKey] : []));
  const downloadKeys = stored.downloads.flatMap((item) => (item.storageKey ? [item.storageKey] : []));
  await db.delete(assetTags).where(eq(assetTags.assetId, id));
  await db.delete(assetFiles).where(eq(assetFiles.assetId, id));
  await db.delete(assets).where(eq(assets.id, id));
  return [...(file ? [file.storageKey] : []), ...fontKeys, ...downloadKeys];
}

function takeSlug(name: string, used: string[]): string {
  const slug = uniqueSlug(name, used);
  used.push(slug);
  return slug;
}

function uniqueSlug(name: string, used: string[]) {
  const base = slugify(name);
  if (!used.includes(base)) {
    return base;
  }
  let index = 2;
  while (used.includes(base + "-" + index)) {
    index += 1;
  }
  return base + "-" + index;
}
