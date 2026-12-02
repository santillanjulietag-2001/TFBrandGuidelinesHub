import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSqliteDatabase, ensureAdmin, runMigrations, seedSampleBrand, utcDayOffset } from "@tfhub/db";
import { buildApp } from "./app.ts";
import { hashPassword } from "./auth/passwords.ts";
import { createFileStorage } from "./storage/create-file-storage.ts";

function cookieFrom(response: { headers: { "set-cookie"?: string | string[] } }): string {
  const setCookie = response.headers["set-cookie"];
  return ((Array.isArray(setCookie) ? setCookie[0] : setCookie) ?? "").split(";")[0] ?? "";
}

test("simplified visitors can ask for the brand hub and an admin can decide", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-access-"));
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

    const asset = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Shared mark", status: "published", includeInSimplified: true },
    });
    const published = await app.inject({
      method: "POST",
      url: "/api/admin/simplified-versions",
      headers: { cookie: session },
      payload: { name: "ES - Logo version", expiresOn: utcDayOffset(10), assetIds: [asset.json().id] },
    });
    const token = published.json().token as string;

    const guestList = await app.inject({ method: "GET", url: "/api/admin/access-requests" });
    assert.equal(guestList.statusCode, 401);

    const invalid = await app.inject({
      method: "POST",
      url: "/api/share/" + token + "/access",
      payload: { name: "Ada", email: "not-an-email" },
    });
    assert.equal(invalid.statusCode, 400);

    const created = await app.inject({
      method: "POST",
      url: "/api/share/" + token + "/access",
      payload: { name: "Ada Lovelace", email: "Ada@Client.com", note: "Need the full logo set." },
    });
    assert.equal(created.statusCode, 200);
    assert.equal(created.json().outcome, "created");
    const pass = cookieFrom(created);
    assert.equal(pass.startsWith("tfhub_access="), true);
    const openWhilePending = await app.inject({ method: "GET", url: "/api/library", headers: { cookie: pass } });
    assert.equal(openWhilePending.statusCode, 200);

    const waiting = await app.inject({
      method: "POST",
      url: "/api/share/" + token + "/access",
      payload: { name: "Ada Lovelace", email: "ada@client.com" },
    });
    assert.equal(waiting.json().outcome, "pending");

    const listed = await app.inject({
      method: "GET",
      url: "/api/admin/access-requests",
      headers: { cookie: session },
    });
    assert.equal(listed.statusCode, 200);
    assert.equal(listed.json().pending, 1);
    const request = listed.json().requests[0] as {
      id: string;
      name: string;
      email: string;
      note: string;
      versionName: string;
      status: string;
    };
    assert.equal(request.name, "Ada Lovelace");
    assert.equal(request.email, "ada@client.com");
    assert.equal(request.note, "Need the full logo set.");
    assert.equal(request.versionName, "ES - Logo version");
    assert.equal(request.status, "pending");

    const approved = await app.inject({
      method: "PATCH",
      url: "/api/admin/access-requests/" + request.id,
      headers: { cookie: session },
      payload: { status: "approved" },
    });
    assert.equal(approved.statusCode, 200);
    assert.equal(approved.json().status, "approved");

    const standing = await app.inject({ method: "GET", url: "/api/access", headers: { cookie: pass } });
    assert.equal(standing.json().status, "approved");
    const hub = await app.inject({ method: "GET", url: "/api/library", headers: { cookie: pass } });
    assert.equal(hub.statusCode, 200);

    const again = await app.inject({
      method: "POST",
      url: "/api/share/" + token + "/access",
      payload: { name: "Ada Lovelace", email: "ada@client.com" },
    });
    assert.equal(again.json().outcome, "approved");
    const returned = await app.inject({
      method: "GET",
      url: "/api/library",
      headers: { cookie: cookieFrom(again) },
    });
    assert.equal(returned.statusCode, 200);

    const other = await app.inject({
      method: "POST",
      url: "/api/share/" + token + "/access",
      payload: { name: "Grace", email: "grace@client.com" },
    });
    assert.equal(other.json().outcome, "created");
    const after = await app.inject({
      method: "GET",
      url: "/api/admin/access-requests",
      headers: { cookie: session },
    });
    const grace = (after.json().requests as { id: string; email: string }[]).find((item) => item.email === "grace@client.com");
    const declined = await app.inject({
      method: "PATCH",
      url: "/api/admin/access-requests/" + grace?.id,
      headers: { cookie: session },
      payload: { status: "declined", reason: "Ask again with the team." },
    });
    assert.equal(declined.json().status, "declined");
    assert.equal(declined.json().declineReason, "Ask again with the team.");
    const graceAccess = await app.inject({
      method: "GET",
      url: "/api/access",
      headers: { cookie: cookieFrom(other) },
    });
    assert.equal(graceAccess.json().status, "declined");
    assert.equal(graceAccess.json().declineReason, "Ask again with the team.");

    const team = await app.inject({
      method: "POST",
      url: "/api/share/" + token + "/access",
      payload: {
        name: "Mina Manager",
        email: "Mina@Client.com",
        note: "My team needs the hub.",
        people: [
          { name: "Otto One", email: "Otto@Client.com" },
          { name: "Vera Two", email: "vera@client.com" },
          { name: "Nia Three", email: "nia@client.com" },
        ],
      },
    });
    assert.equal(team.statusCode, 200);
    assert.equal(team.json().outcome, "created");
    assert.deepEqual(
      (team.json().people as { email: string }[]).map((person) => person.email),
      ["otto@client.com", "vera@client.com", "nia@client.com"],
    );

    const duplicate = await app.inject({
      method: "POST",
      url: "/api/share/" + token + "/access",
      payload: {
        name: "Mina Manager",
        email: "other@client.com",
        people: [
          { name: "A", email: "a@client.com" },
          { name: "B", email: "A@client.com" },
        ],
      },
    });
    assert.equal(duplicate.statusCode, 400);

    const ownEmail = await app.inject({
      method: "POST",
      url: "/api/share/" + token + "/access",
      payload: {
        name: "Mina Manager",
        email: "fresh@client.com",
        people: [{ name: "Mina Manager", email: "fresh@client.com" }],
      },
    });
    assert.equal(ownEmail.statusCode, 400);

    const invalidPerson = await app.inject({
      method: "POST",
      url: "/api/share/" + token + "/access",
      payload: {
        name: "Mina Manager",
        email: "another@client.com",
        people: [{ name: "Otto", email: "not-an-email" }],
      },
    });
    assert.equal(invalidPerson.statusCode, 400);

    const listedTeam = await app.inject({
      method: "GET",
      url: "/api/admin/access-requests",
      headers: { cookie: session },
    });
    const rows = listedTeam.json().requests as { email: string; batchId: string; submittedBy: string; status: string }[];
    const mina = rows.find((item) => item.email === "mina@client.com");
    const otto = rows.find((item) => item.email === "otto@client.com");
    assert.equal(mina?.submittedBy, "mina@client.com");
    assert.equal(otto?.submittedBy, "mina@client.com");
    assert.equal(Boolean(mina?.batchId), true);
    assert.equal(otto?.batchId, mina?.batchId);
    assert.equal(rows.filter((item) => item.batchId === mina?.batchId).length, 4);
    assert.equal(listedTeam.json().pending, 1);

    const againTeam = await app.inject({
      method: "POST",
      url: "/api/share/" + token + "/access",
      payload: {
        name: "Mina Manager",
        email: "mina@client.com",
        people: [
          { name: "Otto One", email: "otto@client.com" },
          { name: "Vera Two", email: "vera@client.com" },
          { name: "Nia Three", email: "nia@client.com" },
        ],
      },
    });
    assert.equal(againTeam.json().outcome, "pending");
    assert.equal((againTeam.json().people as unknown[]).length, 0);

    const ottoAsks = await app.inject({
      method: "POST",
      url: "/api/share/" + token + "/access",
      payload: { name: "Otto One", email: "otto@client.com" },
    });
    assert.equal(ottoAsks.json().outcome, "pending");

    const beforeDecision = await app.inject({
      method: "GET",
      url: "/api/admin/access-requests",
      headers: { cookie: session },
    });
    const teamRows = beforeDecision.json().requests as { id: string; email: string }[];
    const ottoRow = teamRows.find((item) => item.email === "otto@client.com");
    const veraRow = teamRows.find((item) => item.email === "vera@client.com");
    const niaRow = teamRows.find((item) => item.email === "nia@client.com");
    assert.ok(ottoRow && veraRow && niaRow);

    const approvedOtto = await app.inject({
      method: "PATCH",
      url: "/api/admin/access-requests/" + ottoRow.id,
      headers: { cookie: session },
      payload: { status: "approved" },
    });
    assert.equal(approvedOtto.statusCode, 200);
    assert.equal(approvedOtto.json().status, "approved");
    assert.equal(approvedOtto.json().declineReason, "");

    const declinedVera = await app.inject({
      method: "PATCH",
      url: "/api/admin/access-requests/" + veraRow.id,
      headers: { cookie: session },
      payload: { status: "declined", reason: "  Not on this project.  " },
    });
    assert.equal(declinedVera.statusCode, 200);
    assert.equal(declinedVera.json().status, "declined");
    assert.equal(declinedVera.json().declineReason, "Not on this project.");

    const declinedNia = await app.inject({
      method: "PATCH",
      url: "/api/admin/access-requests/" + niaRow.id,
      headers: { cookie: session },
      payload: { status: "declined", reason: "   " },
    });
    assert.equal(declinedNia.json().status, "declined");
    assert.equal(declinedNia.json().declineReason, "");

    const tooLong = await app.inject({
      method: "PATCH",
      url: "/api/admin/access-requests/" + niaRow.id,
      headers: { cookie: session },
      payload: { status: "declined", reason: "x".repeat(601) },
    });
    assert.equal(tooLong.statusCode, 400);

    const clearedNia = await app.inject({
      method: "PATCH",
      url: "/api/admin/access-requests/" + niaRow.id,
      headers: { cookie: session },
      payload: { status: "approved" },
    });
    assert.equal(clearedNia.json().status, "approved");
    assert.equal(clearedNia.json().declineReason, "");

    const afterDecision = await app.inject({
      method: "GET",
      url: "/api/admin/access-requests",
      headers: { cookie: session },
    });
    const afterRows = afterDecision.json().requests as { email: string; status: string; declineReason: string }[];
    assert.equal(afterRows.find((item) => item.email === "otto@client.com")?.status, "approved");
    assert.equal(afterRows.find((item) => item.email === "vera@client.com")?.status, "declined");
    assert.equal(afterRows.find((item) => item.email === "vera@client.com")?.declineReason, "Not on this project.");
    assert.equal(afterRows.find((item) => item.email === "nia@client.com")?.status, "approved");
    assert.equal(afterRows.find((item) => item.email === "nia@client.com")?.declineReason, "");
    assert.equal(afterRows.find((item) => item.email === "mina@client.com")?.status, "pending");

    await app.inject({
      method: "PATCH",
      url: "/api/admin/simplified-versions/" + published.json().id,
      headers: { cookie: session },
      payload: { expiresOn: utcDayOffset(-2) },
    });
    const closed = await app.inject({
      method: "POST",
      url: "/api/share/" + token + "/access",
      payload: { name: "Ada", email: "new@client.com" },
    });
    assert.equal(closed.statusCode, 410);

    const history = await app.inject({
      method: "GET",
      url: "/api/admin/access-requests",
      headers: { cookie: session },
    });
    assert.equal(history.json().requests.length, 0);
    assert.equal(history.json().pending, 0);
    const versions = await app.inject({
      method: "GET",
      url: "/api/admin/simplified-versions",
      headers: { cookie: session },
    });
    assert.equal((versions.json().versions as { id: string }[]).some((item) => item.id === published.json().id), false);
    const stillOpen = await app.inject({ method: "GET", url: "/api/library", headers: { cookie: pass } });
    assert.equal(stillOpen.statusCode, 200);
    const forgotten = await app.inject({ method: "GET", url: "/api/access", headers: { cookie: pass } });
    assert.equal(forgotten.json().status, "none");
  } finally {
    await app.close();
    sqlite.close();
  }
});

