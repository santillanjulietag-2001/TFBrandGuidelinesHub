import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase, runMigrations } from "@tfhub/db";
import { buildApp } from "./app.ts";
import { createFileStorage } from "./storage/create-file-storage.ts";

test("health reports sqlite and local storage, and hides stored files", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-api-"));
  const databasePath = path.join(directory, "hub.sqlite");
  const storagePath = path.join(directory, "storage");
  const migrations = path.resolve(import.meta.dirname, "../../../packages/db/migrations");

  runMigrations(databasePath, migrations);
  const { db, sqlite } = createSqliteDatabase(databasePath);
  const storage = createFileStorage("local", storagePath);
  const marker = "sample-file-contents-not-for-http";
  await storage.put({
    key: "objects/hidden-sample",
    body: Buffer.from(marker),
    contentType: "text/plain",
  });

  const app = buildApp({
    sqlite,
    db,
    storage,
    webOrigin: "http://127.0.0.1:5173",
    cookieSecure: false,
  });

  try {
    const health = await app.inject({ method: "GET", url: "/api/health" });
    assert.equal(health.statusCode, 200);
    assert.equal(health.json().drivers.database, "sqlite");
    assert.equal(health.json().drivers.storage, "local");

    const leaked = await app.inject({ method: "GET", url: "/data/storage/objects/hidden-sample" });
    assert.equal(leaked.statusCode, 404);
    assert.equal(leaked.body.includes(marker), false);

    const byKey = await app.inject({ method: "GET", url: "/objects/hidden-sample" });
    assert.equal(byKey.statusCode, 404);
    assert.equal(byKey.body.includes(marker), false);
  } finally {
    await app.close();
    sqlite.close();
  }
});
