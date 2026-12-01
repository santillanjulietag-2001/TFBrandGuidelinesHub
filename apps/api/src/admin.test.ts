import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase, ensureAdmin, ensureBrandTeam, runMigrations, seedSampleBrand } from "@tfhub/db";
import { embedStylesheetHref } from "@tfhub/shared";
import { readStoredZip } from "./archive.ts";
import { buildApp } from "./app.ts";
import { hashPassword } from "./auth/passwords.ts";
import { createFileStorage } from "./storage/create-file-storage.ts";

test("a font embed code becomes the stylesheet address", () => {
  assert.equal(
    embedStylesheetHref('<link rel="stylesheet" href="https://use.typekit.net/ncj1qpv.css">'),
    "https://use.typekit.net/ncj1qpv.css",
  );
  assert.equal(embedStylesheetHref("https://use.typekit.net/ncj1qpv.css"), "https://use.typekit.net/ncj1qpv.css");
  assert.equal(embedStylesheetHref('@import url("https://use.typekit.net/ncj1qpv.css");'), "https://use.typekit.net/ncj1qpv.css");
  assert.equal(embedStylesheetHref("javascript:alert(1)"), null);
});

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

    const displayName = await app.inject({
      method: "PATCH",
      url: "/api/admin/assets/" + assetId + "/name",
      headers: { cookie: session },
      payload: { name: "Primary mark" },
    });
    assert.equal(displayName.statusCode, 200);
    assert.equal(displayName.json().name, "Primary mark");
    assert.equal(displayName.json().file.originalName, "Primary mark.txt");
    const restoredName = await app.inject({
      method: "PATCH",
      url: "/api/admin/assets/" + assetId + "/name",
      headers: { cookie: session },
      payload: { name: "Primary mark.txt" },
    });
    assert.equal(restoredName.statusCode, 200);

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

    const fontArchive = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + typed.json().id + "/archive",
      headers: { cookie: session },
    });
    assert.equal(fontArchive.statusCode, 200);
    assert.equal(fontArchive.headers["content-type"], "application/zip");
    assert.deepEqual(readStoredZip(fontArchive.rawPayload).map((entry) => entry.name), ["SampleSans-Regular.ttf"]);

    const pack = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: {
        name: "Valizas",
        status: "published",
        pack: true,
        downloads: [
          { id: "regular-otf", name: "Regular" },
          { id: "black-otf", name: "Black" },
        ],
      },
    });
    assert.equal(pack.statusCode, 201);
    assert.equal(pack.json().pack, true);
    assert.equal(pack.json().downloads[0].name, "Regular");
    assert.equal(pack.json().downloads[0].file, null);

    const regular = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + pack.json().id + "/downloads/regular-otf/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"Valizas-Regular.otf\"\r\nContent-Type: font/otf\r\n\r\notf-regular\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(regular.statusCode, 200);
    assert.equal(regular.json().downloads[0].file.originalName, "Valizas-Regular.otf");
    const black = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + pack.json().id + "/downloads/black-otf/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"Valizas-Black.otf\"\r\nContent-Type: font/otf\r\n\r\notf-black\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(black.statusCode, 200);

    const cover = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + pack.json().id + "/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"Valizas-weights.png\"\r\nContent-Type: image/png\r\n\r\ncover-png\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(cover.statusCode, 200);
    assert.equal(cover.json().file.originalName, "Valizas-weights.png");
    assert.equal(cover.json().downloads.length, 2);

    const archive = await app.inject({
      method: "GET",
      url: "/api/library/assets/" + pack.json().id + "/archive",
      headers: { cookie: session },
    });
    assert.equal(archive.statusCode, 200);
    assert.equal(archive.headers["content-disposition"], "attachment; filename=\"Valizas.zip\"");
    const packed = readStoredZip(archive.rawPayload);
    assert.deepEqual(packed.map((entry) => entry.name), ["Valizas-Regular.otf", "Valizas-Black.otf"]);
    assert.equal(new TextDecoder().decode(packed[0]?.bytes), "otf-regular");
    assert.equal(packed.some((entry) => entry.name.endsWith(".png")), false);

    const oneFile = await app.inject({
      method: "GET",
      url: "/api/library/assets/" + pack.json().id + "/downloads/black-otf/file",
      headers: { cookie: session },
    });
    assert.equal(oneFile.statusCode, 200);
    assert.equal(oneFile.body, "otf-black");

    const embedded = await app.inject({
      method: "PATCH",
      url: "/api/admin/assets/" + pack.json().id,
      headers: { cookie: session },
      payload: {
        name: "Valizas",
        pack: true,
        downloads: [
          { id: "regular-otf", name: "Regular" },
          { id: "black-otf", name: "Black" },
          { id: "web-font", name: "Adobe Fonts", href: '<link rel="stylesheet" href="https://use.typekit.net/ncj1qpv.css">' },
        ],
      },
    });
    assert.equal(embedded.statusCode, 200);
    const webFont = embedded.json().downloads.find((item: { id: string }) => item.id === "web-font");
    assert.equal(webFont.href, "https://use.typekit.net/ncj1qpv.css");
    assert.equal(webFont.file, null);
    assert.equal(embedded.json().downloads[0].file.originalName, "Valizas-Regular.otf");

    const trimmed = await app.inject({
      method: "PATCH",
      url: "/api/admin/assets/" + pack.json().id,
      headers: { cookie: session },
      payload: {
        name: "Valizas",
        pack: true,
        downloads: [{ id: "regular-otf", name: "Regular" }],
      },
    });
    assert.equal(trimmed.statusCode, 200);
    assert.equal(trimmed.json().downloads.length, 1);
    const missingDownload = await app.inject({
      method: "GET",
      url: "/api/library/assets/" + pack.json().id + "/downloads/black-otf/file",
      headers: { cookie: session },
    });
    assert.equal(missingDownload.statusCode, 404);

    const single = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + assetId + "/archive",
      headers: { cookie: session },
    });
    assert.equal(single.statusCode, 404);

    const removedPack = await app.inject({
      method: "DELETE",
      url: "/api/admin/assets/" + pack.json().id,
      headers: { cookie: session },
    });
    assert.equal(removedPack.statusCode, 204);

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

    const catalog = await app.inject({ method: "GET", url: "/api/library", headers: { cookie: session } });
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

    const withRal = await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + color.id + "/page",
      headers: { cookie: session },
      payload: {
        intro: "",
        sections: [{
          id: "swatches",
          title: "Swatches",
          kind: "files",
          body: "",
          images: [],
          files: [{
            id: "pea-file",
            assetId: colorId,
            originalName: "Pea.png",
            contentType: "image/png",
            sizeBytes: 8,
            colors: [
              { label: "HEX", value: "#00665E" },
              { label: "RAL", value: "RAL 6026" },
            ],
          }],
          combinations: [],
        }],
      },
    });
    assert.equal(withRal.statusCode, 200);
    const ralAsset = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + colorId,
      headers: { cookie: session },
    });
    const ralColors = ralAsset.json().colors as { label: string; value: string }[];
    assert.equal(ralColors.find((item) => item.label === "RAL")?.value, "RAL 6026");
    assert.equal(ralColors.find((item) => item.label === "Pantone")?.value, "3292 C");
    assert.equal(ralColors.find((item) => item.label === "CMYK")?.value, "90, 10, 50, 40");

    const cover = await app.inject({
      method: "POST",
      url: "/api/admin/categories/" + color.id + "/cover",
      headers: { cookie: session },
      payload: { assetId: body.palette.id },
    });
    assert.equal(cover.statusCode, 200);
    assert.equal(cover.json().cover, "palette");
    const folders = await app.inject({ method: "GET", url: "/api/admin/categories", headers: { cookie: session } });
    const colorFolder = (folders.json() as { id: string; cover: string; coverAssetId: string }[]).find((item) => item.id === color.id);
    assert.equal(colorFolder?.cover, "palette");
    assert.equal(colorFolder?.coverAssetId, body.palette.id);
    const library = await app.inject({ method: "GET", url: "/api/library", headers: { cookie: session } });
    const publicColor = (library.json().categories as { id: string; cover: string; coverAssetId: string }[]).find((item) => item.id === color.id);
    assert.equal(publicColor?.cover, "palette");
    assert.equal(publicColor?.coverAssetId, body.palette.id);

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
    assert.deepEqual(match?.sections, [{ id: "concept", title: "Concept", assetIds: [] }]);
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

