import assert from "node:assert/strict";
import test from "node:test";
import { extendedHubPath } from "./hub-access.ts";

test("someone who already has access opens the brand hub", () => {
  assert.equal(extendedHubPath("share-token", true), "/library");
});

test("someone without access stays on the request form", () => {
  assert.equal(extendedHubPath("share-token", false), "/share/share-token/request");
});
