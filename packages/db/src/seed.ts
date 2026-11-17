import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "./client.ts";
import { createCategory, deleteCategory } from "./library.ts";
import { assets, brands, categories, subBrands, users } from "./schema.ts";

export const BRAND_SLUG = "thefork";
export const BRAND_NAME = "TheFork";
const LEGACY_SLUG = "harbor-pine";

const COMPANY_FOLDERS = [
  "Logos",
  "Color",
  "Typography",
  "Graphic Device",
  "Illustrations",
  "Art Direction",
  "Tone of Voice",
  "Guidelines in PDF",
  "Full Guidelines in Figma",
  "Digital Library",
  "Templates & Other Graphic Resources",
  "Michelin Co-Branding",
  "Gift Card",
];

const COMPANY_SUB_BRANDS = [
  "TheFork Manager",
  "TheFork Yums",
  "TheFork Insider",
  "TheFork Pay",
  "TheFork Awards",
  "TheFork Festival",
  "TheFork Summer",
];

const FOLDER_ALIASES: Record<string, string> = {
  Colors: "Color",
  "Co-branded Logos": "Michelin Co-Branding",
  "Sub-brands": "Michelin Co-Branding",
  Iconography: "Graphic Device",
  "Patterns & Graphics": "Graphic Device",
  Photography: "Digital Library",
  Textures: "Graphic Device",
  "Social Media Templates": "Templates & Other Graphic Resources",
  "Presentation Templates": "Templates & Other Graphic Resources",
  Documents: "Guidelines in PDF",
  "Social Media": "Templates & Other Graphic Resources",
  Campaigns: "Templates & Other Graphic Resources",
};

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

async function syncCompanyFolders(db: AppDatabase, brandId: string) {
  const existing = await db.select().from(categories).where(eq(categories.brandId, brandId));
  const kept = new Map<string, string>();

  for (const [index, name] of COMPANY_FOLDERS.entries()) {
    const match = existing.find((category) => category.name === name);
    if (match) {
      await db
        .update(categories)
        .set({ parentId: null, sortOrder: index, updatedAt: new Date() })
        .where(eq(categories.id, match.id));
      kept.set(name, match.id);
      continue;
    }
    const created = await createCategory(db, {
      brandId,
      parentId: null,
      name,
      description: "",
      icon: "",
      visibility: "visible",
    });
    await db.update(categories).set({ sortOrder: index }).where(eq(categories.id, created.id));
    kept.set(name, created.id);
  }

  const fallbackId = kept.get("Templates & Other Graphic Resources");
  const current = await db.select().from(categories).where(eq(categories.brandId, brandId));
  for (const category of current) {
    if (kept.get(category.name) === category.id) {
      continue;
    }
    const targetName = FOLDER_ALIASES[category.name];
    const targetId = (targetName ? kept.get(targetName) : undefined) ?? fallbackId;
    if (!targetId) {
      continue;
    }
    await db
      .update(assets)
      .set({ categoryId: targetId, updatedAt: new Date() })
      .where(eq(assets.categoryId, category.id));
  }

  const keepIds = new Set(kept.values());
  for (let pass = 0; pass < 6; pass += 1) {
    const rows = await db.select().from(categories).where(eq(categories.brandId, brandId));
    let removed = false;
    for (const category of rows) {
      if (keepIds.has(category.id) || rows.some((item) => item.parentId === category.id)) {
        continue;
      }
      if ((await deleteCategory(db, category.id)) === "deleted") {
        removed = true;
      }
    }
    if (!removed) {
      break;
    }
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
