import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { LocalFileStorage } from "./local-file-storage.ts";

function temporaryStorage(): LocalFileStorage {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tfhub-storage-"));
  return new LocalFileStorage(root);
}

test("stores and returns the original bytes unchanged", async () => {
  const storage = temporaryStorage();
  const body = Uint8Array.from([0, 1, 255, 10, ...Buffer.from("sample-bytes")]);

  const stored = await storage.put({
    key: "objects/sample-object",
    body,
    contentType: "application/octet-stream",
  });
  const read = await storage.read("objects/sample-object");

  assert.equal(stored.size, body.byteLength);
  assert.equal(stored.checksumSha256.length, 64);
  assert.deepEqual(Array.from(read), Array.from(body));
});

test("streams a file to disk without changing the bytes", async () => {
  const storage = temporaryStorage();
  const chunks = [Uint8Array.from([0, 1, 255]), Uint8Array.from([10, 20, 30])];
  const stored = await storage.putStream({
    key: "objects/streamed",
    body: Readable.from(chunks),
    contentType: "application/octet-stream",
  });
  const read = await storage.read("objects/streamed");
  const expected = Uint8Array.from([0, 1, 255, 10, 20, 30]);

  assert.equal(stored.size, expected.byteLength);
  assert.equal(stored.checksumSha256, createHash("sha256").update(expected).digest("hex"));
  assert.deepEqual(Array.from(read), Array.from(expected));
});

test("rejects a second write to the same key", async () => {
  const storage = temporaryStorage();
  const body = Uint8Array.from([1, 2, 3]);
  await storage.put({ key: "objects/once", body, contentType: "application/octet-stream" });

  await assert.rejects(() =>
    storage.put({ key: "objects/once", body, contentType: "application/octet-stream" }),
  );
  assert.deepEqual(Array.from(await storage.read("objects/once")), [1, 2, 3]);
});

test("rejects keys that escape the storage directory", async () => {
  const storage = temporaryStorage();
  const body = Uint8Array.from([1]);

  await assert.rejects(() => storage.put({ key: "../outside", body, contentType: "application/octet-stream" }));
  await assert.rejects(() => storage.put({ key: "/tmp/outside", body, contentType: "application/octet-stream" }));
  await assert.rejects(() =>
    storage.put({ key: "objects/../../outside", body, contentType: "application/octet-stream" }),
  );
});
