import path from "node:path";
import { createSqliteDatabase, pingDatabase, runMigrations } from "@tfhub/db";
import { buildApp } from "./app.ts";
import { assertDirectoryAvailable, loadConfig, migrationsFolder } from "./config.ts";
import { createFileStorage } from "./storage/create-file-storage.ts";

const config = loadConfig();
runMigrations(config.databasePath, migrationsFolder());
assertDirectoryAvailable(config.storagePath);

const { sqlite } = createSqliteDatabase(config.databasePath);
pingDatabase(sqlite);

const storage = createFileStorage(config.storageDriver, config.storagePath);
const app = buildApp({
  sqlite,
  storage,
  webOrigin: config.webOrigin,
});

const close = async () => {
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
