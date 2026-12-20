import assert from "node:assert/strict";
import fs from "node:fs";
import module from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

const rootDir = process.cwd();

// 允许 Node 原生测试直接解析项目 @/ 别名与省略的 .ts 后缀，不污染源码风格
module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const target = path.join(rootDir, "src", `${specifier.slice(2)}.ts`);
      return { url: pathToFileURL(target).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const tmpDbPath = path.join(
  os.tmpdir(),
  `study-hub-admission-test-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.json`
);
process.env.STUDY_HUB_LOCAL_DB_PATH = tmpDbPath;
delete process.env.DATABASE_URL;

const serverDb = await import("../src/lib/server-db.ts");

test.after(() => {
  try {
    if (fs.existsSync(tmpDbPath)) fs.unlinkSync(tmpDbPath);
  } catch {
    // ignore cleanup errors
  }
});

test("teacher direct student creation activates and binds student immediately, and supports disable/reset", async () => {
  const teacher = await serverDb.registerUser({
    username: "tch_direct_01",
    displayName: "王老师",
    password: "teacher-pass",
    role: "teacher",
  });

  const { user: student, peer } = await serverDb.createStudentByTeacher({
    teacherId: teacher.id,
    username: "stu_direct_01",
    displayName: "李明",
    password: "init-1234",
  });

  assert.equal(student.role, "student");
  assert.equal(student.status, "active");
  assert.equal(peer.username, "stu_direct_01");

  // 学生拿老师创建的账密可立即登录
  const authed = await serverDb.authenticateUser({
    username: "stu_direct_01",
    password: "init-1234",
    expectedRole: "student",
  });
  assert.equal(authed.id, student.id);

  // 绑定关系已自动生效
  const bound = await serverDb.assertTeacherBoundToStudent(teacher.id, student.id);
  assert.equal(bound, true);

  // 教师停用该学生后，登录被拦截
  await serverDb.updateBoundStudentAccount({
    teacherId: teacher.id,
    studentId: student.id,
    status: "disabled",
  });
  await assert.rejects(
    () =>
      serverDb.authenticateUser({
        username: "stu_direct_01",
        password: "init-1234",
        expectedRole: "student",
      }),
    /暂停使用/
  );

  // 教师恢复账号并重置密码后，旧密码失效、新密码可登录
  await serverDb.updateBoundStudentAccount({
    teacherId: teacher.id,
    studentId: student.id,
    status: "active",
    newPassword: "new-pass-888",
  });
  await assert.rejects(
    () =>
      serverDb.authenticateUser({
        username: "stu_direct_01",
        password: "init-1234",
        expectedRole: "student",
      }),
    /账号或密码错误/
  );
  const reauthed = await serverDb.authenticateUser({
    username: "stu_direct_01",
    password: "new-pass-888",
    expectedRole: "student",
  });
  assert.equal(reauthed.id, student.id);
});

test("pending student application is blocked until approved by teacher, and rejected stays blocked", async () => {
  const teacher = await serverDb.registerUser({
    username: "tch_approve_01",
    displayName: "赵老师",
    password: "teacher-pass",
    role: "teacher",
  });

  const stuApprove = await serverDb.registerUser({
    username: "stu_pending_ok",
    displayName: "陈同学",
    password: "pass-ok",
    role: "student",
    status: "pending",
    pendingTeacherId: teacher.id,
  });

  const stuReject = await serverDb.registerUser({
    username: "stu_pending_no",
    displayName: "陌生人",
    password: "pass-no",
    role: "student",
    status: "pending",
    pendingTeacherId: teacher.id,
  });

  // 审批前不可登录
  await assert.rejects(
    () =>
      serverDb.authenticateUser({
        username: "stu_pending_ok",
        password: "pass-ok",
        expectedRole: "student",
      }),
    /等待老师确认/
  );

  const pendingList = await serverDb.listPendingStudentsForTeacher(teacher.id);
  assert.equal(pendingList.length, 2);

  // 教师通过 stuApprove，拒绝 stuReject
  await serverDb.reviewPendingStudent({
    teacherId: teacher.id,
    studentId: stuApprove.id,
    decision: "approve",
  });
  await serverDb.reviewPendingStudent({
    teacherId: teacher.id,
    studentId: stuReject.id,
    decision: "reject",
  });

  const remaining = await serverDb.listPendingStudentsForTeacher(teacher.id);
  assert.equal(remaining.length, 0);

  // 通过的学生可立即登录且已完成绑定
  const authed = await serverDb.authenticateUser({
    username: "stu_pending_ok",
    password: "pass-ok",
    expectedRole: "student",
  });
  assert.equal(authed.id, stuApprove.id);
  assert.equal(await serverDb.assertTeacherBoundToStudent(teacher.id, stuApprove.id), true);

  // 被拒绝的申请无法登录
  await assert.rejects(
    () =>
      serverDb.authenticateUser({
        username: "stu_pending_no",
        password: "pass-no",
        expectedRole: "student",
      }),
    /未获通过/
  );
});
