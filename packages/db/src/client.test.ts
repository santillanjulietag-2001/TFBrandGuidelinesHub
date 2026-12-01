import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";
import { createSqliteDatabase, pingDatabase } from "./client.ts";
import { runMigrations } from "./migrate.ts";
import { appMeta } from "./schema.ts";

function temporaryDirectory(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-db-"));
}

test("foreign keys are enforced on the sqlite connection", () => {
  const directory = temporaryDirectory();
  const { sqlite } = createSqliteDatabase(path.join(directory, "hub.sqlite"));

  try {
    pingDatabase(sqlite);
    sqlite.exec(`
      CREATE TABLE parent_row (id text PRIMARY KEY);
      CREATE TABLE child_row (
        id text PRIMARY KEY,
        parent_id text NOT NULL REFERENCES parent_row(id)
      );
    `);

    assert.throws(() => {
      sqlite.prepare("INSERT INTO child_row (id, parent_id) VALUES (?, ?)").run("child", "missing");
    });
  } finally {
    sqlite.close();
  }
});

test("migrations create app_meta and can run twice", () => {
  const directory = temporaryDirectory();
  const databasePath = path.join(directory, "hub.sqlite");
  const migrationsFolder = path.resolve(import.meta.dirname, "../migrations");

  const first = runMigrations(databasePath, migrationsFolder);
  const second = runMigrations(databasePath, migrationsFolder);

  assert.deepEqual(first, [
    "0001_app_meta.sql",
    "0002_admin_library.sql",
    "0003_asset_files.sql",
    "0004_guideline_pages.sql",
    "0005_asset_details.sql",
    "0006_assistant_sources.sql",
    "0007_asset_creator.sql",
    "0008_workspace_members.sql",
    "0009_creator_from_uploader.sql",
    "0010_asset_deleted_at.sql",
    "0011_category_cover.sql",
    "0012_simplified_versions.sql",
    "0013_assistant_questions.sql",
    "0014_access_requests.sql",
    "0015_access_passes.sql",
    "0016_access_request_batch.sql",
    "0017_access_request_decline_reason.sql",
  ]);
  assert.deepEqual(second, []);

  const { sqlite } = createSqliteDatabase(databasePath);
  try {
    const table = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'app_meta'")
      .get() as { name: string } | undefined;
    assert.equal(table?.name, "app_meta");
  } finally {
    sqlite.close();
  }
});

test("drizzle reads and writes rows through the sqlite adapter", async () => {
  const directory = temporaryDirectory();
  const databasePath = path.join(directory, "hub.sqlite");
  const migrationsFolder = path.resolve(import.meta.dirname, "../migrations");
  runMigrations(databasePath, migrationsFolder);

  const { db, sqlite } = createSqliteDatabase(databasePath);
  try {
    await db.insert(appMeta).values({ key: "database_driver", value: "sqlite" });
    const rows = await db.select().from(appMeta).where(eq(appMeta.key, "database_driver"));
    assert.deepEqual(rows, [{ key: "database_driver", value: "sqlite" }]);
  } finally {
    sqlite.close();
  }
});
