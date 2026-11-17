import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { AppDatabase } from "./client.ts";
import { assetFiles, assetTags, assets, brands, categories, guidelinePages, sessions, subBrands, tags, users } from "./schema.ts";
import { BRAND_SLUG, slugify } from "./seed.ts";

export type AssetFileSummary = {
  originalName: string;
  contentType: string;
  sizeBytes: number;
};

export type ColorValue = { label: string; value: string };

export type FontStyleSummary = { id: string; style: string; file: AssetFileSummary | null };

type StoredFont = {
  id: string;
  style: string;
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
  palette?: StoredPalette;
  link?: string;
  combination?: StoredCombination;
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
  const assetRows = (await db.select().from(assets).where(eq(assets.brandId, brandId))).filter(
    (asset) => readDetails(asset.details).palette?.role !== "member",
  );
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
  return { ...current, ...next };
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
  const owned = rows.filter((row) => readDetails(row.details).combination?.categoryId === categoryId);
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
  sections: { id: string; title: string }[];
};

function sectionTitles(document: string): { id: string; title: string }[] {
  try {
    const parsed = JSON.parse(document) as { sections?: unknown };
    if (!Array.isArray(parsed.sections)) {
      return [];
    }
    const sections: { id: string; title: string }[] = [];
    for (const item of parsed.sections) {
      if (!item || typeof item !== "object") {
        continue;
      }
      const record = item as { id?: unknown; title?: unknown };
      const title = typeof record.title === "string" ? record.title.trim() : "";
      if (typeof record.id !== "string" || !record.id || !title) {
        continue;
      }
      sections.push({ id: record.id, title });
    }
    return sections;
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
  const rows = await db.select().from(assets).where(eq(assets.brandId, brandId)).orderBy(asc(assets.name));
  return Promise.all(rows.map(async (asset) => presentAsset(asset, await tagsForAsset(db, asset.id), await fileSummary(db, asset.id))));
}

export async function getAsset(db: AppDatabase, id: string) {
  const rows = await db.select().from(assets).where(eq(assets.id, id));
  const asset = rows[0];
  if (!asset) {
    return null;
  }
  return presentAsset(asset, await tagsForAsset(db, asset.id), await fileSummary(db, asset.id));
}

export async function getAssetFileRecord(db: AppDatabase, assetId: string) {
  const rows = await db.select().from(assetFiles).where(eq(assetFiles.assetId, assetId));
  return rows[0] ?? null;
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
  if (!asset[0]) {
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
        palette: { role: "member", groupId },
      }),
    };
    await db.insert(assets).values(asset);
    members.push(presentAsset(asset, [], null));
  }
  return { palette: presentAsset(group, [], null), colors: members };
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
  if (current.file) {
    await db.update(assetFiles).set({ originalName: name }).where(eq(assetFiles.assetId, id));
  }
  return getAsset(db, id);
}

export async function setAssetFeatured(db: AppDatabase, id: string, featured: boolean) {
  const rows = await db.select().from(assets).where(eq(assets.id, id));
  if (!rows[0]) {
    return null;
  }
  await db.update(assets).set({ featured, updatedAt: new Date() }).where(eq(assets.id, id));
  return getAsset(db, id);
}

export async function setAssetSimplified(db: AppDatabase, id: string, includeInSimplified: boolean) {
  const rows = await db.select().from(assets).where(eq(assets.id, id));
  if (!rows[0]) {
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
    .filter((asset) => asset.status !== "archived" && asset.palette?.role !== "member" && !asset.tags.includes("download"))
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
  if (!rows[0]) {
    return null;
  }
  await db.update(assets).set({ creator: creator.trim().slice(0, 180), updatedAt: new Date() }).where(eq(assets.id, id));
  return getAsset(db, id);
}

export async function deleteAsset(db: AppDatabase, id: string) {
  const rows = await db.select().from(assets).where(eq(assets.id, id));
  const current = rows[0];
  if (!current) {
    return null;
  }
  const details = readDetails(current.details);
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
    link?: string;
  },
) {
  const rows = await db.select().from(assets).where(eq(assets.id, id));
  const current = rows[0];
  if (!current) {
    return null;
  }
  await assertAssetLinks(db, current.brandId, input.subBrandId, input.categoryId);
  const existing = await db.select().from(assets).where(eq(assets.brandId, current.brandId));
  const stored = readDetails(current.details);
  const applied = input.fonts === undefined
    ? { fonts: stored.fonts, removedStorageKeys: [] as string[] }
    : applyFontStyles(stored.fonts, input.fonts);
  const link = input.link === undefined ? stored.link : input.link;
  const details = writeDetails({
    colors: input.colors === undefined ? stored.colors : input.colors,
    fonts: applied.fonts,
    ...(stored.palette ? { palette: stored.palette } : {}),
    ...(link ? { link } : {}),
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
    removedStorageKeys: applied.removedStorageKeys,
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
  if (!current) {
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
  const font = readDetails(rows[0]?.details).fonts.find((item) => item.id === fontId);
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
    return { colors: [], fonts: [] };
  }
  try {
    const parsed = JSON.parse(raw) as { colors?: unknown; fonts?: unknown; palette?: unknown; link?: unknown; combination?: unknown };
    const palette = readPalette(parsed.palette);
    const link = readLink(parsed.link);
    const combination = readCombination(parsed.combination);
    return {
      colors: colorValues(parsed.colors),
      fonts: storedFonts(parsed.fonts),
      ...(palette ? { palette } : {}),
      ...(link ? { link } : {}),
      ...(combination ? { combination } : {}),
    };
  } catch {
    return { colors: [], fonts: [] };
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
    ...(details.palette ? { palette: details.palette } : {}),
    ...(details.link ? { link: details.link } : {}),
    ...(details.combination ? { combination: details.combination } : {}),
  });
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
    palette: parsed.palette ?? null,
    link: parsed.link ?? null,
    combination: parsed.combination ?? null,
  };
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

async function deleteAssetRow(db: AppDatabase, id: string): Promise<string[]> {
  const rows = await db.select().from(assets).where(eq(assets.id, id));
  const current = rows[0];
  if (!current) {
    return [];
  }
  const file = await getAssetFileRecord(db, id);
  const fontKeys = readDetails(current.details).fonts.flatMap((font) => (font.storageKey ? [font.storageKey] : []));
  await db.delete(assetTags).where(eq(assetTags.assetId, id));
  await db.delete(assetFiles).where(eq(assetFiles.assetId, id));
  await db.delete(assets).where(eq(assets.id, id));
  return [...(file ? [file.storageKey] : []), ...fontKeys];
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
