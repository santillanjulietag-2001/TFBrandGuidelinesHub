import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase, ensureAdmin, ensureBrandTeam, runMigrations, seedSampleBrand } from "@tfhub/db";
import { buildApp } from "./app.ts";
import { hashPassword } from "./auth/passwords.ts";
import { createFileStorage } from "./storage/create-file-storage.ts";

test("an admin can sign in, reorder categories, and create an asset", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-admin-"));
  const databasePath = path.join(directory, "hub.sqlite");
  const migrations = path.resolve(import.meta.dirname, "../../../packages/db/migrations");
  runMigrations(databasePath, migrations);

  const { db, sqlite } = createSqliteDatabase(databasePath);
  const password = "sample-password";
  await seedSampleBrand(db);
  await ensureAdmin(db, {
    email: "admin@example.com",
    name: "Admin",
    passwordHash: await hashPassword(password),
  });

  const app = buildApp({
    sqlite,
    db,
    storage: createFileStorage("local", path.join(directory, "storage")),
    webOrigin: "http://127.0.0.1:5173",
    cookieSecure: false,
  });

  try {
    const denied = await app.inject({ method: "GET", url: "/api/admin/summary" });
    assert.equal(denied.statusCode, 401);

    const wrong = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password: "nope" },
    });
    assert.equal(wrong.statusCode, 401);

    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password },
    });
    assert.equal(login.statusCode, 200);
    const setCookie = login.headers["set-cookie"];
    const cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "";
    assert.equal(cookie.includes("Secure"), false);
    const session = cookie.split(";")[0] ?? "";

    const categories = await app.inject({
      method: "GET",
      url: "/api/admin/categories",
      headers: { cookie: session },
    });
    const tree = categories.json() as { id: string; parentId: string | null; sortOrder: number; name: string }[];
    const roots = tree.filter((category) => category.parentId === null).sort((a, b) => a.sortOrder - b.sortOrder);
    const reordered = [roots[1]?.id, roots[0]?.id, ...roots.slice(2).map((category) => category.id)].filter(Boolean);
    const reorder = await app.inject({
      method: "POST",
      url: "/api/admin/categories/reorder",
      headers: { cookie: session },
      payload: { parentId: null, orderedIds: reordered },
    });
    assert.equal(reorder.statusCode, 200);

    const logos = roots.find((category) => category.name === "Logos");
    const color = roots.find((category) => category.name === "Color");
    if (!logos || !color) {
      throw new Error("Expected the Logos and Color folders");
    }
    const renamed = await app.inject({
      method: "PATCH",
      url: "/api/admin/categories/" + logos.id,
      headers: { cookie: session },
      payload: { name: "Logo system", description: "", icon: "", visibility: "visible" },
    });
    assert.equal(renamed.statusCode, 200);
    assert.equal(renamed.json().name, "Logo system");

    const nested = await app.inject({
      method: "POST",
      url: "/api/admin/categories/" + color.id + "/move",
      headers: { cookie: session },
      payload: { parentId: logos.id, index: 0 },
    });
    assert.equal(nested.statusCode, 200);
    const afterMove = await app.inject({
      method: "GET",
      url: "/api/admin/categories",
      headers: { cookie: session },
    });
    const movedColor = (afterMove.json() as { id: string; parentId: string | null; sortOrder: number }[]).find(
      (category) => category.id === color.id,
    );
    assert.equal(movedColor?.parentId, logos.id);
    assert.equal(movedColor?.sortOrder, 0);

    const blocked = await app.inject({
      method: "POST",
      url: "/api/admin/categories/" + logos.id + "/move",
      headers: { cookie: session },
      payload: { parentId: color.id, index: 0 },
    });
    assert.equal(blocked.statusCode, 400);

    const created = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: {
        name: "Sample primary mark",
        creator: "Studio North",
        description: "Fictional sample asset.",
        status: "published",
        includeInSimplified: true,
        tags: ["Sample"],
      },
    });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().name, "Sample primary mark");
    assert.equal(created.json().creator, "Studio North");
    assert.equal(Number.isNaN(Date.parse(created.json().createdAt)), false);
    assert.equal(created.json().link, null);

    const summary = await app.inject({
      method: "GET",
      url: "/api/admin/summary",
      headers: { cookie: session },
    });
    assert.equal(summary.json().brand.name, "TheFork");
    assert.equal(summary.json().brand.slug, "thefork");

    const assetId = created.json().id as string;
    const upload = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + assetId + "/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"mark.txt\"\r\nContent-Type: text/plain\r\n\r\nhello-file\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(upload.statusCode, 200);
    assert.equal(upload.json().file.originalName, "mark.txt");

    const download = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + assetId + "/file",
      headers: { cookie: session },
    });
    assert.equal(download.statusCode, 200);
    assert.equal(download.body, "hello-file");
    assert.equal(download.headers["content-disposition"], "attachment; filename=\"mark.txt\"");

    const preview = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + assetId + "/file?inline=1",
      headers: { cookie: session },
    });
    assert.equal(preview.statusCode, 200);
    assert.equal(preview.headers["content-disposition"], "attachment; filename=\"mark.txt\"");

    const renamedAsset = await app.inject({
      method: "PATCH",
      url: "/api/admin/assets/" + assetId + "/name",
      headers: { cookie: session },
      payload: { name: "Primary mark.txt" },
    });
    assert.equal(renamedAsset.statusCode, 200);
    assert.equal(renamedAsset.json().name, "Primary mark.txt");
    assert.equal(renamedAsset.json().file.originalName, "Primary mark.txt");
    assert.equal(renamedAsset.json().featured, false);

    const favorite = await app.inject({
      method: "PATCH",
      url: "/api/admin/assets/" + assetId + "/featured",
      headers: { cookie: session },
      payload: { featured: true },
    });
    assert.equal(favorite.statusCode, 200);
    assert.equal(favorite.json().featured, true);

    const simplified = await app.inject({
      method: "PATCH",
      url: "/api/admin/assets/" + assetId + "/simplified",
      headers: { cookie: session },
      payload: { includeInSimplified: true },
    });
    assert.equal(simplified.statusCode, 200);
    assert.equal(simplified.json().includeInSimplified, true);

    const cleared = await app.inject({
      method: "PATCH",
      url: "/api/admin/simplified",
      headers: { cookie: session },
      payload: { includeInSimplified: false },
    });
    assert.equal(cleared.statusCode, 200);
    assert.deepEqual(cleared.json().ids, []);
    const afterClear = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + assetId,
      headers: { cookie: session },
    });
    assert.equal(afterClear.json().includeInSimplified, false);

    const selected = await app.inject({
      method: "PATCH",
      url: "/api/admin/simplified",
      headers: { cookie: session },
      payload: { includeInSimplified: true },
    });
    assert.equal(selected.statusCode, 200);
    assert.equal((selected.json().ids as string[]).includes(assetId), true);
    const afterSelect = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + assetId,
      headers: { cookie: session },
    });
    assert.equal(afterSelect.json().includeInSimplified, true);

    const guestSimplified = await app.inject({
      method: "PATCH",
      url: "/api/admin/simplified",
      payload: { includeInSimplified: false },
    });
    assert.equal(guestSimplified.statusCode, 401);

    const credited = await app.inject({
      method: "PATCH",
      url: "/api/admin/assets/" + assetId + "/creator",
      headers: { cookie: session },
      payload: { creator: "Studio East" },
    });
    assert.equal(credited.statusCode, 200);
    assert.equal(credited.json().creator, "Studio East");

    const renamedDownload = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + assetId + "/file",
      headers: { cookie: session },
    });
    assert.equal(renamedDownload.headers["content-disposition"], "attachment; filename=\"Primary mark.txt\"");

    const typed = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: {
        name: "Sample sans",
        colors: [
          { label: "HEX", value: "#00665E" },
          { label: "RGB", value: "0, 102, 94" },
          { label: "CMYK", value: "100, 0, 50, 40" },
        ],
        fonts: [
          { id: "regular-1", style: "Regular" },
          { id: "bold-1", style: "Bold" },
        ],
      },
    });
    assert.equal(typed.statusCode, 201);
    assert.equal(typed.json().colors[0].value, "#00665E");
    assert.equal(typed.json().fonts[1].style, "Bold");
    assert.equal(typed.json().fonts[0].file, null);
    assert.equal(typed.json().details, undefined);

    const fontFile = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + typed.json().id + "/fonts/regular-1/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"SampleSans-Regular.ttf\"\r\nContent-Type: font/ttf\r\n\r\nttf-bytes\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(fontFile.statusCode, 200);
    assert.equal(fontFile.json().fonts[0].file.originalName, "SampleSans-Regular.ttf");
    assert.equal(fontFile.json().fonts[0].storageKey, undefined);

    const fontDownload = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + typed.json().id + "/fonts/regular-1/file",
      headers: { cookie: session },
    });
    assert.equal(fontDownload.statusCode, 200);
    assert.equal(fontDownload.body, "ttf-bytes");
    assert.equal(fontDownload.headers["content-disposition"], "attachment; filename=\"SampleSans-Regular.ttf\"");

    const notTtf = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + typed.json().id + "/fonts/bold-1/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"SampleSans-Bold.woff\"\r\nContent-Type: font/woff\r\n\r\nwoff-bytes\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(notTtf.statusCode, 400);

    const removedFont = await app.inject({
      method: "DELETE",
      url: "/api/admin/assets/" + typed.json().id,
      headers: { cookie: session },
    });
    assert.equal(removedFont.statusCode, 204);

    const removed = await app.inject({
      method: "DELETE",
      url: "/api/admin/assets/" + assetId,
      headers: { cookie: session },
    });
    assert.equal(removed.statusCode, 204);
    const missing = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + assetId,
      headers: { cookie: session },
    });
    assert.equal(missing.statusCode, 404);

    const hidden = await app.inject({ method: "GET", url: "/api/admin/assets/" + assetId + "/file" });
    assert.equal(hidden.statusCode, 401);
    assert.equal(summary.json().counts.assets, 1);
    assert.equal(summary.json().counts.published, 1);
    assert.equal(summary.json().counts.simplified, 1);
    assert.equal(summary.json().counts.pendingClassification, 1);

    const linked = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: {
        name: "Figma library",
        status: "published",
        link: "https://www.figma.com/file/brand",
      },
    });
    assert.equal(linked.statusCode, 201);
    assert.equal(linked.json().link, "https://www.figma.com/file/brand");
    assert.equal(linked.json().file, null);

    const rejectedLink = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Bad link", link: "javascript:alert(1)" },
    });
    assert.equal(rejectedLink.statusCode, 400);

    const catalog = await app.inject({ method: "GET", url: "/api/library" });
    const publishedLink = catalog.json().assets.find((item: { id: string }) => item.id === linked.json().id);
    assert.equal(publishedLink.link, "https://www.figma.com/file/brand");
  } finally {
    await app.close();
    sqlite.close();
  }
});

