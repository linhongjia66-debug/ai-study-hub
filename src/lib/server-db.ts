import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Pool } from "pg";
import { createInitialWorkspace } from "@/lib/seed-data";
import {
  generateInviteCode,
  hashPasswordAsync,
  verifyPasswordAsync,
} from "@/lib/server-auth";
import {
  DEFAULT_SETTINGS,
  type AuthUser,
  type BoundPeer,
  type StudyWorkspaceData,
  type UserRole,
} from "@/types/study";

export type ServerDbDriver = "d1" | "postgres" | "local-file";

interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<{ success?: boolean }>;
}

interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = unknown>(statements: D1PreparedStatementLike[]): Promise<T[]>;
}

interface StoredUserRow {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  passwordHash: string;
  inviteCode: string;
  createdAt: string;
}

interface StoredBindingRow {
  teacherId: string;
  studentId: string;
  boundAt: string;
}

interface LocalDbFile {
  users: StoredUserRow[];
  bindings: StoredBindingRow[];
  workspaces: Record<string, { payload: StudyWorkspaceData; updatedAt: string }>;
}

const g = globalThis as unknown as {
  __studyHubPgPool?: Pool;
  __studyHubPgReady?: Promise<void>;
  __studyHubLocalQueue?: Promise<unknown>;
  __studyHubD1Ready?: WeakSet<object>;
};

export function getDbDriver(): ServerDbDriver {
  return process.env.DATABASE_URL?.trim() ? "postgres" : "local-file";
}

async function getD1Database(): Promise<D1DatabaseLike | null> {
  try {
    const mod = await import("@opennextjs/cloudflare");
    const ctx = await mod.getCloudflareContext({ async: true });
    const env = ctx?.env as unknown as { DB?: D1DatabaseLike } | undefined;
    if (!env?.DB) return null;
    if (!g.__studyHubD1Ready) {
      g.__studyHubD1Ready = new WeakSet<object>();
    }
    if (!g.__studyHubD1Ready.has(env.DB)) {
      await env.DB.batch([
        env.DB.prepare(
          `CREATE TABLE IF NOT EXISTS app_users (
            id TEXT PRIMARY KEY,
            username TEXT UNIQUE NOT NULL,
            display_name TEXT NOT NULL,
            role TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            invite_code TEXT UNIQUE NOT NULL,
            created_at TEXT NOT NULL
          )`
        ),
        env.DB.prepare(
          `CREATE TABLE IF NOT EXISTS teacher_student_bindings (
            teacher_id TEXT NOT NULL,
            student_id TEXT NOT NULL,
            bound_at TEXT NOT NULL,
            PRIMARY KEY (teacher_id, student_id)
          )`
        ),
        env.DB.prepare(
          `CREATE TABLE IF NOT EXISTS student_workspaces (
            student_id TEXT PRIMARY KEY,
            payload_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )`
        ),
      ]);
      g.__studyHubD1Ready.add(env.DB);
    }
    return env.DB;
  } catch {
    return null;
  }
}

export async function getDbDriverAsync(): Promise<ServerDbDriver> {
  const d1 = await getD1Database();
  if (d1) return "d1";
  return getDbDriver();
}

function getLocalDbPath(): string {
  const preferred = path.join(process.cwd(), ".data", "study-hub-db.json");
  try {
    fs.mkdirSync(path.dirname(preferred), { recursive: true });
    return preferred;
  } catch {
    const fallback = path.join(os.tmpdir(), "ai-study-hub-db.json");
    fs.mkdirSync(path.dirname(fallback), { recursive: true });
    return fallback;
  }
}

function readLocalDb(): LocalDbFile {
  const filePath = getLocalDbPath();
  if (!fs.existsSync(filePath)) {
    return { users: [], bindings: [], workspaces: {} };
  }
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<LocalDbFile>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      bindings: Array.isArray(parsed.bindings) ? parsed.bindings : [],
      workspaces:
        parsed.workspaces && typeof parsed.workspaces === "object"
          ? parsed.workspaces
          : {},
    };
  } catch {
    return { users: [], bindings: [], workspaces: {} };
  }
}

function writeLocalDb(db: LocalDbFile): void {
  const filePath = getLocalDbPath();
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(tmpPath, filePath);
}

