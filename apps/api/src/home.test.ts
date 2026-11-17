import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase, ensureAdmin, runMigrations, seedSampleBrand } from "@tfhub/db";
import { defaultHomeScreen } from "@tfhub/shared";
import { buildApp } from "./app.ts";
import { hashPassword } from "./auth/passwords.ts";
import { createFileStorage } from "./storage/create-file-storage.ts";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("the home screen can be edited and shown to visitors", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-home-"));
  const databasePath = path.join(directory, "hub.sqlite");
  runMigrations(databasePath, path.resolve(import.meta.dirname, "../../../packages/db/migrations"));
  const { db, sqlite } = createSqliteDatabase(databasePath);
  await seedSampleBrand(db);
  await ensureAdmin(db, {
    email: "admin@example.com",
    name: "Admin",
    passwordHash: await hashPassword("sample-password"),
  });
  const app = buildApp({
    sqlite,
    db,
    storage: createFileStorage("local", path.join(directory, "storage")),
    webOrigin: "http://127.0.0.1:5173",
    cookieSecure: false,
  });

  try {
    const initial = await app.inject({ method: "GET", url: "/api/home" });
    assert.equal(initial.statusCode, 200);
    assert.equal(initial.json().title, "TheFork Brand Guidelines Hub");
    assert.equal(initial.json().background, "color");
    assert.equal(initial.json().mediaUrl, null);
    assert.equal(initial.json().eyebrowUrl, null);
    assert.equal(JSON.stringify(initial.json()).includes("storageKey"), false);

    const locked = await app.inject({ method: "PUT", url: "/api/admin/home", payload: { title: "Nope" } });
    assert.equal(locked.statusCode, 401);

    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password: "sample-password" },
    });
    const setCookie = login.headers["set-cookie"];
    const session = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";

    const current = await app.inject({ method: "GET", url: "/api/admin/home", headers: { cookie: session } });
    assert.equal(current.statusCode, 200);
    const body = current.json();
    body.eyebrowColor = "#FF6ECC";
    body.cards[0].titleColor = "#00665A";
    body.title = "Welcome in";
    body.color = "#020F19";
    body.background = "image";
    const saved = await app.inject({
      method: "PUT",
      url: "/api/admin/home",
      headers: { cookie: session },
      payload: body,
    });
    assert.equal(saved.statusCode, 200, saved.body);
    const beforeFile = await app.inject({ method: "GET", url: "/api/home" });
    assert.equal(beforeFile.json().title, "Welcome in");
    assert.equal(beforeFile.json().eyebrowColor.toLowerCase(), "#ff6ecc");
    assert.equal(beforeFile.json().cards[0].titleColor.toLowerCase(), "#00665a");
    assert.equal(beforeFile.json().background, "color");

    const upload = await app.inject({
      method: "POST",
      url: "/api/admin/home/media",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.concat([
        Buffer.from("--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"welcome.png\"\r\nContent-Type: image/png\r\n\r\n"),
        png,
        Buffer.from("\r\n--tfhub--\r\n"),
      ]),
    });
    assert.equal(upload.statusCode, 200, upload.body);
    assert.equal(upload.json().media.kind, "image");

    const shown = await app.inject({ method: "GET", url: "/api/home" });
    assert.equal(shown.json().background, "image");
    assert.equal(shown.json().mediaUrl, "/api/home/media");
    const media = await app.inject({ method: "GET", url: "/api/home/media" });
    assert.equal(media.statusCode, 200);
    assert.equal(media.headers["content-type"], "image/png");
    assert.equal(media.rawPayload.length, png.length);

    const removed = await app.inject({
      method: "DELETE",
      url: "/api/admin/home/media",
      headers: { cookie: session },
    });
    assert.equal(removed.statusCode, 200);
    const after = await app.inject({ method: "GET", url: "/api/home" });
    assert.equal(after.json().background, "color");
    assert.equal(after.json().color, "#020F19");
    assert.equal(after.json().mediaUrl, null);

    const eyebrow = await app.inject({
      method: "POST",
      url: "/api/admin/home/eyebrow",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=home" },
      payload: Buffer.concat([
        Buffer.from("--home\r\nContent-Disposition: form-data; name=\"file\"; filename=\"mark.png\"\r\nContent-Type: image/png\r\n\r\n"),
        png,
        Buffer.from("\r\n--home--\r\n"),
      ]),
    });
    assert.equal(eyebrow.statusCode, 200);
    const withMark = await app.inject({ method: "GET", url: "/api/home" });
    assert.equal(withMark.json().eyebrowUrl, "/api/home/eyebrow");
    const mark = await app.inject({ method: "GET", url: "/api/home/eyebrow" });
    assert.equal(mark.headers["content-type"], "image/png");
    assert.equal(mark.rawPayload.length, png.length);

    const missingAsset = await app.inject({
      method: "PUT",
      url: "/api/admin/home",
      headers: { cookie: session, "content-type": "application/json" },
      payload: { ...defaultHomeScreen, eyebrowKind: "asset", eyebrowAssetId: "missing-asset" },
    });
    assert.equal(missingAsset.statusCode, 200);
    const fallback = await app.inject({ method: "GET", url: "/api/home" });
    assert.equal(fallback.json().eyebrowUrl, null);
  } finally {
    await app.close();
    sqlite.close();
  }
});
