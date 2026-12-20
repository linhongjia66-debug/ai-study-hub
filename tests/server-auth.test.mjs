import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSessionCookieHeader,
  generateInviteCode,
  hashPassword,
  hashPasswordAsync,
  signSessionToken,
  verifyPassword,
  verifyPasswordAsync,
  verifySessionToken,
} from "../src/lib/server-auth.ts";

test("password hashing & verification works and rejects wrong passwords", () => {
  const hash = hashPassword("pass1234");
  assert.ok(hash.includes(":"));
  assert.equal(verifyPassword("pass1234", hash), true);
  assert.equal(verifyPassword("wrong", hash), false);
});

test("async PBKDF2 password hashing works and remains compatible with legacy scrypt", async () => {
  const hash = await hashPasswordAsync("pass1234");
  assert.ok(hash.startsWith("pbkdf2:"));
  assert.equal(await verifyPasswordAsync("pass1234", hash), true);
  assert.equal(await verifyPasswordAsync("wrong", hash), false);

  const legacy = hashPassword("legacy99");
  assert.equal(await verifyPasswordAsync("legacy99", legacy), true);
  assert.equal(await verifyPasswordAsync("wrong", legacy), false);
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

test("buildSessionCookieHeader adds Secure only for HTTPS requests", () => {
  const httpReq = new Request("http://172.20.10.3:3099/api/auth/login");
  const httpsReq = new Request("https://aistudyhub.dpdns.org/api/auth/login");
  const proxiedHttpsReq = new Request("http://internal/api/auth/login", {
    headers: { "x-forwarded-proto": "https" },
  });

  assert.equal(buildSessionCookieHeader("tok", httpReq).includes("; Secure"), false);
  assert.equal(buildSessionCookieHeader("tok", httpsReq).includes("; Secure"), true);
  assert.equal(buildSessionCookieHeader("tok", proxiedHttpsReq).includes("; Secure"), true);
});
