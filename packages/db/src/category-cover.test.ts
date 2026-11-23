import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase } from "./client.ts";
import { categoryCoverKind, createCategory, getSampleBrand, parseCategoryCover, seedSampleBrand, writeCategoryCover } from "./index.ts";
import { runMigrations } from "./migrate.ts";

test("a folder cover is saved, replaced, and cleared", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-cover-"));
  const databasePath = path.join(directory, "hub.sqlite");
  runMigrations(databasePath, path.resolve(import.meta.dirname, "../migrations"));
  const { db, sqlite } = createSqliteDatabase(databasePath);
  try {
    await seedSampleBrand(db);
    const brand = await getSampleBrand(db);
    if (!brand) {
      throw new Error("missing brand");
    }
    const folder = await createCategory(db, {
      brandId: brand.id,
      parentId: null,
      name: "Logos",
      description: "",
      icon: "",
      visibility: "visible",
    });
    assert.equal(parseCategoryCover(folder.cover), null);

    const saved = await writeCategoryCover(db, folder.id, {
      storageKey: "pages/cover-photo",
      contentType: "image/png",
    });
    assert.equal(saved?.previous, null);
    const row = sqlite.prepare("SELECT cover FROM categories WHERE id = ?").get(folder.id) as { cover: string };
    assert.equal(parseCategoryCover(row.cover)?.storageKey, "pages/cover-photo");

    const replaced = await writeCategoryCover(db, folder.id, {
      assetId: "asset-1",
      contentType: "image/jpeg",
    });
    assert.equal(replaced?.previous?.storageKey, "pages/cover-photo");

    const palette = await writeCategoryCover(db, folder.id, {
      assetId: "palette-1",
      contentType: "palette",
    });
    assert.equal(palette?.previous?.assetId, "asset-1");
    const paletteRow = sqlite.prepare("SELECT cover FROM categories WHERE id = ?").get(folder.id) as { cover: string };
    assert.equal(parseCategoryCover(paletteRow.cover)?.assetId, "palette-1");
    assert.equal(categoryCoverKind(paletteRow.cover), "palette");

    await writeCategoryCover(db, folder.id, null);
    const cleared = sqlite.prepare("SELECT cover FROM categories WHERE id = ?").get(folder.id) as { cover: string };
    assert.equal(cleared.cover, "");
  } finally {
    sqlite.close();
  }
});
