import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { seedVolumeFromSnapshot } from "./seed-volume.ts";

test("the first boot copies the library and later boots keep the disk", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-seed-"));
  const snapshot = path.join(directory, "snapshot");
  const volume = path.join(directory, "volume");
  fs.mkdirSync(path.join(snapshot, "storage", "objects"), { recursive: true });
  fs.writeFileSync(path.join(snapshot, "storage", "objects", "logo.txt"), "fork");

  const source = new DatabaseSync(path.join(snapshot, "hub.sqlite"));
  source.exec("CREATE TABLE notes (body TEXT)");
  source.exec("INSERT INTO notes VALUES ('kept')");
  source.close();

  const databasePath = path.join(volume, "hub.sqlite");
  const storagePath = path.join(volume, "storage");
  const options = {
    databasePath,
    storagePath,
    snapshotDatabasePath: path.join(snapshot, "hub.sqlite"),
    snapshotStoragePath: path.join(snapshot, "storage"),
  };

  assert.equal(seedVolumeFromSnapshot(options), true);
  const copied = new DatabaseSync(databasePath, { readOnly: true });
  const row = copied.prepare("SELECT body FROM notes").get() as { body: string };
  copied.close();
  assert.equal(row.body, "kept");
  assert.equal(fs.readFileSync(path.join(storagePath, "objects", "logo.txt"), "utf8"), "fork");

  fs.writeFileSync(path.join(storagePath, "objects", "logo.txt"), "edited");
  assert.equal(seedVolumeFromSnapshot(options), false);
  assert.equal(fs.readFileSync(path.join(storagePath, "objects", "logo.txt"), "utf8"), "edited");
});
