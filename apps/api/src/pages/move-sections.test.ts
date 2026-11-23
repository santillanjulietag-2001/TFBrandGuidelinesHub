import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase, ensureAdmin, runMigrations, seedSampleBrand } from "@tfhub/db";
import type { GuidelinePage } from "@tfhub/shared";
import { buildApp } from "../app.ts";
import { hashPassword } from "../auth/passwords.ts";
import { createFileStorage } from "../storage/create-file-storage.ts";
import { movePageSections } from "./move-sections.ts";

function page(titles: string[]): GuidelinePage {
  return {
    intro: "Keep this intro.",
    sections: titles.map((title) => ({
      id: title,
      title,
      kind: "text" as const,
      body: title + " body",
      images: [],
      files: [],
      combinations: [],
      groups: [],
    })),
  };
}

test("a subcategory moves onto another page and keeps its body", () => {
  const moved = movePageSections(page(["Concept", "Do's and don'ts"]), page(["Primary", "Neutral"]), ["Do's and don'ts"], 1);
  assert.equal(moved.ok, true);
  if (!moved.ok) {
    return;
  }
  assert.deepEqual(moved.source.sections.map((section) => section.id), ["Concept"]);
  assert.equal(moved.source.intro, "Keep this intro.");
  assert.deepEqual(moved.destination.sections.map((section) => section.id), ["Primary", "Do's and don'ts", "Neutral"]);
  assert.equal(moved.destination.sections[1]?.body, "Do's and don'ts body");
});

test("an edited subcategory replaces the saved copy", () => {
  const source = page(["Do's and don'ts"]);
  const edited = { ...source.sections[0]!, body: "Edited in the open page." };
  const moved = movePageSections(source, page(["Primary"]), ["Do's and don'ts"], 0, [edited]);
  assert.equal(moved.ok, true);
  if (!moved.ok) {
    return;
  }
  assert.equal(moved.destination.sections[0]?.body, "Edited in the open page.");
  assert.equal(moved.source.sections.length, 0);
});

test("a full page cannot take another subcategory", () => {
  const destination = page(Array.from({ length: 30 }, (_, index) => "color-" + index));
  const moved = movePageSections(page(["Do's and don'ts"]), destination, ["Do's and don'ts"], 0);
  assert.deepEqual(moved, { ok: false, message: "This page already has 30 subcategories." });
});

test("a subtitle stays under its subcategory when both move", () => {
  const source = page(["Singular", "Flower"]);
  source.sections[1]!.parentId = "Singular";
  const moved = movePageSections(source, page(["Primary"]), ["Singular", "Flower"], 1);
  assert.equal(moved.ok, true);
  if (!moved.ok) {
    return;
  }
  assert.equal(moved.destination.sections.find((section) => section.id === "Flower")?.parentId, "Singular");
  assert.equal(moved.source.sections.length, 0);
});

test("a subtitle moved on its own becomes a subcategory", () => {
  const source = page(["Singular", "Flower"]);
  source.sections[1]!.parentId = "Singular";
  const moved = movePageSections(source, page(["Primary"]), ["Flower"], 0);
  assert.equal(moved.ok, true);
  if (!moved.ok) {
    return;
  }
  assert.equal(moved.destination.sections[0]?.id, "Flower");
  assert.equal(moved.destination.sections[0]?.parentId, undefined);
  assert.equal(moved.source.sections[0]?.id, "Singular");
});

test("a subcategory cannot land on a page that already has its id", () => {
  const moved = movePageSections(page(["Primary"]), page(["Primary"]), ["Primary"], 0);
  assert.equal(moved.ok, false);
});

test("a subcategory can move from Logos onto Color and keeps its image", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-move-section-"));
  const databasePath = path.join(directory, "hub.sqlite");
  runMigrations(databasePath, path.resolve(import.meta.dirname, "../../../../packages/db/migrations"));
  const { db, sqlite } = createSqliteDatabase(databasePath);
  await seedSampleBrand(db);
  await ensureAdmin(db, {
    email: "admin@example.com",
    name: "Admin",
    passwordHash: await hashPassword("sample-password"),
  });
  const storage = createFileStorage("local", path.join(directory, "storage"));
  const movedImage = await storage.put({
    key: "pages/" + randomUUID(),
    body: Buffer.from("moved-image"),
    contentType: "image/png",
  });
  const leftoverImage = await storage.put({
    key: "pages/" + randomUUID(),
    body: Buffer.from("leftover-image"),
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
    const color = (categories.json() as { id: string; name: string }[]).find((category) => category.name === "Color");
    assert.ok(logos);
    assert.ok(color);
    const image = (id: string, key: string) => ({
      id,
      storageKey: key,
      originalName: id + ".png",
      contentType: "image/png",
    });
    const section = (id: string, title: string, images: ReturnType<typeof image>[]) => ({
      id,
      title,
      kind: "text",
      body: title,
      images,
      files: [],
      combinations: [],
      groups: [],
    });
    assert.equal((await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + logos.id + "/page",
      headers: { cookie: session },
      payload: {
        intro: "Logo page",
        sections: [
          section("concept", "Concept", [image("leftover", leftoverImage.key)]),
          section("dos-and-donts", "Do’s and don’ts", [image("moved", movedImage.key)]),
        ],
      },
    })).statusCode, 200);
    assert.equal((await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + color.id + "/page",
      headers: { cookie: session },
      payload: {
        intro: "Color page",
        sections: [
          section("primary", "Primary", []),
          section("neutral", "Neutral", []),
        ],
      },
    })).statusCode, 200);

    const moved = await app.inject({
      method: "POST",
      url: "/api/admin/categories/" + logos.id + "/sections/move",
      headers: { cookie: session },
      payload: { toCategoryId: color.id, sectionIds: ["dos-and-donts"], index: 1 },
    });
    assert.equal(moved.statusCode, 200);
    assert.deepEqual(
      (moved.json() as { from: { sections: { id: string }[] }; to: { sections: { id: string }[] } }).from.sections.map((section) => section.id),
      ["concept"],
    );
    assert.deepEqual(
      (moved.json() as { to: { sections: { id: string }[] } }).to.sections.map((section) => section.id),
      ["primary", "dos-and-donts", "neutral"],
    );

    const colorImage = await app.inject({
      method: "GET",
      url: "/api/admin/categories/" + color.id + "/page/images/moved",
      headers: { cookie: session },
    });
    assert.equal(colorImage.statusCode, 200);
    assert.equal(Buffer.from(colorImage.rawPayload).toString(), "moved-image");
    assert.equal(Buffer.from(await storage.read(movedImage.key)).toString(), "moved-image");

    const cleared = await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + logos.id + "/page",
      headers: { cookie: session },
      payload: { intro: "Logo page", sections: [section("concept", "Concept", [])] },
    });
    assert.equal(cleared.statusCode, 200);
    await assert.rejects(() => storage.read(leftoverImage.key));
    assert.equal(Buffer.from(await storage.read(movedImage.key)).toString(), "moved-image");
    const stillThere = await app.inject({
      method: "GET",
      url: "/api/admin/categories/" + color.id + "/page/images/moved",
      headers: { cookie: session },
    });
    assert.equal(stillThere.statusCode, 200);
  } finally {
    await app.close();
    sqlite.close();
  }
});
