import path from "node:path";
import { findRepoRoot, loadRepoEnv } from "./repo-root.ts";
import { runMigrations } from "./migrate.ts";

const repoRoot = findRepoRoot(import.meta.dirname);
loadRepoEnv(repoRoot);

const databasePath = path.resolve(repoRoot, process.env.DATABASE_PATH ?? "data/hub.sqlite");
const migrationsFolder = path.resolve(import.meta.dirname, "../migrations");
const applied = runMigrations(databasePath, migrationsFolder);

if (applied.length === 0) {
  console.log("Database is up to date.");
} else {
  console.log("Applied migrations: " + applied.join(", "));
}
