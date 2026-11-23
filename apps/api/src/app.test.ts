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

test("the built site is served beside the API", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-web-"));
  const databasePath = path.join(directory, "hub.sqlite");
  const storagePath = path.join(directory, "storage");
  const webRoot = path.join(directory, "web");
  fs.mkdirSync(path.join(webRoot, "assets"), { recursive: true });
  fs.writeFileSync(path.join(webRoot, "index.html"), "<!doctype html><title>Hub</title>");
  fs.writeFileSync(path.join(webRoot, "assets", "app.js"), "console.log('hub')");
  const migrations = path.resolve(import.meta.dirname, "../../../packages/db/migrations");

  runMigrations(databasePath, migrations);
  const { db, sqlite } = createSqliteDatabase(databasePath);
  const app = buildApp({
    sqlite,
    db,
    storage: createFileStorage("local", storagePath),
    webOrigin: "http://127.0.0.1:5173",
    cookieSecure: false,
    webRoot,
  });

  try {
    const home = await app.inject({ method: "GET", url: "/" });
    assert.equal(home.statusCode, 200);
    assert.equal(home.headers["content-type"], "text/html; charset=utf-8");
    assert.match(home.body, /Hub/);

    const script = await app.inject({ method: "GET", url: "/assets/app.js" });
    assert.equal(script.statusCode, 200);
    assert.match(script.body, /hub/);

    const route = await app.inject({ method: "GET", url: "/library/color" });
    assert.equal(route.statusCode, 200);
    assert.match(route.body, /Hub/);

    const escaped = await app.inject({ method: "GET", url: "/../package.json" });
    assert.equal(escaped.statusCode, 200);
    assert.match(escaped.body, /Hub/);

    const missingApi = await app.inject({ method: "GET", url: "/api/missing" });
    assert.equal(missingApi.statusCode, 404);
    assert.equal(missingApi.json().message, "Not found.");
  } finally {
    await app.close();
    sqlite.close();
  }
});
