import assert from "node:assert/strict";
import test from "node:test";
import { readStoredZip, zipEntryName, zipStored } from "./archive.ts";

test("a stored zip keeps each file name and its bytes", () => {
  const zip = zipStored([
    { name: "Regular.otf", bytes: new TextEncoder().encode("otf-regular") },
    { name: "Black.otf", bytes: new TextEncoder().encode("otf-black") },
  ]);
  const entries = readStoredZip(zip);
  assert.deepEqual(entries.map((entry) => entry.name), ["Regular.otf", "Black.otf"]);
  assert.equal(new TextDecoder().decode(entries[0]?.bytes), "otf-regular");
  assert.equal(new TextDecoder().decode(entries[1]?.bytes), "otf-black");
});

test("duplicate file names in a zip get a suffix", () => {
  const used = new Set<string>();
  assert.equal(zipEntryName("Regular.otf", used), "Regular.otf");
  assert.equal(zipEntryName("regular.otf", used), "regular (2).otf");
});
