import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase, ensureAdmin, runMigrations, seedSampleBrand } from "@tfhub/db";
import { buildApp } from "./app.ts";
import { hashPassword } from "./auth/passwords.ts";
import { canPreviewFile, contentDisposition, pagePictureType, servedContentType, videoRange } from "./file-response.ts";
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
  assert.equal(pagePictureType("video/mp4", "intro.mp4"), "video/mp4");
  assert.equal(pagePictureType("application/octet-stream", "intro.mov"), "video/quicktime");
  assert.equal(pagePictureType("video/quicktime", "intro.mov"), "video/quicktime");
  assert.equal(pagePictureType("text/plain", "notes.txt"), "");
  assert.equal(servedContentType("video/quicktime", "intro.mov"), "video/mp4");
  assert.equal(servedContentType("application/octet-stream", "intro.mp4"), "video/mp4");
  assert.equal(canPreviewFile("video/mp4", "intro.mp4"), true);
  assert.equal(canPreviewFile("application/octet-stream", "intro.mov"), true);
  const ranged = videoRange(Buffer.from("abcdefghijklmnopqrstuvwxyz"), "bytes=0-3");
  assert.equal(ranged.statusCode, 206);
  assert.equal(ranged.contentRange, "bytes 0-3/26");
  assert.equal(ranged.body.toString(), "abcd");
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

test("mp4 and mov files preview inline, including a section picture", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-video-"));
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
      payload: { name: "Intro", status: "published" },
    });
    const assetId = created.json().id as string;
    const uploaded = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + assetId + "/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"intro.mov\"\r\nContent-Type: video/quicktime\r\n\r\nmov-bytes\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(uploaded.statusCode, 200);
    const preview = await app.inject({
      method: "GET",
      url: "/api/admin/assets/" + assetId + "/file?inline=1",
      headers: { cookie: session, range: "bytes=0-3" },
    });
    assert.equal(preview.statusCode, 206);
    assert.equal(preview.headers["content-type"], "video/mp4");
    assert.equal(preview.headers["content-range"], "bytes 0-3/9");
    assert.equal(preview.body, "mov-");

    const folder = await app.inject({
      method: "POST",
      url: "/api/admin/categories",
      headers: { cookie: session },
      payload: { name: "Motion" },
    });
    assert.equal(folder.statusCode, 200);
    const categoryId = folder.json().id as string;
    const picture = await app.inject({
      method: "POST",
      url: "/api/admin/categories/" + categoryId + "/page/images",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"clip.mp4\"\r\nContent-Type: application/octet-stream\r\n\r\nmp4-bytes\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(picture.statusCode, 200);
    assert.equal(picture.json().contentType, "video/mp4");
    const rejected = await app.inject({
      method: "POST",
      url: "/api/admin/categories/" + categoryId + "/page/images",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"notes.txt\"\r\nContent-Type: text/plain\r\n\r\nhello\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(rejected.statusCode, 400);
    const image = picture.json() as { id: string; storageKey: string; originalName: string; contentType: string };
    const saved = await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + categoryId + "/page",
      headers: { cookie: session },
      payload: {
        intro: "",
        sections: [{
          id: "motion",
          title: "Motion",
          kind: "text",
          body: "",
          images: [image],
          files: [],
        }],
      },
    });
    assert.equal(saved.statusCode, 200);
    const played = await app.inject({
      method: "GET",
      url: "/api/admin/categories/" + categoryId + "/page/images/" + image.id,
      headers: { cookie: session },
    });
    assert.equal(played.statusCode, 200);
    assert.equal(played.headers["content-type"], "video/mp4");
    assert.equal(played.body, "mp4-bytes");
  } finally {
    await app.close();
    sqlite.close();
  }
});