test("clearing a page deletes its assets from the hub and they can be restored", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-deleted-"));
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
    const locked = await app.inject({ method: "GET", url: "/api/admin/deleted-assets" });
    assert.equal(locked.statusCode, 401);
    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password: "sample-password" },
    });
    const setCookie = login.headers["set-cookie"];
    const session = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
    const categories = await app.inject({
      method: "GET",
      url: "/api/admin/categories",
      headers: { cookie: session },
    });
    const logos = (categories.json() as { id: string; name: string }[]).find((category) => category.name === "Logos");
    const color = (categories.json() as { id: string; name: string }[]).find((category) => category.name === "Color");
    assert.ok(logos);
    assert.ok(color);
    const harbor = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Harbor mark", categoryId: logos.id, status: "published" },
    });
    assert.equal(harbor.statusCode, 201);
    const mint = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Mint swatch", categoryId: color.id, status: "published" },
    });
    assert.equal(mint.statusCode, 201);
    const shelf = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Shelf mark", categoryId: logos.id, status: "published" },
    });
    assert.equal(shelf.statusCode, 201);
    const harborId = harbor.json().id as string;
    const mintId = mint.json().id as string;
    const shelfId = shelf.json().id as string;
    const file = (id: string, assetId: string, name: string) => ({
      id,
      assetId,
      originalName: name,
      contentType: "image/png",
      sizeBytes: 4,
    });
    assert.equal((await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + logos.id + "/page",
      headers: { cookie: session },
      payload: {
        intro: "The hero colour is Pea.",
        sections: [{
          id: "files",
          title: "Pairs",
          kind: "files",
          body: "Use the Harbor mark.",
          images: [],
          files: [file("mark", harborId, "Harbor mark.png")],
          combinations: [{ id: "primary", label: "Primary", note: "Mint on Pea.", colorIds: ["Pea"] }],
        }],
      },
    })).statusCode, 200);
    assert.equal((await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + color.id + "/page",
      headers: { cookie: session },
      payload: {
        intro: "Keep the colour note.",
        sections: [{
          id: "swatches",
          title: "Swatches",
          kind: "files",
          body: "",
          images: [],
          files: [file("shared", harborId, "Harbor mark.png"), file("local", mintId, "Mint.png")],
          combinations: [],
        }],
      },
    })).statusCode, 200);

    const cleared = await app.inject({
      method: "DELETE",
      url: "/api/admin/categories/" + logos.id + "/page",
      headers: { cookie: session },
    });
    assert.equal(cleared.statusCode, 204);
    const logosPage = await app.inject({
      method: "GET",
      url: "/api/admin/categories/" + logos.id + "/page",
      headers: { cookie: session },
    });
    assert.deepEqual(logosPage.json().document, { intro: "", sections: [] });
    assert.equal((await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + harborId,
      headers: { cookie: session },
    })).statusCode, 404);
    assert.equal((await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + shelfId,
      headers: { cookie: session },
    })).statusCode, 404);
    assert.equal((await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + mintId,
      headers: { cookie: session },
    })).statusCode, 200);
    const colorPage = await app.inject({
      method: "GET",
      url: "/api/admin/categories/" + color.id + "/page",
      headers: { cookie: session },
    });
    const colorFiles = colorPage.json().document.sections[0].files as { assetId: string }[];
    assert.deepEqual(colorFiles.map((item) => item.assetId), [mintId]);
    assert.equal(colorPage.json().document.intro, "Keep the colour note.");

    const deleted = await app.inject({
      method: "GET",
      url: "/api/admin/deleted-assets",
      headers: { cookie: session },
    });
    assert.equal(deleted.statusCode, 200);
    const names = (deleted.json() as { id: string; name: string }[]).map((item) => item.name);
    assert.equal(names.includes("Harbor mark"), true);
    assert.equal(names.includes("Shelf mark"), true);
    assert.equal(names.some((name) => name.includes("Primary")), true);
    assert.equal(names.includes("Mint swatch"), false);

    const restored = await app.inject({
      method: "POST",
      url: "/api/admin/deleted-assets/" + harborId + "/restore",
      headers: { cookie: session },
    });
    assert.equal(restored.statusCode, 200);
    assert.equal(restored.json().name, "Harbor mark");
    assert.equal((await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + harborId,
      headers: { cookie: session },
    })).statusCode, 200);
    const after = (await app.inject({
      method: "GET",
      url: "/api/admin/deleted-assets",
      headers: { cookie: session },
    })).json() as { name: string }[];
    assert.equal(after.some((item) => item.name === "Harbor mark"), false);
  } finally {
    await app.close();
    sqlite.close();
  }
});