test("a palette file splits into one asset per color and stays one group", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-palette-"));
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
    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password: "sample-password" },
    });
    const setCookie = login.headers["set-cookie"];
    const session = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
    const categories = await app.inject({ method: "GET", url: "/api/admin/categories", headers: { cookie: session } });
    const color = (categories.json() as { id: string; name: string }[]).find((category) => category.name === "Color");
    if (!color) {
      throw new Error("Expected the Color folder");
    }

    const single = await app.inject({
      method: "POST",
      url: "/api/admin/palettes?categoryId=" + color.id,
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: paletteBody("one.gpl", "GIMP Palette\nName: One\n0 102 94 Pea\n"),
    });
    assert.equal(single.statusCode, 400);

    const uploaded = await app.inject({
      method: "POST",
      url: "/api/admin/palettes?categoryId=" + color.id,
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: paletteBody("harbor.gpl", "GIMP Palette\nName: Harbor\n0 102 94 Pea\n255 90 31 Coral\n"),
    });
    assert.equal(uploaded.statusCode, 201);
    const body = uploaded.json() as {
      palette: { id: string; name: string; file: { originalName: string }; palette: { role: string; memberIds: string[] } };
      colors: { id: string; name: string; palette: { role: string; groupId: string }; colors: { label: string; value: string }[] }[];
    };
    assert.equal(body.palette.name, "Harbor");
    assert.equal(body.palette.file.originalName, "harbor.gpl");
    assert.equal(body.palette.palette.role, "group");
    assert.equal(body.colors.length, 2);
    assert.equal(body.colors[0]?.colors.find((color) => color.label === "HEX")?.value, "#00665E");
    assert.equal(body.colors[0]?.palette.groupId, body.palette.id);

    const colorId = body.colors[0]?.id ?? "";
    const patched = await app.inject({
      method: "PATCH",
      url: "/api/admin/assets/" + colorId,
      headers: { cookie: session },
      payload: {
        name: "Pea",
        colors: [
          { label: "HEX", value: "#00665E" },
          { label: "RGB", value: "0, 102, 94" },
          { label: "CMYK", value: "90, 10, 50, 40" },
          { label: "Pantone", value: "3292 C" },
        ],
      },
    });
    assert.equal(patched.statusCode, 200);
    assert.equal(patched.json().palette.role, "member");
    assert.equal(patched.json().colors.find((color: { label: string }) => color.label === "CMYK").value, "90, 10, 50, 40");

    const removed = await app.inject({
      method: "DELETE",
      url: "/api/admin/assets/" + body.palette.id,
      headers: { cookie: session },
    });
    assert.equal(removed.statusCode, 204);
    const missingMember = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + colorId,
      headers: { cookie: session },
    });
    assert.equal(missingMember.statusCode, 404);

    const folder = await app.inject({
      method: "POST",
      url: "/api/admin/categories",
      headers: { cookie: session },
      payload: { name: "Temporary folder" },
    });
    assert.equal(folder.statusCode, 200);
    const folderId = folder.json().id as string;
    const nestedFolder = await app.inject({
      method: "POST",
      url: "/api/admin/categories",
      headers: { cookie: session },
      payload: { name: "Nested temporary", parentId: folderId },
    });
    assert.equal(nestedFolder.statusCode, 200);
    const filed = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Filed sample", categoryId: nestedFolder.json().id, status: "published" },
    });
    assert.equal(filed.statusCode, 201);
    const deletedFolder = await app.inject({
      method: "DELETE",
      url: "/api/admin/categories/" + folderId,
      headers: { cookie: session },
    });
    assert.equal(deletedFolder.statusCode, 204);
    const keptAsset = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + filed.json().id,
      headers: { cookie: session },
    });
    assert.equal(keptAsset.statusCode, 200);
    assert.equal(keptAsset.json().categoryId, null);
    const remainingFolders = await app.inject({
      method: "GET",
      url: "/api/admin/categories",
      headers: { cookie: session },
    });
    const remainingIds = (remainingFolders.json() as { id: string }[]).map((item) => item.id);
    assert.equal(remainingIds.includes(folderId), false);
    assert.equal(remainingIds.includes(nestedFolder.json().id as string), false);

    const outlineFolder = await app.inject({
      method: "POST",
      url: "/api/admin/categories",
      headers: { cookie: session },
      payload: { name: "Outline folder" },
    });
    assert.equal(outlineFolder.statusCode, 200);
    const outlineId = outlineFolder.json().id as string;
    const savedPage = await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + outlineId + "/page",
      headers: { cookie: session },
      payload: {
        intro: "Hello",
        sections: [
          { id: "concept", title: "Concept", kind: "text", body: "Text", images: [], files: [] },
          { id: "blank", title: "   ", kind: "text", body: "", images: [], files: [] },
        ],
      },
    });
    assert.equal(savedPage.statusCode, 200);
    const outlines = await app.inject({
      method: "GET",
      url: "/api/admin/category-outlines",
      headers: { cookie: session },
    });
    assert.equal(outlines.statusCode, 200);
    const match = (outlines.json() as { categoryId: string; sections: { id: string; title: string }[] }[]).find(
      (item) => item.categoryId === outlineId,
    );
    assert.deepEqual(match?.sections, [{ id: "concept", title: "Concept" }]);
  } finally {
    await app.close();
    sqlite.close();
  }
});

