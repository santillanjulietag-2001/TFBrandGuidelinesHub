import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase, ensureAdmin, runMigrations, seedSampleBrand } from "@tfhub/db";
import { buildApp } from "../app.ts";
import { hashPassword } from "../auth/passwords.ts";
import { createFileStorage } from "../storage/create-file-storage.ts";

const manual = [
  "Logo",
  "",
  "The logo is the beacon of the brand and it appears on every touchpoint from the app to print.",
  "",
  "Clear space",
  "",
  "Leave one third of the symbol height around the artwork so the mark can breathe.",
  "",
  "Colour",
  "",
  "Pea leads the palette. Mint is the dark green used for type on Pea.",
  "",
  "Primary palette",
  "",
  "Pea",
  "#8BFF6E",
  "RGB 139 255 110",
  "",
  "Mint #00665A",
  "",
  "Typography",
  "",
  "Valizas is the brand typeface for headlines and the wordmark across the system.",
  "",
  "Headlines",
  "",
  "Set headlines in the heaviest weight and keep them short enough to read at a glance.",
].join("\n");

test("an admin can import a brand manual into the guideline pages", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-manual-"));
  const databasePath = path.join(directory, "hub.sqlite");
  const migrations = path.resolve(import.meta.dirname, "../../../../packages/db/migrations");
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
    const denied = await app.inject({ method: "POST", url: "/api/admin/brand-manual" });
    assert.equal(denied.statusCode, 401);

    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password },
    });
    const setCookie = login.headers["set-cookie"];
    const session = ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";

    const preview = await app.inject({
      method: "POST",
      url: "/api/admin/brand-manual",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: manualBody(manual),
    });
    assert.equal(preview.statusCode, 200);
    const proposed = preview.json() as {
      pages: { name: string; swatches: { name: string }[]; document: { intro: string } }[];
    };
    assert.deepEqual(proposed.pages.map((page) => page.name), ["Logos", "Color", "Typography"]);
    assert.equal(proposed.pages[1]?.swatches.length, 2);

    const applied = await app.inject({
      method: "POST",
      url: "/api/admin/brand-manual/apply",
      headers: { cookie: session },
      payload: proposed,
    });
    assert.equal(applied.statusCode, 200);
    const result = applied.json() as { pages: { id: string; name: string; palette: string }[] };
    const logos = result.pages.find((page) => page.name === "Logos");
    const color = result.pages.find((page) => page.name === "Color");
    assert.ok(logos);
    assert.equal(color?.palette, "created");

    const page = await app.inject({
      method: "GET",
      url: "/api/admin/categories/" + logos.id + "/page",
      headers: { cookie: session },
    });
    assert.equal(page.statusCode, 200);
    const document = page.json() as { document: { intro: string; sections: { title: string }[] } };
    assert.match(document.document.intro, /beacon of the brand/);
    assert.equal(document.document.sections.some((section) => section.title === "Clear space"), true);

    const assets = await app.inject({
      method: "GET",
      url: "/api/admin/assets",
      headers: { cookie: session },
    });
    const library = assets.json() as { name: string; palette?: { role: string } | null }[];
    assert.equal(library.some((asset) => asset.name === "Brand palette" && asset.palette?.role === "group"), true);
    assert.equal(library.some((asset) => asset.name === "Pea"), true);
  } finally {
    await app.close();
    sqlite.close();
  }
});

function manualBody(contents: string): Buffer {
  return Buffer.from(
    "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"manual.txt\"\r\nContent-Type: text/plain\r\n\r\n"
      + contents
      + "\r\n--tfhub--\r\n",
  );
}