test("a file added on a page becomes an asset of that folder", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-page-asset-"));
  const databasePath = path.join(directory, "hub.sqlite");
  runMigrations(databasePath, path.resolve(import.meta.dirname, "../../../packages/db/migrations"));
  const { db, sqlite } = createSqliteDatabase(databasePath);
  await seedSampleBrand(db);
  await ensureAdmin(db, {
    email: "admin@example.com",
    name: "Admin",
    passwordHash: await hashPassword("sample-password"),
  });
  const storage = createFileStorage("local", path.join(directory, "storage"));
  const stored = await storage.put({
    key: "pages/" + randomUUID(),
    body: Buffer.from("logo-bytes"),
    contentType: "image/png",
  });
  const app = buildApp({
    sqlite,
    db,
    storage,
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
    const categories = await app.inject({
      method: "GET",
      url: "/api/admin/categories",
      headers: { cookie: session },
    });
    const logos = (categories.json() as { id: string; name: string }[]).find((category) => category.name === "Logos");
    assert.ok(logos);
    const payload = {
      intro: "",
      sections: [{
        id: "files",
        title: "Marks",
        kind: "files",
        body: "",
        images: [],
        files: [{
          id: "mark",
          storageKey: stored.key,
          originalName: "Mark.png",
          contentType: "image/png",
          sizeBytes: stored.size,
        }],
        combinations: [],
      }],
    };
    const saved = await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + logos.id + "/page",
      headers: { cookie: session },
      payload,
    });
    assert.equal(saved.statusCode, 200);
    const linked = saved.json().document.sections[0].files[0] as { assetId?: string; storageKey?: string };
    assert.equal(typeof linked.assetId, "string");
    assert.equal(linked.storageKey, undefined);
    const listed = await app.inject({
      method: "GET",
      url: "/api/admin/assets",
      headers: { cookie: session },
    });
    const marks = (listed.json() as { id: string; name: string; categoryId: string | null; status: string }[])
      .filter((asset) => asset.name === "Mark");
    assert.equal(marks.length, 1);
    assert.equal(marks[0]?.categoryId, logos.id);
    assert.equal(marks[0]?.status, "published");
    assert.equal(marks[0]?.id, linked.assetId);

    const again = await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + logos.id + "/page",
      headers: { cookie: session },
      payload,
    });
    assert.equal(again.statusCode, 200);
    assert.equal(again.json().document.sections[0].files[0].assetId, linked.assetId);
    const relisted = await app.inject({
      method: "GET",
      url: "/api/admin/assets",
      headers: { cookie: session },
    });
    assert.equal((relisted.json() as { name: string }[]).filter((asset) => asset.name === "Mark").length, 1);
  } finally {
    await app.close();
    sqlite.close();
  }
});

