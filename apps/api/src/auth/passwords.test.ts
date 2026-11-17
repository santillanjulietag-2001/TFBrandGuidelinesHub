import assert from "node:assert/strict";
import test from "node:test";
import { hashPassword, sessionCookie, verifyPassword } from "./passwords.ts";

test("passwords are stored as Argon2id hashes", async () => {
  const password = "sample-password";
  const passwordHash = await hashPassword(password);

  assert.equal(passwordHash.startsWith("$argon2id$"), true);
  assert.equal(passwordHash.includes(password), false);
  assert.equal(await verifyPassword(password, passwordHash), true);
  assert.equal(await verifyPassword("wrong-password", passwordHash), false);
});

test("local session cookies omit Secure unless HTTPS is required", () => {
  const local = sessionCookie("token", false);
  const secure = sessionCookie("token", true);

  assert.equal(local.includes("HttpOnly"), true);
  assert.equal(local.includes("Secure"), false);
  assert.equal(secure.includes("Secure"), true);
});
