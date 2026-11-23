import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export function seedVolumeFromSnapshot(options: {
  databasePath: string;
  storagePath: string;
  snapshotDatabasePath: string;
  snapshotStoragePath: string;
}): boolean {
  const databasePath = path.resolve(options.databasePath);
  const snapshotDatabasePath = path.resolve(options.snapshotDatabasePath);
  if (databasePath === snapshotDatabasePath || fs.existsSync(databasePath) || !fs.existsSync(snapshotDatabasePath)) {
    return false;
  }

  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const source = new DatabaseSync(snapshotDatabasePath, { readOnly: true });
  try {
    source.exec("VACUUM INTO '" + databasePath.replaceAll("'", "''") + "'");
  } finally {
    source.close();
  }

  if (fs.existsSync(options.snapshotStoragePath)) {
    fs.cpSync(options.snapshotStoragePath, options.storagePath, { recursive: true });
  }
  return true;
}
