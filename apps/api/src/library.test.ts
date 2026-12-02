import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase, ensureAdmin, runMigrations, seedSampleBrand } from "@tfhub/db";
import { buildApp } from "./app.ts";
import { hashPassword } from "./auth/passwords.ts";
import { createFileStorage } from "./storage/create-file-storage.ts";

test("the public library shows published files and hides drafts", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-library-"));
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
    const openWithoutSession = await app.inject({ method: "GET", url: "/api/library" });
    assert.equal(openWithoutSession.statusCode, 200);

    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password: "sample-password" },
    });
    const setCookie = login.headers["set-cookie"];
    const session = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";

    const open = await app.inject({ method: "GET", url: "/api/library", headers: { cookie: session } });
    assert.equal(open.statusCode, 200);
    const before = open.json() as { categories: { name: string }[]; assets: { name: string }[] };
    assert.equal(before.assets.some((asset) => asset.name === "Public mark"), false);

    const categories = await app.inject({
      method: "GET",
      url: "/api/admin/categories",
      headers: { cookie: session },
    });
    const logos = (categories.json() as { id: string; name: string }[]).find((category) => category.name === "Logos");
    assert.ok(logos);

    const hidden = await app.inject({
      method: "POST",
      url: "/api/admin/categories",
      headers: { cookie: session },
      payload: { name: "Hidden shelf", visibility: "hidden" },
    });
    assert.equal(hidden.statusCode, 200);

    const published = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Public mark", status: "published", categoryId: logos.id, featured: true },
    });
    assert.equal(published.statusCode, 201);
    const publishedId = published.json().id as string;
    const upload = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + publishedId + "/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"mark.txt\"\r\nContent-Type: text/plain\r\n\r\nhello-public\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(upload.statusCode, 200);

    const draft = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Secret draft", status: "draft", categoryId: logos.id },
    });
    const draftId = draft.json().id as string;
    await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + draftId + "/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"secret.txt\"\r\nContent-Type: text/plain\r\n\r\nsecret\r\n--tfhub--\r\n",
      ),
    });

    const concealed = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Hidden mark", status: "published", categoryId: hidden.json().id },
    });

    const library = await app.inject({ method: "GET", url: "/api/library", headers: { cookie: session } });
    const body = library.json() as {
      categories: { name: string }[];
      assets: { id: string; name: string; featured: boolean }[];
    };
    assert.equal(body.categories.some((category) => category.name === "Logos"), true);
    assert.equal(body.categories.some((category) => category.name === "Hidden shelf"), false);
    assert.equal(body.assets.some((asset) => asset.name === "Public mark" && asset.featured), true);
    assert.equal(body.assets.some((asset) => asset.name === "Secret draft"), false);
    assert.equal(body.assets.some((asset) => asset.name === "Hidden mark"), false);

    const file = await app.inject({ method: "GET", url: "/api/library/assets/" + publishedId + "/file", headers: { cookie: session } });
    assert.equal(file.statusCode, 200);
    assert.equal(file.body, "hello-public");
    assert.equal(file.headers["cache-control"], "no-store");

    const blocked = await app.inject({ method: "GET", url: "/api/library/assets/" + draftId + "/file", headers: { cookie: session } });
    assert.equal(blocked.statusCode, 404);
    const hiddenFile = await app.inject({ method: "GET", url: "/api/library/assets/" + concealed.json().id + "/file", headers: { cookie: session } });
    assert.equal(hiddenFile.statusCode, 404);

    const page = await app.inject({ method: "GET", url: "/api/library/categories/" + logos.id + "/page", headers: { cookie: session } });
    assert.equal(page.statusCode, 200);
    const missing = await app.inject({ method: "GET", url: "/api/library/categories/" + hidden.json().id + "/page", headers: { cookie: session } });
    assert.equal(missing.statusCode, 404);

    const pageBody = {
      intro: "A public note.",
      sections: [{ id: "concept", title: "Concept", kind: "text", body: "A short note." }],
    };
    assert.equal((await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + logos.id + "/page",
      headers: { cookie: session },
      payload: pageBody,
    })).statusCode, 200);
    assert.equal((await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + hidden.json().id + "/page",
      headers: { cookie: session },
      payload: {
        intro: "",
        sections: [{ id: "secret", title: "Secret section", kind: "text", body: "Stay hidden." }],
      },
    })).statusCode, 200);

    const outlined = await app.inject({ method: "GET", url: "/api/library", headers: { cookie: session } });
    const outlines = outlined.json() as {
      outlines: { categoryId: string; sections: { id: string; title: string }[] }[];
    };
    assert.deepEqual(
      outlines.outlines.find((outline) => outline.categoryId === logos.id)?.sections,
      [{ id: "concept", title: "Concept", assetIds: [] }],
    );
    assert.equal(outlines.outlines.some((outline) => outline.categoryId === hidden.json().id), false);

    const locked = await app.inject({ method: "GET", url: "/api/admin/search" });
    assert.equal(locked.statusCode, 401);

    const publicSearch = await app.inject({ method: "GET", url: "/api/library/search", headers: { cookie: session } });
    assert.equal(publicSearch.statusCode, 200);
    const publicRecords = publicSearch.json() as { records: { kind: string; title: string; text: string }[] };
    assert.equal(publicRecords.records.some((record) => record.kind === "asset" && record.title === "Public mark"), true);
    assert.equal(publicRecords.records.some((record) => record.kind === "guide" && record.text.includes("short note")), true);
    assert.equal(publicRecords.records.some((record) => record.title === "Secret draft" || record.text.includes("Stay hidden")), false);

    const adminSearch = await app.inject({
      method: "GET",
      url: "/api/admin/search",
      headers: { cookie: session },
    });
    assert.equal(adminSearch.statusCode, 200);
    const adminRecords = adminSearch.json() as { records: { title: string; text: string }[] };
    assert.equal(adminRecords.records.some((record) => record.title === "Secret draft"), true);
    assert.equal(adminRecords.records.some((record) => record.text.includes("Stay hidden")), true);
  } finally {
    await app.close();
    sqlite.close();
  }
});
