import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import * as schema from "./schema.ts";

/**
 * Drizzle's stable SQLite drivers expect better-sqlite3 or libSQL.
 * This adapter keeps the database inside Node's built-in SQLite and hides that
 * choice behind Drizzle, so a PostgreSQL driver can replace it later.
 */
export function createSqliteDatabase(databasePath: string) {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });

  const sqlite = new DatabaseSync(databasePath, {
    enableForeignKeyConstraints: true,
  });
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec("PRAGMA journal_mode = WAL");

  const db = drizzle(
    async (sql, params, method) => execute(sqlite, sql, params, method),
    { schema },
  );

  return { db, sqlite };
}

type SqliteMethod = "run" | "all" | "values" | "get";

async function execute(
  sqlite: DatabaseSync,
  sql: string,
  params: SQLInputValue[],
  method: SqliteMethod,
): Promise<{ rows: unknown[] }> {
  const statement = sqlite.prepare(sql);
  statement.setReturnArrays(true);
  const bound = params ?? [];

  if (method === "run") {
    statement.run(...bound);
    return { rows: [] };
  }

  if (method === "get") {
    const row = statement.get(...bound) as unknown;
    return { rows: row as unknown[] };
  }

  return { rows: statement.all(...bound) as unknown as unknown[][] };
}

export function foreignKeysEnabled(sqlite: DatabaseSync): boolean {
  const row = sqlite.prepare("PRAGMA foreign_keys").get() as { foreign_keys: number } | undefined;
  return row?.foreign_keys === 1;
}

export type AppDatabase = ReturnType<typeof createSqliteDatabase>["db"];

export function pingDatabase(sqlite: DatabaseSync): void {
  const row = sqlite.prepare("SELECT 1 AS ok").get() as { ok: number } | undefined;
  if (row?.ok !== 1) {
    throw new Error("Database ping failed");
  }
  if (!foreignKeysEnabled(sqlite)) {
    throw new Error("SQLite foreign keys are disabled");
  }
}
