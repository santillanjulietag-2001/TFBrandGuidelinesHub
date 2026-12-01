import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase, ensureAdmin, runMigrations, seedSampleBrand, utcDayOffset } from "@tfhub/db";
import { buildApp } from "./app.ts";
import { hashPassword } from "./auth/passwords.ts";
import { createFileStorage } from "./storage/create-file-storage.ts";

test("simplified links expire, keep their own assets, and remember who they are for", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-simplified-"));
  const databasePath = path.join(directory, "hub.sqlite");
  const migrations = path.resolve(import.meta.dirname, "../../../packages/db/migrations");
  runMigrations(databasePath, migrations);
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
    const guest = await app.inject({ method: "GET", url: "/api/admin/simplified-versions" });
    assert.equal(guest.statusCode, 401);

    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password: "sample-password" },
    });
    assert.equal(login.statusCode, 200);
    const setCookie = login.headers["set-cookie"];
    const session = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
    const admin = login.json() as { id: string; email: string; name: string };

    const created = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Shared mark", status: "published", includeInSimplified: true },
    });
    assert.equal(created.statusCode, 201);
    const assetId = created.json().id as string;
    const other = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Private mark", status: "published", includeInSimplified: false },
    });
    const otherId = other.json().id as string;

    const tooEarly = await app.inject({
      method: "POST",
      url: "/api/admin/simplified-versions",
      headers: { cookie: session },
      payload: { expiresOn: utcDayOffset(-2), recipients: [{ email: "not-an-email" }] },
    });
    assert.equal(tooEarly.statusCode, 400);

    const badEmail = await app.inject({
      method: "POST",
      url: "/api/admin/simplified-versions",
      headers: { cookie: session },
      payload: { expiresOn: utcDayOffset(10), recipients: [{ email: "not-an-email" }] },
    });
    assert.equal(badEmail.statusCode, 400);

    const published = await app.inject({
      method: "POST",
      url: "/api/admin/simplified-versions",
      headers: { cookie: session },
      payload: {
        expiresOn: utcDayOffset(10),
        recipients: [
          { userId: admin.id, email: "other@example.com" },
          { email: "admin@example.com" },
          { email: "Guest@Client.com" },
        ],
      },
    });
    assert.equal(published.statusCode, 201);
    const version = published.json() as {
      id: string;
      token: string;
      name: string;
      active: boolean;
      assetIds: string[];
      recipients: { userId: string | null; email: string; name: string }[];
    };
    assert.equal(version.active, true);
    assert.deepEqual(version.assetIds, [assetId]);
    assert.equal(version.recipients.length, 2);
    assert.equal(version.recipients.find((recipient) => recipient.email === admin.email)?.userId, admin.id);
    assert.equal(version.recipients.find((recipient) => recipient.email === admin.email)?.name, admin.name);
    assert.equal(version.recipients.find((recipient) => recipient.email === "guest@client.com")?.userId, null);

    const second = await app.inject({
      method: "POST",
      url: "/api/admin/simplified-versions",
      headers: { cookie: session },
      payload: { name: "Client review", expiresOn: utcDayOffset(3) },
    });
    assert.equal(second.statusCode, 201);
    assert.equal(second.json().name, "Client review");

    const listed = await app.inject({
      method: "GET",
      url: "/api/admin/simplified-versions",
      headers: { cookie: session },
    });
    assert.equal(listed.statusCode, 200);
    assert.equal(listed.json().versions.length, 2);
    assert.equal(listed.json().versions.every((item: { active: boolean }) => item.active), true);

    const blank = await app.inject({
      method: "POST",
      url: "/api/admin/simplified-versions",
      headers: { cookie: session },
      payload: { name: "From scratch", expiresOn: utcDayOffset(4), assetIds: [] },
    });
    assert.equal(blank.statusCode, 201);
    assert.equal(blank.json().name, "From scratch");
    assert.deepEqual(blank.json().assetIds, []);
    const filled = await app.inject({
      method: "PATCH",
      url: "/api/admin/simplified-versions/" + blank.json().id,
      headers: { cookie: session },
      payload: { assetIds: [assetId] },
    });
    assert.deepEqual(filled.json().assetIds, [assetId]);
    const emptied = await app.inject({
      method: "PATCH",
      url: "/api/admin/simplified-versions/" + blank.json().id,
      headers: { cookie: session },
      payload: { assetIds: [] },
    });
    assert.deepEqual(emptied.json().assetIds, []);

    const opened = await app.inject({ method: "GET", url: "/api/share/" + version.token });
    assert.equal(opened.statusCode, 200);
    assert.equal(opened.json().share.expiresOn, utcDayOffset(10));
    assert.match(opened.json().share.name, /^Simplified/);
    const sharedIds = (opened.json().assets as { id: string }[]).map((asset) => asset.id);
    assert.equal(sharedIds.includes(assetId), true);
    assert.equal(sharedIds.includes(otherId), false);

    await app.inject({
      method: "PATCH",
      url: "/api/admin/assets/" + assetId + "/simplified",
      headers: { cookie: session },
      payload: { includeInSimplified: false },
    });
    const stillShared = await app.inject({ method: "GET", url: "/api/share/" + version.token });
    assert.equal((stillShared.json().assets as { id: string }[]).some((asset) => asset.id === assetId), true);

    const legacy = await app.inject({
      method: "POST",
      url: "/api/admin/simplified-share",
      headers: { cookie: session },
    });
    const legacyOpened = await app.inject({ method: "GET", url: "/api/share/" + legacy.json().token });
    assert.equal(legacyOpened.statusCode, 200);
    assert.equal(legacyOpened.json().share.name, "Simplified");
    assert.equal(legacyOpened.json().share.expiresOn, "");
    assert.equal((legacyOpened.json().assets as { id: string }[]).some((asset) => asset.id === assetId), false);

    const told = await app.inject({
      method: "PATCH",
      url: "/api/admin/simplified-versions/" + version.id,
      headers: { cookie: session },
      payload: {
        recipients: [
          { email: "guest@client.com" },
          { email: "new@client.com" },
          { userId: admin.id },
        ],
      },
    });
    assert.equal(told.statusCode, 200);
    assert.equal(told.json().mail, undefined);
    const updated = told.json() as { recipients: { email: string }[] };
    assert.equal(updated.recipients.some((recipient) => recipient.email === "new@client.com"), true);

    const disposable = await app.inject({
      method: "POST",
      url: "/api/admin/simplified-versions",
      headers: { cookie: session },
      payload: { name: "Temporary", expiresOn: utcDayOffset(4), assetIds: [] },
    });
    assert.equal(disposable.statusCode, 201);
    const removed = await app.inject({
      method: "DELETE",
      url: "/api/admin/simplified-versions/" + disposable.json().id,
      headers: { cookie: session },
    });
    assert.equal(removed.statusCode, 204);
    const disposableGone = await app.inject({ method: "GET", url: "/api/share/" + disposable.json().token });
    assert.equal(disposableGone.statusCode, 404);

    const expired = await app.inject({
      method: "PATCH",
      url: "/api/admin/simplified-versions/" + version.id,
      headers: { cookie: session },
      payload: { expiresOn: utcDayOffset(-2), assetIds: [otherId] },
    });
    assert.equal(expired.statusCode, 200);
    assert.equal(expired.json().active, false);
    assert.deepEqual(expired.json().assetIds, [otherId]);
    const closed = await app.inject({ method: "GET", url: "/api/share/" + version.token });
    assert.equal(closed.statusCode, 410);
    const missing = await app.inject({ method: "GET", url: "/api/share/" + version.token });
    assert.equal(missing.statusCode, 404);
    const afterExpiry = await app.inject({
      method: "GET",
      url: "/api/admin/simplified-versions",
      headers: { cookie: session },
    });
    assert.equal((afterExpiry.json().versions as { id: string }[]).some((item) => item.id === version.id), false);
  } finally {
    await app.close();
    sqlite.close();
  }
});
