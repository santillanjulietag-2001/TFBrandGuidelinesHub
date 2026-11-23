import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase } from "./client.ts";
import { createCategory, deleteCategory, listCategories, seedSampleBrand, updateCategory } from "./index.ts";
import { runMigrations } from "./migrate.ts";
import { brands, categories } from "./schema.ts";
import { BRAND_SLUG } from "./seed.ts";

test("deleted company folders stay deleted and the removed defaults do not return", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-seed-"));
  const databasePath = path.join(directory, "hub.sqlite");
  runMigrations(databasePath, path.resolve(import.meta.dirname, "../migrations"));
  const { db, sqlite } = createSqliteDatabase(databasePath);
  try {
    const now = new Date();
    const brandId = randomUUID();
    await db.insert(brands).values({
      id: brandId,
      name: "TheFork",
      slug: BRAND_SLUG,
      isSample: true,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(categories).values([
      folder(brandId, "Digital Library", "digital-library", 0, now),
      folder(brandId, "Templates & Other Graphic Resources", "templates", 1, now),
      folder(brandId, "Seasonal", "seasonal", 2, now),
    ]);

    await seedSampleBrand(db);
    const first = await names(db, brandId);
    assert.equal(first.includes("Digital Library"), false);
    assert.equal(first.includes("Templates & Other Graphic Resources"), false);
    assert.equal(first.includes("Logos"), true);
    assert.equal(first.includes("Gift Card"), true);
    assert.equal(first.includes("Seasonal"), true);

    const giftCard = (await listCategories(db, brandId)).find((category) => category.name === "Gift Card");
    const michelin = (await listCategories(db, brandId)).find((category) => category.name === "Michelin Co-Branding");
    assert.ok(giftCard && michelin);
    assert.equal(await deleteCategory(db, giftCard.id), "deleted");
    await updateCategory(db, michelin.id, {
      name: "Partners",
      description: michelin.description,
      icon: michelin.icon,
      visibility: michelin.visibility,
    });

    await seedSampleBrand(db);
    const second = await names(db, brandId);
    assert.equal(second.includes("Gift Card"), false);
    assert.equal(second.includes("Michelin Co-Branding"), false);
    assert.equal(second.includes("Partners"), true);
    assert.equal(second.includes("Seasonal"), true);
    assert.equal(second.includes("Logos"), true);

    await createCategory(db, {
      brandId,
      parentId: null,
      name: "Digital Library",
      description: "",
      icon: "",
      visibility: "visible",
    });
    await seedSampleBrand(db);
    const third = await names(db, brandId);
    assert.equal(third.includes("Digital Library"), true);
    assert.equal(third.includes("Gift Card"), false);
  } finally {
    sqlite.close();
  }
});

function folder(brandId: string, name: string, slug: string, sortOrder: number, now: Date) {
  return {
    id: randomUUID(),
    brandId,
    parentId: null,
    name,
    slug,
    description: "",
    icon: "",
    sortOrder,
    visibility: "visible",
    cover: "",
    createdAt: now,
    updatedAt: now,
  };
}

async function names(db: Parameters<typeof listCategories>[0], brandId: string) {
  return (await listCategories(db, brandId)).map((category) => category.name);
}