function withLocalWriteLock<T>(fn: (db: LocalDbFile) => T): Promise<T> {
  const prev = g.__studyHubLocalQueue || Promise.resolve();
  const run = prev.then(() => {
    const db = readLocalDb();
    const res = fn(db);
    writeLocalDb(db);
    return res;
  });
  g.__studyHubLocalQueue = run.catch(() => {});
  return run;
}

async function getPgPool(): Promise<Pool> {
  if (!g.__studyHubPgPool) {
    const { Pool: PgPool } = await import("pg");
    const conn = process.env.DATABASE_URL!.trim();
    const needSsl = !/localhost|127\.0\.0\.1/i.test(conn);
    g.__studyHubPgPool = new PgPool({
      connectionString: conn,
      ssl: needSsl ? { rejectUnauthorized: false } : undefined,
      max: 6,
    });
  }
  if (!g.__studyHubPgReady) {
    g.__studyHubPgReady = (async () => {
      const pool = g.__studyHubPgPool!;
      await pool.query(`
        CREATE TABLE IF NOT EXISTS app_users (
          id TEXT PRIMARY KEY,
          username TEXT UNIQUE NOT NULL,
          display_name TEXT NOT NULL,
          role TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          invite_code TEXT UNIQUE NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS teacher_student_bindings (
          teacher_id TEXT NOT NULL,
          student_id TEXT NOT NULL,
          bound_at TEXT NOT NULL,
          PRIMARY KEY (teacher_id, student_id)
        );
        CREATE TABLE IF NOT EXISTS student_workspaces (
          student_id TEXT PRIMARY KEY,
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
    })();
  }
  await g.__studyHubPgReady;
  return g.__studyHubPgPool;
}

function toAuthUser(row: StoredUserRow): AuthUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
    inviteCode: row.inviteCode,
    createdAt: row.createdAt,
  };
}

function sanitizeWorkspaceForCloud(ws: StudyWorkspaceData): StudyWorkspaceData {
  const cleaned: StudyWorkspaceData = {
    mistakes: Array.isArray(ws.mistakes) ? ws.mistakes : [],
    practices: Array.isArray(ws.practices) ? ws.practices : [],
    threads: Array.isArray(ws.threads) ? ws.threads : [],
    scanHistory: Array.isArray(ws.scanHistory) ? ws.scanHistory.slice(0, 60) : [],
    settings: {
      ...DEFAULT_SETTINGS,
      ...(ws.settings || {}),
      // 严禁把任何 API Key 存进服务器数据库
      apiKey: "",
    },
  };

  // Cloudflare D1 单行上限约 1 MB，若序列化体积超过 820 KB，优先剥离旧记录中的 base64 图片以保住全部文字解析
  const MAX_CLOUD_BYTES = 820 * 1024;
  if (JSON.stringify(cleaned).length > MAX_CLOUD_BYTES) {
    cleaned.scanHistory = (cleaned.scanHistory || []).map((h, idx) =>
      idx >= 6 ? { ...h, thumbnailDataUrl: undefined } : h
    );
  }
  if (JSON.stringify(cleaned).length > MAX_CLOUD_BYTES) {
    cleaned.threads = cleaned.threads.map((t, tIdx) => ({
      ...t,
      messages: t.messages.map((m, mIdx) =>
        tIdx >= 2 || mIdx < t.messages.length - 4 ? { ...m, imageDataUrl: undefined } : m
      ),
    }));
  }
  if (JSON.stringify(cleaned).length > MAX_CLOUD_BYTES) {
    cleaned.mistakes = cleaned.mistakes.map((m, idx) =>
      idx >= 8 ? { ...m, sourceImageDataUrl: undefined } : m
    );
  }
  return cleaned;
}

export async function registerUser(input: {
  username: string;
  displayName: string;
  password: string;
  role: UserRole;
}): Promise<AuthUser> {
  const username = input.username.trim().toLowerCase();
  const displayName = input.displayName.trim() || username;
  if (username.length < 2 || username.length > 32) {
    throw new Error("账号长度需在 2～32 个字符之间");
  }
  if (!/^[a-z0-9_.\-\u4e00-\u9fa5]+$/i.test(username)) {
    throw new Error("账号仅支持字母、数字、下划线、点或中文");
  }
  if (input.password.length < 4 || input.password.length > 64) {
    throw new Error("密码长度需在 4～64 位之间");
  }

  const nowIso = new Date().toISOString();
  const id = `u-${crypto.randomUUID()}`;
  const passwordHash = await hashPasswordAsync(input.password);
  let inviteCode = generateInviteCode(input.role);

  const d1 = await getD1Database();
  if (d1) {
    const existing = await d1
      .prepare(`SELECT id FROM app_users WHERE username = ?`)
      .bind(username)
      .first<{ id: string }>();
    if (existing) {
      throw new Error("该账号已被注册，请直接登录或换一个账号名");
    }
    for (let attempt = 0; attempt < 5; attempt++) {
      const dup = await d1
        .prepare(`SELECT id FROM app_users WHERE invite_code = ?`)
        .bind(inviteCode)
        .first<{ id: string }>();
      if (!dup) break;
      inviteCode = generateInviteCode(input.role);
    }
    await d1
      .prepare(
        `INSERT INTO app_users (id, username, display_name, role, password_hash, invite_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, username, displayName, input.role, passwordHash, inviteCode, nowIso)
      .run();
    if (input.role === "student") {
      const initial = sanitizeWorkspaceForCloud(createInitialWorkspace());
      await d1
        .prepare(
          `INSERT INTO student_workspaces (student_id, payload_json, updated_at)
           VALUES (?, ?, ?) ON CONFLICT (student_id) DO NOTHING`
        )
        .bind(id, JSON.stringify(initial), nowIso)
        .run();
    }
    return { id, username, displayName, role: input.role, inviteCode, createdAt: nowIso };
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const existing = await pool.query(`SELECT id FROM app_users WHERE username = $1`, [username]);
    if (existing.rowCount && existing.rowCount > 0) {
      throw new Error("该账号已被注册，请直接登录或换一个账号名");
    }
    await pool.query(
      `INSERT INTO app_users (id, username, display_name, role, password_hash, invite_code, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, username, displayName, input.role, passwordHash, inviteCode, nowIso]
    );
    if (input.role === "student") {
      const initial = sanitizeWorkspaceForCloud(createInitialWorkspace());
      await pool.query(
        `INSERT INTO student_workspaces (student_id, payload_json, updated_at)
         VALUES ($1, $2, $3) ON CONFLICT (student_id) DO NOTHING`,
        [id, JSON.stringify(initial), nowIso]
      );
    }
    return { id, username, displayName, role: input.role, inviteCode, createdAt: nowIso };
  }

  return withLocalWriteLock((db) => {
    if (db.users.some((u) => u.username === username)) {
      throw new Error("该账号已被注册，请直接登录或换一个账号名");
    }
    let code = inviteCode;
    while (db.users.some((u) => u.inviteCode === code)) {
      code = generateInviteCode(input.role);
    }
    const row: StoredUserRow = {
      id,
      username,
      displayName,
      role: input.role,
      passwordHash,
      inviteCode: code,
      createdAt: nowIso,
    };
    db.users.push(row);
    if (input.role === "student") {
      db.workspaces[id] = {
        payload: sanitizeWorkspaceForCloud(createInitialWorkspace()),
        updatedAt: nowIso,
      };
    }
    return toAuthUser(row);
  });
}

export async function authenticateUser(input: {
  username: string;
  password: string;
  expectedRole?: UserRole;
}): Promise<AuthUser> {
  const username = input.username.trim().toLowerCase();
  let found: StoredUserRow | undefined;

  const d1 = await getD1Database();
  if (d1) {
    const r = await d1
      .prepare(
        `SELECT id, username, display_name, role, password_hash, invite_code, created_at
         FROM app_users WHERE username = ?`
      )
      .bind(username)
      .first<Record<string, string>>();
    if (r) {
      found = {
        id: r.id,
        username: r.username,
        displayName: r.display_name,
        role: r.role as UserRole,
        passwordHash: r.password_hash,
        inviteCode: r.invite_code,
        createdAt: r.created_at,
      };
    }
  } else if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const res = await pool.query(
      `SELECT id, username, display_name, role, password_hash, invite_code, created_at
       FROM app_users WHERE username = $1`,
      [username]
    );
    if (res.rows[0]) {
      const r = res.rows[0] as Record<string, string>;
      found = {
        id: r.id,
        username: r.username,
        displayName: r.display_name,
        role: r.role as UserRole,
        passwordHash: r.password_hash,
        inviteCode: r.invite_code,
        createdAt: r.created_at,
      };
    }
  } else {
    const db = readLocalDb();
    found = db.users.find((u) => u.username === username);
  }

  if (!found || !(await verifyPasswordAsync(input.password, found.passwordHash))) {
    throw new Error("账号或密码错误");
  }
  if (input.expectedRole && found.role !== input.expectedRole) {
    throw new Error(
      found.role === "student"
        ? "该账号为「学生账号」，请前往学生端登录，或注册教师账号。"
        : "该账号为「教师账号」，请前往 /teacher 教师端登录。"
    );
  }
  return toAuthUser(found);
}

export async function getUserById(userId: string): Promise<AuthUser | null> {
  const d1 = await getD1Database();
  if (d1) {
    const r = await d1
      .prepare(
        `SELECT id, username, display_name, role, password_hash, invite_code, created_at
         FROM app_users WHERE id = ?`
      )
      .bind(userId)
      .first<Record<string, string>>();
    if (!r) return null;
    return {
      id: r.id,
      username: r.username,
      displayName: r.display_name,
      role: r.role as UserRole,
      inviteCode: r.invite_code,
      createdAt: r.created_at,
    };
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const res = await pool.query(
      `SELECT id, username, display_name, role, password_hash, invite_code, created_at
       FROM app_users WHERE id = $1`,
      [userId]
    );
    const r = res.rows[0] as Record<string, string> | undefined;
    if (!r) return null;
    return {
      id: r.id,
      username: r.username,
      displayName: r.display_name,
      role: r.role as UserRole,
      inviteCode: r.invite_code,
      createdAt: r.created_at,
    };
  }
  const db = readLocalDb();
  const u = db.users.find((x) => x.id === userId);
  return u ? toAuthUser(u) : null;
}

export async function resetUserInviteCode(userId: string): Promise<string> {
  const user = await getUserById(userId);
  if (!user) throw new Error("用户不存在");
  let nextCode = generateInviteCode(user.role);

  const d1 = await getD1Database();
  if (d1) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const dup = await d1
        .prepare(`SELECT id FROM app_users WHERE invite_code = ?`)
        .bind(nextCode)
        .first<{ id: string }>();
      if (!dup) break;
      nextCode = generateInviteCode(user.role);
    }
    await d1
      .prepare(`UPDATE app_users SET invite_code = ? WHERE id = ?`)
      .bind(nextCode, userId)
      .run();
    return nextCode;
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    await pool.query(`UPDATE app_users SET invite_code = $1 WHERE id = $2`, [nextCode, userId]);
    return nextCode;
  }

  return withLocalWriteLock((db) => {
    const target = db.users.find((u) => u.id === userId);
    if (!target) throw new Error("用户不存在");
    let code = nextCode;
    while (db.users.some((u) => u.inviteCode === code)) {
      code = generateInviteCode(target.role);
    }
    target.inviteCode = code;
    return code;
  });
}

export async function bindByInviteCode(
  actorUserId: string,
  rawInviteCode: string
): Promise<BoundPeer> {
  const code = rawInviteCode.trim().toUpperCase();
  if (!code) throw new Error("请输入对方的邀请码");

  const actor = await getUserById(actorUserId);
  if (!actor) throw new Error("登录状态已过期，请重新登录");

  const d1 = await getD1Database();
  if (d1) {
    const target = await d1
      .prepare(
        `SELECT id, username, display_name, role FROM app_users WHERE UPPER(invite_code) = ?`
      )
      .bind(code)
      .first<{ id: string; username: string; display_name: string; role: UserRole }>();
    if (!target) throw new Error("未找到该邀请码对应的用户，请核对后重试");
    if (target.id === actor.id) throw new Error("不能绑定自己");
    if (target.role === actor.role) {
      throw new Error(
        actor.role === "student"
          ? "这是另一位同学的邀请码，学生需输入老师的邀请码（T-开头）"
          : "这是另一位老师的邀请码，老师需输入学生的邀请码（S-开头）"
      );
    }
    const teacherId = actor.role === "teacher" ? actor.id : target.id;
    const studentId = actor.role === "student" ? actor.id : target.id;
    const nowIso = new Date().toISOString();
    await d1
      .prepare(
        `INSERT INTO teacher_student_bindings (teacher_id, student_id, bound_at)
         VALUES (?, ?, ?) ON CONFLICT (teacher_id, student_id) DO NOTHING`
      )
      .bind(teacherId, studentId, nowIso)
      .run();
    return {
      id: target.id,
      username: target.username,
      displayName: target.display_name,
      role: target.role,
      boundAt: nowIso,
    };
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const res = await pool.query(
      `SELECT id, username, display_name, role FROM app_users WHERE UPPER(invite_code) = $1`,
      [code]
    );
    const target = res.rows[0] as
      | { id: string; username: string; display_name: string; role: UserRole }
      | undefined;
    if (!target) throw new Error("未找到该邀请码对应的用户，请核对后重试");
    if (target.id === actor.id) throw new Error("不能绑定自己");
    if (target.role === actor.role) {
      throw new Error(
        actor.role === "student"
          ? "这是另一位同学的邀请码，学生需输入老师的邀请码（T-开头）"
          : "这是另一位老师的邀请码，老师需输入学生的邀请码（S-开头）"
      );
    }
    const teacherId = actor.role === "teacher" ? actor.id : target.id;
    const studentId = actor.role === "student" ? actor.id : target.id;
    const nowIso = new Date().toISOString();
    await pool.query(
      `INSERT INTO teacher_student_bindings (teacher_id, student_id, bound_at)
       VALUES ($1, $2, $3) ON CONFLICT (teacher_id, student_id) DO NOTHING`,
      [teacherId, studentId, nowIso]
    );
    return {
      id: target.id,
      username: target.username,
      displayName: target.display_name,
      role: target.role,
      boundAt: nowIso,
    };
  }

  return withLocalWriteLock((db) => {
    const target = db.users.find((u) => u.inviteCode.toUpperCase() === code);
    if (!target) throw new Error("未找到该邀请码对应的用户，请核对后重试");
    if (target.id === actor.id) throw new Error("不能绑定自己");
    if (target.role === actor.role) {
      throw new Error(
        actor.role === "student"
          ? "这是另一位同学的邀请码，学生需输入老师的邀请码（T-开头）"
          : "这是另一位老师的邀请码，老师需输入学生的邀请码（S-开头）"
      );
    }
    const teacherId = actor.role === "teacher" ? actor.id : target.id;
    const studentId = actor.role === "student" ? actor.id : target.id;
    const nowIso = new Date().toISOString();
    if (!db.bindings.some((b) => b.teacherId === teacherId && b.studentId === studentId)) {
      db.bindings.push({ teacherId, studentId, boundAt: nowIso });
    }
    return {
      id: target.id,
      username: target.username,
      displayName: target.displayName,
      role: target.role,
      boundAt: nowIso,
    };
  });
}

export async function unbindPair(actorUserId: string, peerUserId: string): Promise<void> {
  const actor = await getUserById(actorUserId);
  if (!actor) throw new Error("未登录");
  const teacherId = actor.role === "teacher" ? actor.id : peerUserId;
  const studentId = actor.role === "student" ? actor.id : peerUserId;

  const d1 = await getD1Database();
  if (d1) {
    await d1
      .prepare(`DELETE FROM teacher_student_bindings WHERE teacher_id = ? AND student_id = ?`)
      .bind(teacherId, studentId)
      .run();
    return;
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    await pool.query(
      `DELETE FROM teacher_student_bindings WHERE teacher_id = $1 AND student_id = $2`,
      [teacherId, studentId]
    );
    return;
  }

  await withLocalWriteLock((db) => {
    db.bindings = db.bindings.filter(
      (b) => !(b.teacherId === teacherId && b.studentId === studentId)
    );
  });
}

export async function listBoundPeers(userId: string, role: UserRole): Promise<BoundPeer[]> {
  const d1 = await getD1Database();
  if (d1) {
    if (role === "teacher") {
      const res = await d1
        .prepare(
          `SELECT u.id, u.username, u.display_name, u.role, b.bound_at, w.payload_json
           FROM teacher_student_bindings b
           JOIN app_users u ON u.id = b.student_id
           LEFT JOIN student_workspaces w ON w.student_id = u.id
           WHERE b.teacher_id = ?
           ORDER BY b.bound_at DESC`
        )
        .bind(userId)
        .all<Record<string, string>>();
      return (res.results ?? []).map((r) => {
        let mistakeCount = 0;
        let pendingReviewCount = 0;
        if (r.payload_json) {
          try {
            const ws = JSON.parse(r.payload_json) as StudyWorkspaceData;
            mistakeCount = ws.mistakes?.length || 0;
            pendingReviewCount = ws.mistakes?.filter((m) => !m.teacherReviewed).length || 0;
          } catch {
            // ignore
          }
        }
        return {
          id: r.id,
          username: r.username,
          displayName: r.display_name,
          role: r.role as UserRole,
          boundAt: r.bound_at,
          mistakeCount,
          pendingReviewCount,
        };
      });
    }

    const res = await d1
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.role, b.bound_at
         FROM teacher_student_bindings b
         JOIN app_users u ON u.id = b.teacher_id
         WHERE b.student_id = ?
         ORDER BY b.bound_at DESC`
      )
      .bind(userId)
      .all<Record<string, string>>();
    return (res.results ?? []).map((r) => ({
      id: r.id,
      username: r.username,
      displayName: r.display_name,
      role: r.role as UserRole,
      boundAt: r.bound_at,
    }));
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    if (role === "teacher") {
      const res = await pool.query(
        `SELECT u.id, u.username, u.display_name, u.role, b.bound_at, w.payload_json
         FROM teacher_student_bindings b
         JOIN app_users u ON u.id = b.student_id
         LEFT JOIN student_workspaces w ON w.student_id = u.id
         WHERE b.teacher_id = $1
         ORDER BY b.bound_at DESC`,
        [userId]
      );
      return res.rows.map((r: Record<string, string>) => {
        let mistakeCount = 0;
        let pendingReviewCount = 0;
        if (r.payload_json) {
          try {
            const ws = JSON.parse(r.payload_json) as StudyWorkspaceData;
            mistakeCount = ws.mistakes?.length || 0;
            pendingReviewCount = ws.mistakes?.filter((m) => !m.teacherReviewed).length || 0;
          } catch {
            // ignore
          }
        }
        return {
          id: r.id,
          username: r.username,
          displayName: r.display_name,
          role: r.role as UserRole,
          boundAt: r.bound_at,
          mistakeCount,
          pendingReviewCount,
        };
      });
    }

    const res = await pool.query(
      `SELECT u.id, u.username, u.display_name, u.role, b.bound_at
       FROM teacher_student_bindings b
       JOIN app_users u ON u.id = b.teacher_id
       WHERE b.student_id = $1
       ORDER BY b.bound_at DESC`,
      [userId]
    );
    return res.rows.map((r: Record<string, string>) => ({
      id: r.id,
      username: r.username,
      displayName: r.display_name,
      role: r.role as UserRole,
      boundAt: r.bound_at,
    }));
  }

  const db = readLocalDb();
  if (role === "teacher") {
    return db.bindings
      .filter((b) => b.teacherId === userId)
      .map((b): BoundPeer | null => {
        const stu = db.users.find((u) => u.id === b.studentId);
        if (!stu) return null;
        const ws = db.workspaces[stu.id]?.payload;
        return {
          id: stu.id,
          username: stu.username,
          displayName: stu.displayName,
          role: stu.role,
          boundAt: b.boundAt,
          mistakeCount: ws?.mistakes.length ?? 0,
          pendingReviewCount: ws?.mistakes.filter((m) => !m.teacherReviewed).length ?? 0,
        };
      })
      .filter((x): x is BoundPeer => x !== null);
  }

  return db.bindings
    .filter((b) => b.studentId === userId)
    .map((b): BoundPeer | null => {
      const teacher = db.users.find((u) => u.id === b.teacherId);
      if (!teacher) return null;
      return {
        id: teacher.id,
        username: teacher.username,
        displayName: teacher.displayName,
        role: teacher.role,
        boundAt: b.boundAt,
      };
    })
    .filter((x): x is BoundPeer => x !== null);
}

export async function assertTeacherBoundToStudent(
  teacherId: string,
  studentId: string
): Promise<boolean> {
  const d1 = await getD1Database();
  if (d1) {
    const row = await d1
      .prepare(
        `SELECT 1 AS ok FROM teacher_student_bindings WHERE teacher_id = ? AND student_id = ?`
      )
      .bind(teacherId, studentId)
      .first<{ ok: number }>();
    return Boolean(row);
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const res = await pool.query(
      `SELECT 1 FROM teacher_student_bindings WHERE teacher_id = $1 AND student_id = $2`,
      [teacherId, studentId]
    );
    return !!res.rowCount && res.rowCount > 0;
  }
  const db = readLocalDb();
  return db.bindings.some((b) => b.teacherId === teacherId && b.studentId === studentId);
}

export async function getCloudWorkspace(studentId: string): Promise<StudyWorkspaceData> {
  const d1 = await getD1Database();
  if (d1) {
    const row = await d1
      .prepare(`SELECT payload_json FROM student_workspaces WHERE student_id = ?`)
      .bind(studentId)
      .first<{ payload_json?: string }>();
    if (row?.payload_json) {
      return sanitizeWorkspaceForCloud(JSON.parse(row.payload_json) as StudyWorkspaceData);
    }
    const fresh = sanitizeWorkspaceForCloud(createInitialWorkspace());
    await d1
      .prepare(
        `INSERT INTO student_workspaces (student_id, payload_json, updated_at)
         VALUES (?, ?, ?) ON CONFLICT (student_id) DO NOTHING`
      )
      .bind(studentId, JSON.stringify(fresh), new Date().toISOString())
      .run();
    return fresh;
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const res = await pool.query(
      `SELECT payload_json FROM student_workspaces WHERE student_id = $1`,
      [studentId]
    );
    const row = res.rows[0] as { payload_json?: string } | undefined;
    if (row?.payload_json) {
      return sanitizeWorkspaceForCloud(JSON.parse(row.payload_json) as StudyWorkspaceData);
    }
    const fresh = sanitizeWorkspaceForCloud(createInitialWorkspace());
    await pool.query(
      `INSERT INTO student_workspaces (student_id, payload_json, updated_at)
       VALUES ($1, $2, $3) ON CONFLICT (student_id) DO NOTHING`,
      [studentId, JSON.stringify(fresh), new Date().toISOString()]
    );
    return fresh;
  }

  const db = readLocalDb();
  const existing = db.workspaces[studentId]?.payload;
  if (existing) return sanitizeWorkspaceForCloud(existing);

  return withLocalWriteLock((d) => {
    const fresh = sanitizeWorkspaceForCloud(createInitialWorkspace());
    d.workspaces[studentId] = { payload: fresh, updatedAt: new Date().toISOString() };
    return fresh;
  });
}

export async function saveCloudWorkspace(
  studentId: string,
  workspace: StudyWorkspaceData,
  teacherPartialUpdate?: boolean
): Promise<StudyWorkspaceData> {
  const sanitized = sanitizeWorkspaceForCloud(workspace);
  const nowIso = new Date().toISOString();

  const d1 = await getD1Database();
  if (d1) {
    let finalPayload = sanitized;
    if (teacherPartialUpdate) {
      const cur = await getCloudWorkspace(studentId);
      finalPayload = {
        ...cur,
        mistakes: sanitized.mistakes,
        practices: sanitized.practices,
      };
    }
    await d1
      .prepare(
        `INSERT INTO student_workspaces (student_id, payload_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT (student_id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at`
      )
      .bind(studentId, JSON.stringify(finalPayload), nowIso)
      .run();
    return finalPayload;
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    let finalPayload = sanitized;
    if (teacherPartialUpdate) {
      const cur = await getCloudWorkspace(studentId);
      finalPayload = {
        ...cur,
        mistakes: sanitized.mistakes,
        practices: sanitized.practices,
      };
    }
    await pool.query(
      `INSERT INTO student_workspaces (student_id, payload_json, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (student_id) DO UPDATE SET payload_json = $2, updated_at = $3`,
      [studentId, JSON.stringify(finalPayload), nowIso]
    );
    return finalPayload;
  }

  return withLocalWriteLock((db) => {
    let finalPayload = sanitized;
    if (teacherPartialUpdate && db.workspaces[studentId]?.payload) {
      const cur = db.workspaces[studentId].payload;
      finalPayload = {
        ...cur,
        mistakes: sanitized.mistakes,
        practices: sanitized.practices,
      };
    }
    db.workspaces[studentId] = { payload: finalPayload, updatedAt: nowIso };
    return finalPayload;
  });
}
