import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createAsset, createCategory, createSqliteDatabase, ensureAdmin, getAsset, getSampleBrand, listCategories, runMigrations, saveGuidelinePage, seedSampleBrand } from "@tfhub/db";
import { buildApp } from "../app.ts";
import { hashPassword } from "../auth/passwords.ts";
import { createFileStorage } from "../storage/create-file-storage.ts";
import { readPage } from "../routes/filler.ts";

test("the filler adds a section to every guideline page", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-filler-"));
  const databasePath = path.join(directory, "hub.sqlite");
  const migrations = path.resolve(import.meta.dirname, "../../../../packages/db/migrations");
  runMigrations(databasePath, migrations);
  const { db, sqlite } = createSqliteDatabase(databasePath);
  await seedSampleBrand(db);
  await ensureAdmin(db, {
    email: "admin@example.com",
    name: "Admin",
    passwordHash: await hashPassword("sample-password"),
  });
  const brand = await getSampleBrand(db);
  const categories = brand ? await listCategories(db, brand.id) : [];
  const logos = categories.find((category) => category.name === "Logos");
  const color = categories.find((category) => category.name === "Color");
  assert.ok(logos && color);
  const document = {
    intro: "Guidance for this part of the brand.",
    sections: [{
      id: "usage",
      title: "Usage",
      kind: "text",
      body: "Use the supplied files.",
      images: [],
      files: [],
      combinations: [],
    }],
  };
  await saveGuidelinePage(db, logos.id, JSON.stringify(document));
  await saveGuidelinePage(db, color.id, JSON.stringify({
    ...document,
    sections: [...document.sections, {
      id: "dos-and-donts",
      title: "Do’s and don’ts",
      kind: "text",
      body: "Already here.",
      images: [],
      files: [],
      combinations: [],
    }],
  }));
  const app = buildApp({
    sqlite,
    db,
    storage: createFileStorage("local", path.join(directory, "storage")),
    webOrigin: "http://127.0.0.1:5173",
    cookieSecure: false,
  });

  try {
    const denied = await app.inject({ method: "POST", url: "/api/admin/filler", payload: { message: "add a section" } });
    assert.equal(denied.statusCode, 401);

    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password: "sample-password" },
    });
    const setCookie = login.headers["set-cookie"];
    const session = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
    const result = await app.inject({
      method: "POST",
      url: "/api/admin/filler",
      headers: { cookie: session },
      payload: { message: "quiero que me agregues una seccion de do´s and dont´s en todas las páginas" },
    });
    assert.equal(result.statusCode, 200);
    const body = result.json() as { reply: string; applied: { name: string }[] };
    assert.deepEqual(body.applied.map((item) => item.name), ["Logos"]);
    assert.match(body.reply, /Color/);

    const logosPage = await readPage(db, logos.id);
    const colorPage = await readPage(db, color.id);
    assert.equal(logosPage?.sections.at(-1)?.title, "Do’s and don’ts");
    assert.equal(logosPage?.sections[0]?.title, "Usage");
    assert.equal(colorPage?.sections.filter((section) => section.title === "Do’s and don’ts").length, 1);
  } finally {
    await app.close();
    sqlite.close();
  }
});

test("the filler stores a pasted image on the named section", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-filler-image-"));
  const databasePath = path.join(directory, "hub.sqlite");
  const migrations = path.resolve(import.meta.dirname, "../../../../packages/db/migrations");
  runMigrations(databasePath, migrations);
  const { db, sqlite } = createSqliteDatabase(databasePath);
  await seedSampleBrand(db);
  await ensureAdmin(db, {
    email: "admin@example.com",
    name: "Admin",
    passwordHash: await hashPassword("sample-password"),
  });
  const brand = await getSampleBrand(db);
  const categories = brand ? await listCategories(db, brand.id) : [];
  const logos = categories.find((category) => category.name === "Logos");
  assert.ok(logos);
  await saveGuidelinePage(db, logos.id, JSON.stringify({
    intro: "Guidance for this part of the brand.",
    sections: [{
      id: "usage",
      title: "Usage",
      kind: "text",
      body: "Use the supplied files.",
      images: [],
      files: [],
      combinations: [],
    }],
  }));
  const storage = createFileStorage("local", path.join(directory, "storage"));
  const app = buildApp({
    sqlite,
    db,
    storage,
    webOrigin: "http://127.0.0.1:5173",
    cookieSecure: false,
  });
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );

  try {
    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password: "sample-password" },
    });
    const setCookie = login.headers["set-cookie"];
    const session = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
    const rejected = fillerForm("add this image to the Usage section on Logos", {
      name: "notes.txt",
      type: "text/plain",
      body: Buffer.from("hello"),
    });
    const denied = await app.inject({
      method: "POST",
      url: "/api/admin/filler",
      headers: { cookie: session, "content-type": rejected.contentType },
      payload: rejected.payload,
    });
    assert.equal(denied.statusCode, 400);

    const form = fillerForm("add this image to the Usage section on Logos", {
      name: "mark.png",
      type: "image/png",
      body: png,
    });
    const result = await app.inject({
      method: "POST",
      url: "/api/admin/filler",
      headers: { cookie: session, "content-type": form.contentType },
      payload: form.payload,
    });
    assert.equal(result.statusCode, 200, result.body);
    const body = result.json() as { applied: { name: string; action: string }[] };
    assert.equal(body.applied.length, 1);
    assert.equal(body.applied[0]?.name, "Logos");
    assert.equal(body.applied[0]?.action, "update");
    const page = await readPage(db, logos.id);
    const usage = page?.sections.find((section) => section.title === "Usage");
    assert.equal(usage?.body, "Use the supplied files.");
    assert.equal(usage?.images.length, 1);
    assert.equal(usage?.images[0]?.originalName, "mark.png");
    assert.equal(usage?.images[0]?.contentType, "image/png");
    const stored = await storage.read(usage?.images[0]?.storageKey ?? "");
    assert.equal(Buffer.from(stored).equals(png), true);
  } finally {
    await app.close();
    sqlite.close();
  }
});

