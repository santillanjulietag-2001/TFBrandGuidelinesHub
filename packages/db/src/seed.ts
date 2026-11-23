import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "./client.ts";
import { COMPANY_FOLDERS, retiredCompanyFolders } from "./company-folders.ts";
import { readAppMeta, writeAppMeta } from "./home.ts";
import { createCategory, deleteCategory } from "./library.ts";
import { assets, brands, categories, subBrands, users } from "./schema.ts";

export const BRAND_SLUG = "thefork";
export const BRAND_NAME = "TheFork";
const LEGACY_SLUG = "harbor-pine";
const DROPPED_FOLDERS = ["Digital Library", "Templates & Other Graphic Resources"];
const DROPPED_FOLDERS_KEY = "dropped_company_folders";

const COMPANY_SUB_BRANDS = [
  "TheFork Manager",
  "TheFork Yums",
  "TheFork Insider",
  "TheFork Pay",
  "TheFork Awards",
  "TheFork Festival",
  "TheFork Summer",
];

const MEMBER_ROLE = "Member";
const BRAND_TEAM = "Brand";

export const BRAND_TEAM_MEMBERS = [
  { email: "carolina.rodriguez@thefork.brand", name: "Carolina Rodriguez" },
  { email: "laia.lleopart@thefork.brand", name: "Laia Lleopart" },
  { email: "milagros.tamayo@thefork.brand", name: "Milagros Tamayo" },
  { email: "rossella.bosnia@thefork.brand", name: "Rossella Bosnia" },
  { email: "lena.fixl@thefork.brand", name: "Lena Fixl" },
  { email: "antonio.jimenez@thefork.brand", name: "Antonio D Jiménez" },
  { email: "anna.birkstedt@thefork.brand", name: "Anna Birkstedt" },
  { email: "michela.santoro@thefork.brand", name: "Michela Santoro" },
];

export async function ensureAdmin(
  db: AppDatabase,
  input: { email: string; name: string; passwordHash: string },
) {
  const email = input.email.trim().toLowerCase();
  const existing = await db.select().from(users).where(eq(users.email, email));
  if (existing[0]) {
    return existing[0];
  }

  const user = {
    id: randomUUID(),
    email,
    name: input.name.trim(),
    passwordHash: input.passwordHash,
    role: MEMBER_ROLE,
    team: BRAND_TEAM,
    createdAt: new Date(),
  };
  await db.insert(users).values(user);
  return user;
}

export async function ensureBrandTeam(
  db: AppDatabase,
  input: { accountEmail: string; invitedPasswordHash: string },
) {
  const email = input.accountEmail.trim().toLowerCase();
  const accountRows = await db.select().from(users).where(eq(users.email, email));
  const account = accountRows[0];
  if (account && account.name.trim().toLowerCase() === "admin") {
    await db
      .update(users)
      .set({ name: "Julieta Santillan", role: MEMBER_ROLE, team: BRAND_TEAM })
      .where(eq(users.id, account.id));
  } else if (account) {
    await db.update(users).set({ role: account.role || MEMBER_ROLE, team: account.team || BRAND_TEAM }).where(eq(users.id, account.id));
  }

  for (const member of BRAND_TEAM_MEMBERS) {
    const existing = await db.select().from(users).where(eq(users.email, member.email));
    if (existing[0]) {
      continue;
    }
    await db.insert(users).values({
      id: randomUUID(),
      email: member.email,
      name: member.name,
      passwordHash: input.invitedPasswordHash,
      role: MEMBER_ROLE,
      team: BRAND_TEAM,
      createdAt: new Date(),
    });
  }
}

export async function seedSampleBrand(db: AppDatabase) {
  const named = await ensureBrand(db);
  await renamePlaceholderAsset(db, named.id);
  await syncCompanyFolders(db, named.id);
  await syncSubBrands(db, named.id);
  return named;
}

async function ensureBrand(db: AppDatabase) {
  const current = await db.select().from(brands).where(eq(brands.slug, BRAND_SLUG));
  if (current[0]) {
    if (current[0].name !== BRAND_NAME) {
      await db.update(brands).set({ name: BRAND_NAME, updatedAt: new Date() }).where(eq(brands.id, current[0].id));
      return { ...current[0], name: BRAND_NAME };
    }
    return current[0];
  }

  const legacy = await db.select().from(brands).where(eq(brands.slug, LEGACY_SLUG));
  if (legacy[0]) {
    await db.update(brands).set({ name: BRAND_NAME, slug: BRAND_SLUG, updatedAt: new Date() }).where(eq(brands.id, legacy[0].id));
    await db
      .update(categories)
      .set({ description: "You can rename or remove this category." })
      .where(and(eq(categories.brandId, legacy[0].id), eq(categories.description, "Sample category. You can rename or remove it.")));
    return { ...legacy[0], name: BRAND_NAME, slug: BRAND_SLUG };
  }

  const now = new Date();
  const brand = {
    id: randomUUID(),
    name: BRAND_NAME,
    slug: BRAND_SLUG,
    isSample: true,
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(brands).values(brand);
  return brand;
}

async function syncSubBrands(db: AppDatabase, brandId: string) {
  const existing = await db.select().from(subBrands).where(eq(subBrands.brandId, brandId));
  for (const [index, name] of COMPANY_SUB_BRANDS.entries()) {
    const createdAt = new Date(Date.UTC(2024, 0, index + 1));
    const match = existing.find((item) => item.name === name);
    if (match) {
      await db.update(subBrands).set({ createdAt }).where(eq(subBrands.id, match.id));
      continue;
    }
    await db.insert(subBrands).values({
      id: randomUUID(),
      brandId,
      name,
      slug: slugify(name),
      createdAt,
    });
  }
}

async function dropRemovedCompanyFolders(db: AppDatabase, brandId: string) {
  if ((await readAppMeta(db, DROPPED_FOLDERS_KEY)) === "done") {
    return;
  }
  const existing = await db.select().from(categories).where(eq(categories.brandId, brandId));
  for (const category of existing) {
    if ((DROPPED_FOLDERS as readonly string[]).includes(category.name)) {
      await deleteCategory(db, category.id);
    }
  }
  await writeAppMeta(db, DROPPED_FOLDERS_KEY, "done");
}

async function syncCompanyFolders(db: AppDatabase, brandId: string) {
  await dropRemovedCompanyFolders(db, brandId);
  const existing = await db.select().from(categories).where(eq(categories.brandId, brandId));
  const present = new Set(existing.map((category) => category.name));
  const retired = await retiredCompanyFolders(db);
  for (const name of COMPANY_FOLDERS) {
    if (present.has(name) || retired.has(name)) {
      continue;
    }
    await createCategory(db, {
      brandId,
      parentId: null,
      name,
      description: "",
      icon: "",
      visibility: "visible",
    });
  }
}

async function renamePlaceholderAsset(db: AppDatabase, brandId: string) {
  const rows = await db.select().from(assets).where(and(eq(assets.brandId, brandId), eq(assets.name, "Sample pine mark")));
  const asset = rows[0];
  if (!asset) {
    return;
  }
  await db
    .update(assets)
    .set({
      name: "Primary logo",
      description: "Placeholder logo for TheFork. Replace the file with the one you want to keep.",
      usageInstructions: "Use the uploaded file as the current logo.",
      updatedAt: new Date(),
    })
    .where(eq(assets.id, asset.id));
}

export function slugify(value: string): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "item";
}
