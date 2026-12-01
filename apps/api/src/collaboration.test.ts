import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase, ensureAdmin, runMigrations, seedSampleBrand } from "@tfhub/db";
import { buildApp } from "./app.ts";
import { hashPassword } from "./auth/passwords.ts";
import { createFileStorage } from "./storage/create-file-storage.ts";

function cookieFrom(response: { headers: { "set-cookie"?: string | string[] } }): string {
  const setCookie = response.headers["set-cookie"];
  return ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
}

type Note = {
  id: string;
  authorId: string;
  body: string;
  targetType: string;
  assigneeId: string | null;
  mentionIds: string[];
  status: string;
  file: { originalName: string; contentType: string; sizeBytes: number } | null;
  place: { label: string; href: string };
};

type Inbox = {
  count: number;
  assignments: Note[];
  mentions: Note[];
  commented: { id: string; name: string; notes: number; href: string; file: { originalName: string } | null }[];
};

test("brand teammates can mention, assign, and clear a note", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-notes-"));
  const databasePath = path.join(directory, "hub.sqlite");
  const migrations = path.resolve(import.meta.dirname, "../../../packages/db/migrations");
  runMigrations(databasePath, migrations);
  const { db, sqlite } = createSqliteDatabase(databasePath);
  await seedSampleBrand(db);
  const password = "sample-password";
  const admin = await ensureAdmin(db, {
    email: "admin@example.com",
    name: "Julieta Santillan",
    passwordHash: await hashPassword(password),
  });
  const laia = await ensureAdmin(db, {
    email: "laia@example.com",
    name: "Laia Lleopart",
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
    const denied = await app.inject({ method: "GET", url: "/api/admin/notes/inbox" });
    assert.equal(denied.statusCode, 401);

    const login = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "admin@example.com", password },
    });
    const session = cookieFrom(login);
    const categories = await app.inject({ method: "GET", url: "/api/admin/categories", headers: { cookie: session } });
    const logos = (categories.json() as { id: string; name: string }[]).find((category) => category.name === "Logos")
      ?? (categories.json() as { id: string; name: string }[])[0];
    assert.ok(logos);

    const asset = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Primary logo", categoryId: logos.id, status: "published" },
    });
    assert.equal(asset.statusCode, 201);
    const assetId = (asset.json() as { id: string }).id;
    const upload = await app.inject({
      method: "POST",
      url: "/api/admin/assets/" + assetId + "/file",
      headers: { cookie: session, "content-type": "multipart/form-data; boundary=tfhub" },
      payload: Buffer.from(
        "--tfhub\r\nContent-Disposition: form-data; name=\"file\"; filename=\"logo.png\"\r\nContent-Type: image/png\r\n\r\nlogo\r\n--tfhub--\r\n",
      ),
    });
    assert.equal(upload.statusCode, 200);

    const page = await app.inject({
      method: "PUT",
      url: "/api/admin/categories/" + logos.id + "/page",
      headers: { cookie: session },
      payload: { intro: "", sections: [{ id: "clear-space", title: "Clear space" }] },
    });
    assert.equal(page.statusCode, 200);

    const missingSection = await app.inject({
      method: "POST",
      url: "/api/admin/notes",
      headers: { cookie: session },
      payload: {
        body: "Add the section",
        targetType: "section",
        targetId: "missing",
        categoryId: logos.id,
        mentionIds: [laia.id],
      },
    });
    assert.equal(missingSection.statusCode, 400);

    const assigned = await app.inject({
      method: "POST",
      url: "/api/admin/notes",
      headers: { cookie: session },
      payload: {
        body: "@Laia Lleopart add this logo version here",
        targetType: "asset",
        targetId: assetId,
        mentionIds: [laia.id],
        assigneeId: laia.id,
      },
    });
    assert.equal(assigned.statusCode, 201);
    const task = assigned.json() as Note;
    assert.equal(task.status, "open");
    assert.equal(task.assigneeId, laia.id);
    assert.deepEqual(task.mentionIds, [laia.id]);
    assert.equal(task.place.label, "Primary logo");
    assert.match(task.place.href, /\/admin\/assets\//);
    assert.equal(task.file?.originalName, "logo.png");
    assert.equal(task.file?.contentType, "image/png");

    const marks = await app.inject({ method: "GET", url: "/api/admin/notes/assets", headers: { cookie: session } });
    assert.equal(marks.statusCode, 200);
    assert.deepEqual((marks.json() as { assets: Record<string, { notes: number; open: number }> }).assets[assetId], {
      notes: 1,
      open: 1,
    });

    const listed = await app.inject({
      method: "POST",
      url: "/api/admin/notes/assets/list",
      headers: { cookie: session },
      payload: { assetIds: [assetId, "missing"] },
    });
    assert.equal(listed.statusCode, 200);
    assert.equal((listed.json() as Note[]).length, 1);
    assert.equal((listed.json() as Note[])[0]?.place.label, "Primary logo");

    const onPage = await app.inject({
      method: "POST",
      url: "/api/admin/notes",
      headers: { cookie: session },
      payload: {
        body: "@Laia Lleopart add the Clear space section on Logos",
        targetType: "category",
        targetId: logos.id,
        mentionIds: [laia.id],
      },
    });
    assert.equal(onPage.statusCode, 201);
    const pageNote = onPage.json() as Note;
    assert.equal(pageNote.status, "note");
    assert.equal(pageNote.file, null);
    assert.match(pageNote.place.label, /page$/);
    assert.match(pageNote.place.href, /folder=/);

    const onSection = await app.inject({
      method: "POST",
      url: "/api/admin/notes",
      headers: { cookie: session },
      payload: {
        body: "Check the spacing",
        targetType: "section",
        targetId: "clear-space",
        categoryId: logos.id,
        mentionIds: [laia.id],
        assigneeId: laia.id,
      },
    });
    assert.equal(onSection.statusCode, 201);
    const sectionNote = onSection.json() as Note;
    assert.match(sectionNote.place.label, /Clear space/);
    assert.match(sectionNote.place.href, /section=clear-space/);

    const placed = await app.inject({ method: "GET", url: "/api/admin/notes/assets", headers: { cookie: session } });
    const places = (placed.json() as { places: Record<string, { notes: number; open: number }> }).places;
    assert.deepEqual(places[logos.id], { notes: 1, open: 0 });
    assert.deepEqual(places["clear-space"], { notes: 1, open: 1 });

    const laiaLogin = await app.inject({
      method: "POST",
      url: "/api/admin/session",
      payload: { email: "laia@example.com", password },
    });
    const laiaSession = cookieFrom(laiaLogin);
    const mine = await app.inject({ method: "GET", url: "/api/admin/notes/inbox", headers: { cookie: session } });
    const authored = mine.json() as Inbox;
    assert.equal(authored.count, 0);
    assert.equal(authored.commented.length, 1);
    assert.equal(authored.commented[0]?.id, assetId);
    assert.equal(authored.commented[0]?.name, "Primary logo");
    assert.equal(authored.commented[0]?.notes, 1);
    assert.equal(authored.commented[0]?.file?.originalName, "logo.png");
    assert.match(authored.commented[0]?.href ?? "", /\/admin\/assets\//);

    const inbox = await app.inject({ method: "GET", url: "/api/admin/notes/inbox", headers: { cookie: laiaSession } });
    const waiting = inbox.json() as Inbox;
    assert.equal(waiting.assignments.length, 2);
    assert.equal(waiting.assignments.find((note) => note.id === task.id)?.file?.originalName, "logo.png");
    assert.equal(waiting.assignments.find((note) => note.id === sectionNote.id)?.file, null);
    assert.equal(waiting.mentions.length, 1);
    assert.equal(waiting.count, 3);
    assert.equal(waiting.commented.length, 0);
    assert.equal(waiting.mentions[0]?.id, pageNote.id);

    const peeked = await app.inject({
      method: "GET",
      url: "/api/admin/notes?targetType=category&targetId=" + logos.id + "&peek=1",
      headers: { cookie: laiaSession },
    });
    assert.equal(peeked.statusCode, 200);
    const afterPeek = await app.inject({ method: "GET", url: "/api/admin/notes/inbox", headers: { cookie: laiaSession } });
    assert.equal((afterPeek.json() as Inbox).mentions.length, 1);

    const thread = await app.inject({
      method: "GET",
      url: "/api/admin/notes?targetType=category&targetId=" + logos.id,
      headers: { cookie: laiaSession },
    });
    assert.equal(thread.statusCode, 200);
    assert.equal((thread.json() as Note[]).length, 1);

    const afterRead = await app.inject({ method: "GET", url: "/api/admin/notes/inbox", headers: { cookie: laiaSession } });
    const stillOpen = afterRead.json() as Inbox;
    assert.equal(stillOpen.mentions.length, 0);
    assert.equal(stillOpen.assignments.length, 2);

    const blocked = await app.inject({
      method: "POST",
      url: "/api/admin/notes/" + pageNote.id + "/status",
      headers: { cookie: laiaSession },
      payload: { status: "done" },
    });
    assert.equal(blocked.statusCode, 400);

    const done = await app.inject({
      method: "POST",
      url: "/api/admin/notes/" + task.id + "/status",
      headers: { cookie: laiaSession },
      payload: { status: "done" },
    });
    assert.equal(done.statusCode, 200);
    assert.equal((done.json() as Note).status, "done");

    const reopened = await app.inject({
      method: "POST",
      url: "/api/admin/notes/" + task.id + "/status",
      headers: { cookie: session },
      payload: { status: "open" },
    });
    assert.equal((reopened.json() as Note).status, "open");

    const forbidden = await app.inject({
      method: "DELETE",
      url: "/api/admin/notes/" + task.id,
      headers: { cookie: laiaSession },
    });
    assert.equal(forbidden.statusCode, 403);

    const removed = await app.inject({
      method: "DELETE",
      url: "/api/admin/notes/" + task.id,
      headers: { cookie: session },
    });
    assert.equal(removed.statusCode, 204);
    assert.equal(admin.id.length > 0, true);
    assert.equal(laia.id.length > 0, true);
  } finally {
    await app.close();
    sqlite.close();
  }
});