test("duplicating a pack keeps the cover and its files, and leaves the original", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-duplicate-"));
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
      payload: {
        name: "Valizas",
        status: "published",
        pack: true,
        downloads: [{ id: "regular-otf", name: "Regular" }],
      },
    });
    assert.equal(created.statusCode, 201);
    const sourceId = created.json().id as string;
    const cover = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + sourceId + "/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"Valizas-weights.png\"\r\nContent-Type: image/png\r\n\r\ncover-png\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(cover.statusCode, 200);
    const regular = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + sourceId + "/downloads/regular-otf/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"Valizas-Regular.otf\"\r\nContent-Type: font/otf\r\n\r\notf-regular\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(regular.statusCode, 200);

    const guest = await app.inject({ method: "POST", url: "/api/admin/assets/" + sourceId + "/duplicate" });
    assert.equal(guest.statusCode, 401);

    const duplicated = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + sourceId + "/duplicate",
      headers: { cookie: session },
    });
    assert.equal(duplicated.statusCode, 201);
    const copy = duplicated.json() as {
      asset: { id: string; name: string; pack: boolean; file: { originalName: string } | null; downloads: { id: string; name: string; file: { originalName: string } | null }[] };
      members: unknown[];
    };
    assert.equal(copy.asset.name, "Valizas copy");
    assert.equal(copy.asset.pack, true);
    assert.notEqual(copy.asset.id, sourceId);
    assert.equal(copy.asset.file?.originalName, "Valizas-weights copy.png");
    assert.equal(copy.asset.downloads.length, 1);
    assert.equal(copy.asset.downloads[0]?.name, "Regular");
    assert.equal(copy.asset.downloads[0]?.file?.originalName, "Valizas-Regular.otf");
    assert.notEqual(copy.asset.downloads[0]?.id, "regular-otf");
    assert.deepEqual(copy.members, []);

    const copyCover = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + copy.asset.id + "/file",
      headers: { cookie: session },
    });
    assert.equal(copyCover.body, "cover-png");
    const copyFont = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + copy.asset.id + "/downloads/" + copy.asset.downloads[0]?.id + "/file",
      headers: { cookie: session },
    });
    assert.equal(copyFont.body, "otf-regular");
    const originalFont = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + sourceId + "/downloads/regular-otf/file",
      headers: { cookie: session },
    });
    assert.equal(originalFont.body, "otf-regular");

    const again = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + sourceId + "/duplicate",
      headers: { cookie: session },
    });
    assert.equal(again.statusCode, 201);
    assert.equal(again.json().asset.name, "Valizas copy 2");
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
