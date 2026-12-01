import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createSqliteDatabase, ensureAdmin, ensureBrandTeam, pingDatabase, purgeExpiredSimplifiedVersions, runMigrations, seedSampleBrand, syncAllCombinationAssets } from "@tfhub/db";
import { openAiAssistant } from "./assistant/model.ts";
import { openAiFiller } from "./filler/model.ts";
import { applyBrandBookPages } from "./brand-book.ts";
import { ensureColorPalettes } from "./color-palettes.ts";
import { hashPassword } from "./auth/passwords.ts";
import { buildApp } from "./app.ts";
import { assertDirectoryAvailable, loadConfig, migrationsFolder } from "./config.ts";
import { seedVolumeFromSnapshot } from "./seed-volume.ts";
import { createMailer } from "./mail.ts";
import { createFileStorage } from "./storage/create-file-storage.ts";

const config = loadConfig();
const seedFrom = process.env.SEED_FROM?.trim();
if (seedFrom) {
  const seeded = seedVolumeFromSnapshot({
    databasePath: config.databasePath,
    storagePath: config.storagePath,
    snapshotDatabasePath: path.join(seedFrom, "hub.sqlite"),
    snapshotStoragePath: path.join(seedFrom, "storage"),
  });
  if (seeded) {
    console.log("Copied the local library onto the persistent disk.");
  }
}
if (config.webRoot && !fs.existsSync(path.join(config.webRoot, "index.html"))) {
  throw new Error("WEB_ROOT does not contain index.html: " + config.webRoot);
}
runMigrations(config.databasePath, migrationsFolder());
assertDirectoryAvailable(config.storagePath);

const { db, sqlite } = createSqliteDatabase(config.databasePath);
pingDatabase(sqlite);
await seedSampleBrand(db);
await applyBrandBookPages(db, sqlite);

if (config.adminPassword) {
  await ensureAdmin(db, {
    email: config.adminEmail,
    name: config.adminName,
    passwordHash: await hashPassword(config.adminPassword),
  });
  console.log("Admin sign-in is ready for " + config.adminEmail);
} else {
  console.log("Set ADMIN_PASSWORD in .env before using the admin sign-in.");
}

await ensureBrandTeam(db, {
  accountEmail: config.adminEmail,
  invitedPasswordHash: await hashPassword(randomBytes(24).toString("base64url")),
});

const storage = createFileStorage(config.storageDriver, config.storagePath);
await ensureColorPalettes(db, sqlite, storage);
await syncAllCombinationAssets(db);
await purgeExpiredSimplifiedVersions(db);
const expirySweep = setInterval(() => {
  void purgeExpiredSimplifiedVersions(db).catch((error: unknown) => {
    console.error(error);
  });
}, 60 * 60 * 1000);
expirySweep.unref();
const app = buildApp({
  sqlite,
  db,
  storage,
  webOrigin: config.webOrigin,
  cookieSecure: config.cookieSecure,
  mail: {
    smtpHost: config.smtpHost,
    smtpPort: config.smtpPort,
    smtpUser: config.smtpUser,
    smtpPassword: config.smtpPassword,
    mailFrom: config.mailFrom,
  },
  sendMail: createMailer({
    smtpHost: config.smtpHost,
    smtpPort: config.smtpPort,
    smtpUser: config.smtpUser,
    smtpPassword: config.smtpPassword,
    mailFrom: config.mailFrom,
  }),
  webRoot: config.webRoot || undefined,
  complete: config.assistantApiKey
    ? openAiAssistant({
        apiKey: config.assistantApiKey,
        baseUrl: config.assistantBaseUrl,
        model: config.assistantModel,
      })
    : undefined,
  fill: config.assistantApiKey
    ? openAiFiller({
        apiKey: config.assistantApiKey,
        baseUrl: config.assistantBaseUrl,
        model: config.assistantModel,
      })
    : undefined,
});

const close = async () => {
  clearInterval(expirySweep);
  await app.close();
  sqlite.close();
};

process.on("SIGINT", () => {
  void close().then(() => process.exit(0));
});
process.on("SIGTERM", () => {
  void close().then(() => process.exit(0));
});

await app.listen({ host: config.apiHost, port: config.apiPort });
console.log("API listening on http://" + config.apiHost + ":" + config.apiPort);
console.log("Database file: " + path.relative(config.repoRoot, config.databasePath));
console.log("Storage directory: " + path.relative(config.repoRoot, config.storagePath));
