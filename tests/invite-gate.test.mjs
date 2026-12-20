import assert from "node:assert/strict";
import test from "node:test";
import {
  matchesStaticInviteCode,
  parseInviteCodeList,
  resolveEnvInviteCodes,
  validateRegistrationInvite,
} from "../src/lib/invite-gate.ts";

test("parseInviteCodeList splits, normalizes, and deduplicates invite codes", () => {
  const list = parseInviteCodeList(" stu-2026a, STU-2026B;stu-2026a\n tch-001 ");
  assert.deepEqual(list, ["STU-2026A", "STU-2026B", "TCH-001"]);
  assert.deepEqual(parseInviteCodeList(""), []);
  assert.deepEqual(parseInviteCodeList(undefined), []);
});

test("matchesStaticInviteCode compares case-insensitively and rejects invalid codes", () => {
  const allowed = ["TCH-ALPHA", "TCH-BETA"];
  assert.equal(matchesStaticInviteCode("tch-alpha", allowed), true);
  assert.equal(matchesStaticInviteCode("  TCH-BETA ", allowed), true);
  assert.equal(matchesStaticInviteCode("TCH-GAMMA", allowed), false);
  assert.equal(matchesStaticInviteCode("", allowed), false);
  assert.equal(matchesStaticInviteCode("TCH-ALPHA", []), false);
});

test("resolveEnvInviteCodes merges Cloudflare env and process.env by role", () => {
  const codes = resolveEnvInviteCodes("teacher", {
    TEACHER_INVITE_CODES: "TCH-CF01, TCH-CF02",
  });
  assert.ok(codes.includes("TCH-CF01"));
  assert.ok(codes.includes("TCH-CF02"));
});

test("teacher registration strictly requires configured admin teacher invite code", async () => {
  const emptyRes = await validateRegistrationInvite("teacher", "", {
    allowedCodes: ["TCH-2026"],
  });
  assert.equal(emptyRes.ok, false);

  const unconfiguredRes = await validateRegistrationInvite("teacher", "TCH-2026", {
    allowedCodes: [],
  });
  assert.equal(unconfiguredRes.ok, false);

  // 即使提供已注册老师的 T- 码，教师端注册也不能放行
  const teacherCodeBypassAttempt = await validateRegistrationInvite(
    "teacher",
    "T-ABCDEF",
    {
      allowedCodes: ["TCH-2026"],
      teacherLookup: async () => ({ id: "t-1", displayName: "张老师" }),
    }
  );
  assert.equal(teacherCodeBypassAttempt.ok, false);

  const validRes = await validateRegistrationInvite("teacher", "tch-2026", {
    allowedCodes: ["TCH-2026"],
  });
  assert.deepEqual(validRes, {
    ok: true,
    source: "admin",
    normalizedCode: "TCH-2026",
  });
});

test("student registration accepts admin student code or existing teacher invite code", async () => {
  const adminOk = await validateRegistrationInvite("student", "stu-888", {
    allowedCodes: ["STU-888"],
  });
  assert.deepEqual(adminOk, {
    ok: true,
    source: "admin",
    normalizedCode: "STU-888",
  });

  const teacherOk = await validateRegistrationInvite("student", "t-ab23cd", {
    allowedCodes: [],
    teacherLookup: async (code) =>
      code === "T-AB23CD" ? { id: "teacher-01", displayName: "李老师" } : null,
  });
  assert.deepEqual(teacherOk, {
    ok: true,
    source: "teacher",
    normalizedCode: "T-AB23CD",
    teacherId: "teacher-01",
    teacherName: "李老师",
  });

  const invalidRes = await validateRegistrationInvite("student", "BAD-CODE", {
    allowedCodes: ["STU-888"],
    teacherLookup: async () => null,
  });
  assert.equal(invalidRes.ok, false);
});
