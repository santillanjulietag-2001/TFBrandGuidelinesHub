import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase, ensureAdmin, runMigrations, seedSampleBrand } from "@tfhub/db";
import { buildApp } from "./app.ts";
import { hashPassword } from "./auth/passwords.ts";
import { canPreviewFile, contentDisposition, servedContentType } from "./file-response.ts";
import { createFileStorage } from "./storage/create-file-storage.ts";

test("a file name with emoji stays inside a latin-1 header", () => {
  const name = "📌 Type=Dark, 🎨 Theme=Blue.png";
  const header = contentDisposition("inline", name);
  assert.match(header, /^inline; filename="Type=Dark, {2}Theme=Blue\.png"; filename\*=UTF-8''/);
  assert.equal([...header].every((char) => char.charCodeAt(0) <= 255), true);
  assert.equal(contentDisposition("attachment", "mark.txt"), 'attachment; filename="mark.txt"');
  assert.equal(servedContentType("application/octet-stream", "mark.svg"), "image/svg+xml");
  assert.equal(servedContentType("image/svg+xml; charset=utf-8", "mark.svg"), "image/svg+xml");
  assert.equal(canPreviewFile("image/png", name), true);
  assert.equal(canPreviewFile("text/plain", "notes.txt"), false);
});

test("png and svg files with emoji names preview inline", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-preview-"));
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

    const png = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Blue mark", status: "published" },
    });
    assert.equal(png.statusCode, 201);
    const pngId = png.json().id as string;
    const pngBody = "png-bytes";
    const uploaded = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + pngId + "/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"mark.png\"\r\nContent-Type: image/png\r\n\r\n" + pngBody + "\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(uploaded.statusCode, 200);

    const renamed = await app.inject({
      method: "PATCH",
      url: "/api/admin/assets/" + pngId + "/name",
      headers: { cookie: session },
      payload: { name: "📌 Type=Dark, 🎨 Theme=Blue.png" },
    });
    assert.equal(renamed.statusCode, 200);

    const preview = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + pngId + "/file?inline=1",
      headers: { cookie: session },
    });
    assert.equal(preview.statusCode, 200);
    assert.equal(preview.headers["content-type"], "image/png");
    assert.match(String(preview.headers["content-disposition"]), /^inline; filename="/);
    assert.equal([...String(preview.headers["content-disposition"])].every((char) => char.charCodeAt(0) <= 255), true);
    assert.equal(preview.body, pngBody);

    const publicPreview = await app.inject({
      method: "GET",
      url: "/api/library/assets/" + pngId + "/file?inline=1",
      headers: { cookie: session },
    });
    assert.equal(publicPreview.statusCode, 200);
    assert.equal(publicPreview.headers["content-type"], "image/png");
    assert.match(String(publicPreview.headers["content-disposition"]), /^inline; filename="/);

    const svg = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Vector mark", status: "published" },
    });
    const svgId = svg.json().id as string;
    const svgBody = "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>";
    const svgUpload = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + svgId + "/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"mark.svg\"\r\nContent-Type: application/octet-stream\r\n\r\n" + svgBody + "\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(svgUpload.statusCode, 200);
    const svgPreview = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + svgId + "/file?inline=1",
      headers: { cookie: session },
    });
    assert.equal(svgPreview.statusCode, 200);
    assert.equal(svgPreview.headers["content-type"], "image/svg+xml");
    assert.match(String(svgPreview.headers["content-disposition"]), /^inline; filename="mark\.svg"/);
    assert.equal(svgPreview.body, svgBody);
  } finally {
    await app.close();
    sqlite.close();
  }
});