test("a visitor can create a user and then sign in with that account", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-admin-"));
  const databasePath = path.join(directory, "hub.sqlite");
  const migrations = path.resolve(import.meta.dirname, "../../../packages/db/migrations");
  runMigrations(databasePath, migrations);

  const { db, sqlite } = createSqliteDatabase(databasePath);
  await seedSampleBrand(db);
  const app = buildApp({
    sqlite,
    db,
    storage: createFileStorage("local", path.join(directory, "storage")),
    webOrigin: "http://127.0.0.1:5173",
    cookieSecure: false,
  });

  try {
    const created = await app.inject({
      method: "POST",
      url: "/api/admin/users",
      payload: { name: "New Admin", email: "new@example.com", password: "another-password" },
    });
    assert.equal(created.statusCode, 200);
    assert.equal(created.json().email, "new@example.com");
    const setCookie = created.headers["set-cookie"];
    const cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "";
    const session = cookie.split(";")[0] ?? "";

    const me = await app.inject({
      method: "GET",
      url: "/api/admin/session",
      headers: { cookie: session },
    });
    assert.equal(me.statusCode, 200);
    assert.equal(me.json().name, "New Admin");

    const duplicate = await app.inject({
      method: "POST",
      url: "/api/admin/users",
      payload: { name: "Other", email: "NEW@example.com", password: "another-password" },
    });
    assert.equal(duplicate.statusCode, 409);

    const short = await app.inject({
      method: "POST",
      url: "/api/admin/users",
      payload: { name: "Other", email: "short@example.com", password: "short" },
    });
    assert.equal(short.statusCode, 400);

    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "new@example.com", password: "another-password" },
    });
    assert.equal(login.statusCode, 200);
  } finally {
    await app.close();
    sqlite.close();
  }
});