test("opening access the day after a simplified link expires clears that history", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-access-expiry-"));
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
    const session = cookieFrom(login);
    const asset = await app.inject({
      method: "POST",
      url: "/api/admin/assets",
      headers: { cookie: session },
      payload: { name: "Shared mark", status: "published", includeInSimplified: true },
    });
    const published = await app.inject({
      method: "POST",
      url: "/api/admin/simplified-versions",
      headers: { cookie: session },
      payload: { name: "ES - Logo version", expiresOn: utcDayOffset(10), assetIds: [asset.json().id] },
    });
    const asked = await app.inject({
      method: "POST",
      url: "/api/share/" + published.json().token + "/access",
      payload: { name: "Ada Lovelace", email: "ada@client.com" },
    });
    const pass = cookieFrom(asked);
    const requestId = (
      await app.inject({ method: "GET", url: "/api/admin/access-requests", headers: { cookie: session } })
    ).json().requests[0].id as string;
    await app.inject({
      method: "PATCH",
      url: "/api/admin/access-requests/" + requestId,
      headers: { cookie: session },
      payload: { status: "approved" },
    });
    await app.inject({
      method: "PATCH",
      url: "/api/admin/simplified-versions/" + published.json().id,
      headers: { cookie: session },
      payload: { expiresOn: utcDayOffset(-1) },
    });

    const history = await app.inject({
      method: "GET",
      url: "/api/admin/access-requests",
      headers: { cookie: session },
    });
    assert.equal(history.json().requests.length, 0);
    const versions = await app.inject({
      method: "GET",
      url: "/api/admin/simplified-versions",
      headers: { cookie: session },
    });
    assert.equal((versions.json().versions as { id: string }[]).some((item) => item.id === published.json().id), false);
    const stillOpen = await app.inject({ method: "GET", url: "/api/library", headers: { cookie: pass } });
    assert.equal(stillOpen.statusCode, 200);
  } finally {
    await app.close();
    sqlite.close();
  }
});