test("the filler deletes every asset on the named page and keeps the text", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-filler-assets-"));
  const databasePath = path.join(directory, "hub.sqlite");
  const migrations = path.resolve(import.meta.dirname, "../../../../packages/db/migrations");
  runMigrations(databasePath, migrations);
  const { db, sqlite } = createSqliteDatabase(databasePath);
  await seedSampleBrand(db);
  const admin = await ensureAdmin(db, {
    email: "admin@example.com",
    name: "Admin",
    passwordHash: await hashPassword("sample-password"),
  });
  const brand = await getSampleBrand(db);
  const categories = brand ? await listCategories(db, brand.id) : [];
  const logos = categories.find((category) => category.name === "Logos");
  assert.ok(brand && logos);
  const resources = await createCategory(db, {
    brandId: brand.id,
    parentId: null,
    name: "Templates & Other Graphic Resources",
    description: "",
    icon: "",
    visibility: "visible",
  });
  const keptFolder = await createCategory(db, {
    brandId: brand.id,
    parentId: null,
    name: "Templates",
    description: "",
    icon: "",
    visibility: "visible",
  });
  const assetInput = {
    brandId: brand.id,
    subBrandId: null,
    description: "",
    usageInstructions: "",
    status: "published",
    includeInSimplified: false,
    featured: false,
    createdBy: admin.id,
    tags: [],
    colors: [],
    fonts: [],
  };
  const first = await createAsset(db, { ...assetInput, categoryId: resources.id, name: "Menu template" });
  const second = await createAsset(db, { ...assetInput, categoryId: resources.id, name: "Poster template" });
  const kept = await createAsset(db, { ...assetInput, categoryId: keptFolder.id, name: "Short templates pack" });
  const logo = await createAsset(db, { ...assetInput, categoryId: logos.id, name: "Wordmark" });
  await saveGuidelinePage(db, resources.id, JSON.stringify({
    intro: "Templates stay described here.",
    sections: [{
      id: "downloads",
      title: "Downloads",
      kind: "text",
      body: "Keep this guidance.",
      images: [],
      files: [{
        id: "file-1",
        assetId: first.id,
        originalName: "menu.ai",
        contentType: "application/postscript",
        sizeBytes: 10,
        colors: [],
        styles: [],
      }],
      combinations: [],
      groups: [],
    }],
  }));
  const app = buildApp({
    sqlite,
    db,
    storage: createFileStorage("local", path.join(directory, "storage")),
    webOrigin: "http://127.0.0.1:5173",
    cookieSecure: false,
  });

  try {
    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password: "sample-password" },
    });
    const setCookie = login.headers["set-cookie"];
    const session = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
    const result = await app.inject({
      method: "POST",
      url: "/api/admin/filler",
      headers: { cookie: session },
      payload: { message: "delete every asset in page: Templates & Other Graphic Resources" },
    });
    assert.equal(result.statusCode, 200);
    const body = result.json() as { reply: string; applied: { name: string; title: string }[] };
    assert.match(body.reply, /Removed \d+ assets from Templates & Other Graphic Resources/);
    assert.match(body.reply, /Deleted assets/);
    assert.doesNotMatch(body.reply, /section be called/);
    assert.equal(body.applied.length, 1);
    assert.equal(body.applied[0]?.name, "Templates & Other Graphic Resources");
    assert.equal(await getAsset(db, first.id), null);
    assert.equal(await getAsset(db, second.id), null);
    assert.equal((await getAsset(db, kept.id))?.name, "Short templates pack");
    assert.equal((await getAsset(db, logo.id))?.name, "Wordmark");
    const page = await readPage(db, resources.id);
    assert.equal(page?.intro, "Templates stay described here.");
    assert.equal(page?.sections[0]?.title, "Downloads");
    assert.equal(page?.sections[0]?.body, "Keep this guidance.");
    assert.equal(page?.sections[0]?.files.length, 0);
  } finally {
    await app.close();
    sqlite.close();
  }
});

function fillerForm(message: string, file: { name: string; type: string; body: Buffer }): { payload: Buffer; contentType: string } {
  const boundary = "tfhub";
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="message"\r\n\r\n${message}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="images"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`),
    file.body,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { payload, contentType: "multipart/form-data; boundary=" + boundary };
}