test("an asset file above 50 MB is stored whole", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-large-"));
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
    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password: "sample-password" },
    });
    const setCookie = login.headers["set-cookie"];
    const session = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
    const created = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Large archive file", status: "draft" },
    });
    assert.equal(created.statusCode, 201);

    const size = 50 * 1024 * 1024 + 1024;
    const bytes = Buffer.alloc(size, 0x61);
    const upload = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + created.json().id + "/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.concat([
        Buffer.from("--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"archive.bin\"\r\nContent-Type: application/octet-stream\r\n\r\n"),
        bytes,
        Buffer.from("\r\n--tfhub--\r\n"),
      ]),
    });
    assert.equal(upload.statusCode, 200);
    assert.equal(upload.json().file.originalName, "archive.bin");
    assert.equal(upload.json().file.sizeBytes, size);

    const download = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + created.json().id + "/file",
      headers: { cookie: session },
    });
    assert.equal(download.statusCode, 200);
    assert.equal(download.rawPayload.byteLength, size);
    assert.equal(download.rawPayload[0], 0x61);
    assert.equal(download.rawPayload[size - 1], 0x61);
  } finally {
    await app.close();
    sqlite.close();
  }
});

test("brand teammates can be chosen as the asset creator", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-admin-"));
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
  await ensureBrandTeam(db, { accountEmail: "admin@example.com", invitedPasswordHash: "invited" });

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
    assert.equal(login.statusCode, 200);
    assert.equal(login.json().name, "Julieta Santillan");
    assert.equal(login.json().role, "Member");
    assert.equal(login.json().team, "Brand");
    const setCookie = login.headers["set-cookie"];
    const session = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";

    const members = await app.inject({ method: "GET", url: "/api/admin/members", headers: { cookie: session } });
    assert.equal(members.statusCode, 200);
    const people = members.json() as { id: string; name: string; role: string; team: string; passwordHash?: string }[];
    const julieta = people.find((person) => person.name === "Julieta Santillan");
    const carolina = people.find((person) => person.name === "Carolina Rodriguez");
    assert.equal(julieta?.role, "Member");
    assert.equal(julieta?.team, "Brand");
    assert.ok(carolina);
    assert.equal(people.some((person) => "passwordHash" in person), false);

    const created = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Lockup by Carolina", creator: carolina?.id, status: "published" },
    });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().creator, carolina?.id);
    assert.equal(created.json().createdBy, julieta?.id);

    const uploaded = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Uploaded by me", status: "published" },
    });
    assert.equal(uploaded.statusCode, 201);
    assert.equal(uploaded.json().creator, julieta?.id);
  } finally {
    await app.close();
    sqlite.close();
  }
});

function paletteBody(filename: string, contents: string): Buffer {
  return Buffer.from(
    "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + filename + "\"\r\nContent-Type: application/octet-stream\r\n\r\n" + contents + "\r\n--tfhub--\r\n",
  );
}
