import fs from "node:fs";
import path from "node:path";
import { createSqliteDatabase } from "./client.ts";

const MIGRATION_FILE = /^\d+.+\.sql$/;

export function runMigrations(databasePath: string, migrationsFolder: string): string[] {
  const { sqlite } = createSqliteDatabase(databasePath);

  try {
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS app_migration (
        id text PRIMARY KEY NOT NULL,
        applied_at text NOT NULL
      )
    `);

    const existing = sqlite.prepare("SELECT id FROM app_migration").all() as { id: string }[];
    const appliedIds = new Set(existing.map((row) => row.id));
    const files = fs
      .readdirSync(migrationsFolder)
      .filter((name) => MIGRATION_FILE.test(name))
      .sort();
    const insert = sqlite.prepare("INSERT INTO app_migration (id, applied_at) VALUES (?, ?)");
    const applied: string[] = [];

    for (const file of files) {
      if (appliedIds.has(file)) {
        continue;
      }

      const sql = fs.readFileSync(path.join(migrationsFolder, file), "utf8");
      sqlite.exec("BEGIN");
      try {
        sqlite.exec(sql);
        insert.run(file, new Date().toISOString());
        sqlite.exec("COMMIT");
        applied.push(file);
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    }

    return applied;
  } finally {
    sqlite.close();
  }
}
