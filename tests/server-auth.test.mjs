import assert from "node:assert/strict";
import test from "node:test";
import {
  generateInviteCode,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "../src/lib/server-auth.ts";

test("password hashing & verification works and rejects wrong passwords", () => {
  const hash = hashPassword("pass1234");
  assert.ok(hash.includes(":"));
  assert.equal(verifyPassword("pass1234", hash), true);
  assert.equal(verifyPassword("wrong", hash), false);
});

test("session token signing & verification validates signature and expiration", () => {
  const token = signSessionToken({ uid: "u-123", role: "teacher" });
  const verified = verifySessionToken(token);
  assert.ok(verified);
  assert.equal(verified.uid, "u-123");
  assert.equal(verified.role, "teacher");

  const tampered = token.slice(0, -2) + "xx";
  assert.equal(verifySessionToken(tampered), null);

  const expired = signSessionToken({
    uid: "u-123",
    role: "student",
    exp: Date.now() - 1000,
  });
  assert.equal(verifySessionToken(expired), null);
});

test("generateInviteCode uses role prefix and avoids ambiguous characters", () => {
  const sCode = generateInviteCode("student");
  const tCode = generateInviteCode("teacher");
  assert.match(sCode, /^S-[2-9A-HJ-NP-Z]{6}$/);
  assert.match(tCode, /^T-[2-9A-HJ-NP-Z]{6}$/);
});
