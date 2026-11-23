import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase } from "./client.ts";
import { createAsset, ensureAdmin, getAsset, getSampleBrand, seedSampleBrand, syncPageAssetFilters, updateAsset } from "./index.ts";
import { runMigrations } from "./migrate.ts";

test("a page tab is stored on the asset and kept when the asset is edited", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-filter-"));
  const databasePath = path.join(directory, "hub.sqlite");
  runMigrations(databasePath, path.resolve(import.meta.dirname, "../migrations"));
  const { db, sqlite } = createSqliteDatabase(databasePath);
  try {
    await seedSampleBrand(db);
    const brand = await getSampleBrand(db);
    const admin = await ensureAdmin(db, { email: "admin@example.com", name: "Admin", passwordHash: "hash" });
    if (!brand) {
      throw new Error("missing brand");
    }
    const asset = await createAsset(db, {
      brandId: brand.id,
      subBrandId: null,
      categoryId: null,
      name: "Vertical logo",
      description: "",
      usageInstructions: "",
      status: "published",
      includeInSimplified: false,
      featured: false,
      createdBy: admin.id,
      tags: [],
      colors: [],
      fonts: [],
    });
    await syncPageAssetFilters(db, {
      sections: [{
        groups: [{ id: "print", name: "CMYK" }],
        files: [{ assetId: asset.id, groupId: "print" }],
      }],
    });
    assert.equal((await getAsset(db, asset.id))?.filter, "CMYK");

    const edited = await updateAsset(db, asset.id, {
      subBrandId: null,
      categoryId: null,
      name: "Vertical logo",
      description: "Kept",
      usageInstructions: "",
      status: "published",
      includeInSimplified: false,
      featured: false,
      tags: [],
      colors: [],
      fonts: [],
    });
    assert.equal(edited?.asset.filter, "CMYK");

    await syncPageAssetFilters(db, {
      sections: [{
        groups: [{ id: "print", name: "CMYK" }, { id: "screen", name: "RGB" }],
        files: [{ assetId: asset.id, groupId: "screen" }],
      }],
    });
    assert.equal((await getAsset(db, asset.id))?.filter, "RGB");

    await syncPageAssetFilters(db, {
      sections: [{ groups: [], files: [{ assetId: asset.id }] }],
    });
    assert.equal((await getAsset(db, asset.id))?.filter, "");
  } finally {
    sqlite.close();
  }
});
