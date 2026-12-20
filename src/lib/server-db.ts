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
  type Difficulty,
  type EnglishGradeTrack,
  type ErrorType,
  type PendingStudentRequest,
  type QuestionBankItem,
  type StudyWorkspaceData,
  type Subject,
  type UserRole,
  type UserStatus,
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
  status?: UserStatus;
  pendingTeacherId?: string | null;
}

function normalizeUserStatus(raw?: string | null): UserStatus {
  if (raw === "pending" || raw === "rejected" || raw === "disabled") {
    return raw;
  }
  return "active";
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
  parentShareCodes?: Record<string, { code: string; updatedAt: string }>;
  questionBank?: QuestionBankItem[];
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
            created_at TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            pending_teacher_id TEXT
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
        env.DB.prepare(
          `CREATE TABLE IF NOT EXISTS parent_share_codes (
            student_id TEXT PRIMARY KEY,
            share_code TEXT UNIQUE NOT NULL,
            updated_at TEXT NOT NULL
          )`
        ),
        env.DB.prepare(
          `CREATE TABLE IF NOT EXISTS question_bank (
            id TEXT PRIMARY KEY,
            subject TEXT NOT NULL,
            grade_track TEXT NOT NULL DEFAULT 'all',
            topic TEXT NOT NULL,
            difficulty TEXT NOT NULL,
            question_type TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            created_by TEXT,
            created_at TEXT NOT NULL
          )`
        ),
      ]);
      // 兼容线上既有 D1 表：幂等补齐账号状态与待审教师列
      for (const alterSql of [
        `ALTER TABLE app_users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'`,
        `ALTER TABLE app_users ADD COLUMN pending_teacher_id TEXT`,
      ]) {
        try {
          await env.DB.prepare(alterSql).run();
        } catch {
          // 列已存在时忽略
        }
      }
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
  const custom = process.env.STUDY_HUB_LOCAL_DB_PATH?.trim();
  const preferred = custom || path.join(process.cwd(), ".data", "study-hub-db.json");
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
      parentShareCodes:
        parsed.parentShareCodes && typeof parsed.parentShareCodes === "object"
          ? parsed.parentShareCodes
          : {},
      questionBank: Array.isArray(parsed.questionBank) ? parsed.questionBank : [],
    };
  } catch {
    return { users: [], bindings: [], workspaces: {}, questionBank: [] };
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
          created_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'active',
          pending_teacher_id TEXT
        );
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
        ALTER TABLE app_users ADD COLUMN IF NOT EXISTS pending_teacher_id TEXT;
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
        CREATE TABLE IF NOT EXISTS parent_share_codes (
          student_id TEXT PRIMARY KEY,
          share_code TEXT UNIQUE NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS question_bank (
          id TEXT PRIMARY KEY,
          subject TEXT NOT NULL,
          grade_track TEXT NOT NULL DEFAULT 'all',
          topic TEXT NOT NULL,
          difficulty TEXT NOT NULL,
          question_type TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          created_by TEXT,
          created_at TEXT NOT NULL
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
    status: normalizeUserStatus(row.status),
  };
}

function sanitizeWorkspaceForCloud(ws: StudyWorkspaceData): StudyWorkspaceData {
  // 限制练习手写草稿缩略图只保留最近 15 道，防止单行 JSON 体积过快膨胀
  let keptPracticePhotos = 0;
  const trimmedPractices = (Array.isArray(ws.practices) ? ws.practices : []).map((p) => {
    if (!p || typeof p !== "object") return p;
    if (p.userAnswerImageDataUrl) {
      keptPracticePhotos += 1;
      if (keptPracticePhotos > 15) {
        return { ...p, userAnswerImageDataUrl: undefined };
      }
    }
    return p;
  });

  const cleaned: StudyWorkspaceData = {
    mistakes: Array.isArray(ws.mistakes) ? ws.mistakes : [],
    practices: trimmedPractices,
    threads: Array.isArray(ws.threads) ? ws.threads : [],
    scanHistory: Array.isArray(ws.scanHistory) ? ws.scanHistory.slice(0, 60) : [],
    studyActivityDates: Array.isArray(ws.studyActivityDates)
      ? ws.studyActivityDates.filter((d): d is string => typeof d === "string").slice(0, 180)
      : [],
    parentMessages: Array.isArray(ws.parentMessages) ? ws.parentMessages.slice(0, 50) : [],
    englishGradeTrack:
      ws.englishGradeTrack === "middle_school" ? "middle_school" : "high_school",
    englishErrorMemory: Array.isArray(ws.englishErrorMemory)
      ? ws.englishErrorMemory.slice(0, 80)
      : [],
    essayReviews: Array.isArray(ws.essayReviews) ? ws.essayReviews.slice(0, 40) : [],
    englishAgentMessages: Array.isArray(ws.englishAgentMessages)
      ? ws.englishAgentMessages.slice(-40)
      : [],
    paperAnalyses: Array.isArray(ws.paperAnalyses) ? ws.paperAnalyses.slice(0, 40) : [],
    studentProfile: ws.studentProfile && typeof ws.studentProfile === "object"
      ? ws.studentProfile
      : undefined,
    assembledPapers: Array.isArray(ws.assembledPapers) ? ws.assembledPapers.slice(0, 20) : [],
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
    cleaned.practices = cleaned.practices.map((p, idx) =>
      idx >= 5 ? { ...p, userAnswerImageDataUrl: undefined } : p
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
  status?: UserStatus;
  pendingTeacherId?: string | null;
}): Promise<AuthUser> {
  const username = input.username.trim().toLowerCase();
  const displayName = input.displayName.trim() || username;
  const status: UserStatus = normalizeUserStatus(input.status);
  const pendingTeacherId = input.pendingTeacherId ?? null;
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
        `INSERT INTO app_users (id, username, display_name, role, password_hash, invite_code, created_at, status, pending_teacher_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        username,
        displayName,
        input.role,
        passwordHash,
        inviteCode,
        nowIso,
        status,
        pendingTeacherId
      )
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
    return {
      id,
      username,
      displayName,
      role: input.role,
      inviteCode,
      createdAt: nowIso,
      status,
    };
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const existing = await pool.query(`SELECT id FROM app_users WHERE username = $1`, [username]);
    if (existing.rowCount && existing.rowCount > 0) {
      throw new Error("该账号已被注册，请直接登录或换一个账号名");
    }
    await pool.query(
      `INSERT INTO app_users (id, username, display_name, role, password_hash, invite_code, created_at, status, pending_teacher_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        username,
        displayName,
        input.role,
        passwordHash,
        inviteCode,
        nowIso,
        status,
        pendingTeacherId,
      ]
    );
    if (input.role === "student") {
      const initial = sanitizeWorkspaceForCloud(createInitialWorkspace());
      await pool.query(
        `INSERT INTO student_workspaces (student_id, payload_json, updated_at)
         VALUES ($1, $2, $3) ON CONFLICT (student_id) DO NOTHING`,
        [id, JSON.stringify(initial), nowIso]
      );
    }
    return {
      id,
      username,
      displayName,
      role: input.role,
      inviteCode,
      createdAt: nowIso,
      status,
    };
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
      status,
      pendingTeacherId,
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
        `SELECT id, username, display_name, role, password_hash, invite_code, created_at, status, pending_teacher_id
         FROM app_users WHERE username = ?`
      )
      .bind(username)
      .first<Record<string, string | null>>();
    if (r) {
      found = {
        id: String(r.id),
        username: String(r.username),
        displayName: String(r.display_name),
        role: r.role as UserRole,
        passwordHash: String(r.password_hash),
        inviteCode: String(r.invite_code),
        createdAt: String(r.created_at),
        status: normalizeUserStatus(r.status),
        pendingTeacherId: r.pending_teacher_id ?? null,
      };
    }
  } else if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const res = await pool.query(
      `SELECT id, username, display_name, role, password_hash, invite_code, created_at, status, pending_teacher_id
       FROM app_users WHERE username = $1`,
      [username]
    );
    if (res.rows[0]) {
      const r = res.rows[0] as Record<string, string | null>;
      found = {
        id: String(r.id),
        username: String(r.username),
        displayName: String(r.display_name),
        role: r.role as UserRole,
        passwordHash: String(r.password_hash),
        inviteCode: String(r.invite_code),
        createdAt: String(r.created_at),
        status: normalizeUserStatus(r.status),
        pendingTeacherId: r.pending_teacher_id ?? null,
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
        ? "该账号为「学生账号」，请切换至学生端登录。"
        : "该账号为「教师账号」，请切换至教师端登录。"
    );
  }
  const userStatus = normalizeUserStatus(found.status);
  if (userStatus === "pending") {
    throw new Error("你的入班申请正等待老师确认，老师在教师端通过后即可登录。");
  }
  if (userStatus === "rejected") {
    throw new Error("该账号申请未获通过，请联系任课老师核实。");
  }
  if (userStatus === "disabled") {
    throw new Error("该账号已被任课老师暂停使用，请联系老师恢复。");
  }
  return toAuthUser(found);
}

/** 按教师专属邀请码（如 T-XXXXXX）查找已注册教师，供学生端邀请制注册联动绑定使用 */
export async function findTeacherByInviteCode(
  rawInviteCode: string
): Promise<AuthUser | null> {
  const code = rawInviteCode.trim().toUpperCase();
  if (!code) return null;

  const d1 = await getD1Database();
  if (d1) {
    const r = await d1
      .prepare(
        `SELECT id, username, display_name, role, invite_code, created_at
         FROM app_users WHERE UPPER(invite_code) = ? AND role = 'teacher'`
      )
      .bind(code)
      .first<Record<string, string>>();
    if (!r) return null;
    return {
      id: r.id,
      username: r.username,
      displayName: r.display_name,
      role: "teacher",
      inviteCode: r.invite_code,
      createdAt: r.created_at,
    };
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const res = await pool.query(
      `SELECT id, username, display_name, role, invite_code, created_at
       FROM app_users WHERE UPPER(invite_code) = $1 AND role = 'teacher'`,
      [code]
    );
    const r = res.rows[0] as Record<string, string> | undefined;
    if (!r) return null;
    return {
      id: r.id,
      username: r.username,
      displayName: r.display_name,
      role: "teacher",
      inviteCode: r.invite_code,
      createdAt: r.created_at,
    };
  }

  const db = readLocalDb();
  const found = db.users.find(
    (u) => u.role === "teacher" && u.inviteCode.toUpperCase() === code
  );
  return found ? toAuthUser(found) : null;
}

export async function getUserById(userId: string): Promise<AuthUser | null> {
  const d1 = await getD1Database();
  if (d1) {
    const r = await d1
      .prepare(
        `SELECT id, username, display_name, role, password_hash, invite_code, created_at, status
         FROM app_users WHERE id = ?`
      )
      .bind(userId)
      .first<Record<string, string | null>>();
    if (!r) return null;
    return {
      id: String(r.id),
      username: String(r.username),
      displayName: String(r.display_name),
      role: r.role as UserRole,
      inviteCode: String(r.invite_code),
      createdAt: String(r.created_at),
      status: normalizeUserStatus(r.status),
    };
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const res = await pool.query(
      `SELECT id, username, display_name, role, password_hash, invite_code, created_at, status
       FROM app_users WHERE id = $1`,
      [userId]
    );
    const r = res.rows[0] as Record<string, string | null> | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      username: String(r.username),
      displayName: String(r.display_name),
      role: r.role as UserRole,
      inviteCode: String(r.invite_code),
      createdAt: String(r.created_at),
      status: normalizeUserStatus(r.status),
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
          `SELECT u.id, u.username, u.display_name, u.role, u.status, b.bound_at, w.payload_json
           FROM teacher_student_bindings b
           JOIN app_users u ON u.id = b.student_id
           LEFT JOIN student_workspaces w ON w.student_id = u.id
           WHERE b.teacher_id = ?
           ORDER BY b.bound_at DESC`
        )
        .bind(userId)
        .all<Record<string, string | null>>();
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
          id: String(r.id),
          username: String(r.username),
          displayName: String(r.display_name),
          role: r.role as UserRole,
          boundAt: String(r.bound_at),
          status: normalizeUserStatus(r.status),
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
        `SELECT u.id, u.username, u.display_name, u.role, u.status, b.bound_at, w.payload_json
         FROM teacher_student_bindings b
         JOIN app_users u ON u.id = b.student_id
         LEFT JOIN student_workspaces w ON w.student_id = u.id
         WHERE b.teacher_id = $1
         ORDER BY b.bound_at DESC`,
        [userId]
      );
      return res.rows.map((r: Record<string, string | null>) => {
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
          id: String(r.id),
          username: String(r.username),
          displayName: String(r.display_name),
          role: r.role as UserRole,
          boundAt: String(r.bound_at),
          status: normalizeUserStatus(r.status),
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
          status: normalizeUserStatus(stu.status),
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
        studentProfile: sanitized.studentProfile ?? cur.studentProfile,
        assembledPapers:
          sanitized.assembledPapers && sanitized.assembledPapers.length > 0
            ? sanitized.assembledPapers
            : cur.assembledPapers,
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
        studentProfile: sanitized.studentProfile ?? cur.studentProfile,
        assembledPapers:
          sanitized.assembledPapers && sanitized.assembledPapers.length > 0
            ? sanitized.assembledPapers
            : cur.assembledPapers,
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
        studentProfile: sanitized.studentProfile ?? cur.studentProfile,
        assembledPapers:
          sanitized.assembledPapers && sanitized.assembledPapers.length > 0
            ? sanitized.assembledPapers
            : cur.assembledPapers,
      };
    }
    db.workspaces[studentId] = { payload: finalPayload, updatedAt: nowIso };
    return finalPayload;
  });
}


// ==========================================================================
// 家长端 8 位只读查看码与正向鼓励留言（严格只读隔离，不可篡改错题/派题）
// ==========================================================================

const PARENT_CODE_CHARS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function normalizeParentShareCode(raw: string): string {
  const clean = String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (clean.length !== 8) return "";
  return `${clean.slice(0, 4)}-${clean.slice(4)}`;
}

export function generateParentShareCode(): string {
  const bytes = crypto.randomBytes(8);
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += PARENT_CODE_CHARS[bytes[i] % PARENT_CODE_CHARS.length];
  }
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

export async function getParentShareCode(studentId: string): Promise<string | null> {
  const d1 = await getD1Database();
  if (d1) {
    const row = await d1
      .prepare(`SELECT share_code FROM parent_share_codes WHERE student_id = ?`)
      .bind(studentId)
      .first<{ share_code?: string }>();
    return row?.share_code || null;
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const res = await pool.query(
      `SELECT share_code FROM parent_share_codes WHERE student_id = $1`,
      [studentId]
    );
    const row = res.rows[0] as { share_code?: string } | undefined;
    return row?.share_code || null;
  }

  const db = readLocalDb();
  return db.parentShareCodes?.[studentId]?.code || null;
}

export async function ensureParentShareCode(
  studentId: string,
  forceRotate = false
): Promise<string> {
  if (!forceRotate) {
    const existing = await getParentShareCode(studentId);
    if (existing) return existing;
  }

  const nowIso = new Date().toISOString();
  const d1 = await getD1Database();
  if (d1) {
    let code = generateParentShareCode();
    for (let attempt = 0; attempt < 6; attempt++) {
      const dup = await d1
        .prepare(`SELECT student_id FROM parent_share_codes WHERE share_code = ?`)
        .bind(code)
        .first<{ student_id: string }>();
      if (!dup || dup.student_id === studentId) break;
      code = generateParentShareCode();
    }
    await d1
      .prepare(
        `INSERT INTO parent_share_codes (student_id, share_code, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT (student_id) DO UPDATE SET share_code = excluded.share_code, updated_at = excluded.updated_at`
      )
      .bind(studentId, code, nowIso)
      .run();
    return code;
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    let code = generateParentShareCode();
    for (let attempt = 0; attempt < 6; attempt++) {
      const dup = await pool.query(
        `SELECT student_id FROM parent_share_codes WHERE share_code = $1`,
        [code]
      );
      if (!dup.rowCount || dup.rows[0]?.student_id === studentId) break;
      code = generateParentShareCode();
    }
    await pool.query(
      `INSERT INTO parent_share_codes (student_id, share_code, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (student_id) DO UPDATE SET share_code = EXCLUDED.share_code, updated_at = EXCLUDED.updated_at`,
      [studentId, code, nowIso]
    );
    return code;
  }

  return withLocalWriteLock((db) => {
    if (!db.parentShareCodes) db.parentShareCodes = {};
    let code = generateParentShareCode();
    const used = new Set(Object.values(db.parentShareCodes).map((v) => v.code));
    for (let attempt = 0; attempt < 6 && used.has(code); attempt++) {
      code = generateParentShareCode();
    }
    db.parentShareCodes[studentId] = { code, updatedAt: nowIso };
    return code;
  });
}

export async function revokeParentShareCode(studentId: string): Promise<void> {
  const d1 = await getD1Database();
  if (d1) {
    await d1
      .prepare(`DELETE FROM parent_share_codes WHERE student_id = ?`)
      .bind(studentId)
      .run();
    return;
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    await pool.query(`DELETE FROM parent_share_codes WHERE student_id = $1`, [studentId]);
    return;
  }

  await withLocalWriteLock((db) => {
    if (db.parentShareCodes && studentId in db.parentShareCodes) {
      delete db.parentShareCodes[studentId];
    }
  });
}

async function findStudentIdByParentShareCode(rawCode: string): Promise<string | null> {
  const normalized = normalizeParentShareCode(rawCode);
  if (!normalized) return null;

  const d1 = await getD1Database();
  if (d1) {
    const row = await d1
      .prepare(`SELECT student_id FROM parent_share_codes WHERE share_code = ?`)
      .bind(normalized)
      .first<{ student_id?: string }>();
    return row?.student_id || null;
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const res = await pool.query(
      `SELECT student_id FROM parent_share_codes WHERE share_code = $1`,
      [normalized]
    );
    const row = res.rows[0] as { student_id?: string } | undefined;
    return row?.student_id || null;
  }

  const db = readLocalDb();
  const entries = Object.entries(db.parentShareCodes || {});
  const matched = entries.find(([, v]) => v.code === normalized);
  return matched ? matched[0] : null;
}

export interface ParentReadonlySnapshot {
  studentName: string;
  studentUsername: string;
  teacherCount: number;
  updatedAt: string;
  workspace: StudyWorkspaceData;
}

export async function getParentSnapshotByCode(
  rawCode: string
): Promise<ParentReadonlySnapshot | null> {
  const studentId = await findStudentIdByParentShareCode(rawCode);
  if (!studentId) return null;

  const user = await getUserById(studentId);
  if (!user || user.role !== "student") return null;

  const [workspace, peers] = await Promise.all([
    getCloudWorkspace(studentId),
    listBoundPeers(studentId, "student"),
  ]);

  // 家长端只读视图脱敏：不暴露会话聊天隐私与 API 设置，同步展示学情画像与英语作文进步
  const readonlyWorkspace: StudyWorkspaceData = {
    mistakes: workspace.mistakes,
    practices: workspace.practices,
    threads: [],
    scanHistory: [],
    studyActivityDates: workspace.studyActivityDates || [],
    parentMessages: workspace.parentMessages || [],
    englishGradeTrack: workspace.englishGradeTrack || "high_school",
    englishErrorMemory: (workspace.englishErrorMemory || []).slice(0, 20),
    essayReviews: (workspace.essayReviews || []).slice(0, 12).map((r) => ({
      ...r,
      originalText: "",
      upgradedVersion: "",
      issues: [],
    })),
    paperAnalyses: (workspace.paperAnalyses || []).slice(0, 12),
    studentProfile: workspace.studentProfile,
    assembledPapers: [],
    settings: { ...DEFAULT_SETTINGS, apiKey: "" },
  };

  return {
    studentName: user.displayName,
    studentUsername: user.username,
    teacherCount: peers.length,
    updatedAt: new Date().toISOString(),
    workspace: readonlyWorkspace,
  };
}

export async function appendParentEncouragementByCode(
  rawCode: string,
  input: {
    badge?: string;
    content: string;
    authorLabel?: string;
  }
): Promise<{
  id: string;
  badge?: string;
  content: string;
  authorLabel: string;
  createdAt: string;
}> {
  const studentId = await findStudentIdByParentShareCode(rawCode);
  if (!studentId) {
    throw new Error("家长查看码无效或已关闭，请向孩子或老师重新获取。");
  }

  const cleanContent = input.content.trim().slice(0, 120);
  if (!cleanContent) {
    throw new Error("请先写一句鼓励的话或选择一条暖心短语。");
  }
  const cleanAuthor = (input.authorLabel || "家长").trim().slice(0, 16) || "家长";
  const cleanBadge = input.badge ? input.badge.trim().slice(0, 24) : undefined;

  const cur = await getCloudWorkspace(studentId);
  const now = new Date();
  const recent24h = (cur.parentMessages || []).filter(
    (m) => now.getTime() - new Date(m.createdAt).getTime() < 24 * 60 * 60 * 1000
  );
  if (recent24h.length >= 12) {
    throw new Error("今日已发送较多鼓励留言，明天再给孩子加油吧！");
  }

  const newMsg = {
    id: `pm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    badge: cleanBadge,
    content: cleanContent,
    authorLabel: cleanAuthor,
    createdAt: now.toISOString(),
  };

  const nextWorkspace: StudyWorkspaceData = {
    ...cur,
    parentMessages: [newMsg, ...(cur.parentMessages || [])].slice(0, 50),
  };

  await saveCloudWorkspace(studentId, nextWorkspace, false);
  return newMsg;
}

/** 教师直接创建学生账号（直接激活并自动绑定到该老师名下） */
export async function createStudentByTeacher(input: {
  teacherId: string;
  username: string;
  displayName: string;
  password: string;
}): Promise<{ user: AuthUser; peer: BoundPeer }> {
  const teacher = await getUserById(input.teacherId);
  if (!teacher || teacher.role !== "teacher" || teacher.status === "disabled") {
    throw new Error("仅有效教师账号可创建学生账号");
  }

  const created = await registerUser({
    username: input.username,
    displayName: input.displayName || input.username,
    password: input.password,
    role: "student",
    status: "active",
  });

  const nowIso = new Date().toISOString();
  const d1 = await getD1Database();
  if (d1) {
    await d1
      .prepare(
        `INSERT INTO teacher_student_bindings (teacher_id, student_id, bound_at)
         VALUES (?, ?, ?) ON CONFLICT (teacher_id, student_id) DO NOTHING`
      )
      .bind(teacher.id, created.id, nowIso)
      .run();
  } else if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    await pool.query(
      `INSERT INTO teacher_student_bindings (teacher_id, student_id, bound_at)
       VALUES ($1, $2, $3) ON CONFLICT (teacher_id, student_id) DO NOTHING`,
      [teacher.id, created.id, nowIso]
    );
  } else {
    await withLocalWriteLock((db) => {
      if (!db.bindings.some((b) => b.teacherId === teacher.id && b.studentId === created.id)) {
        db.bindings.push({ teacherId: teacher.id, studentId: created.id, boundAt: nowIso });
      }
    });
  }

  const peer: BoundPeer = {
    id: created.id,
    username: created.username,
    displayName: created.displayName,
    role: "student",
    boundAt: nowIso,
    status: "active",
    mistakeCount: 0,
    pendingReviewCount: 0,
  };
  return { user: created, peer };
}

/** 查询等待该老师确认入班的学生申请列表 */
export async function listPendingStudentsForTeacher(
  teacherId: string
): Promise<PendingStudentRequest[]> {
  const d1 = await getD1Database();
  if (d1) {
    const res = await d1
      .prepare(
        `SELECT id, username, display_name, created_at, status
         FROM app_users
         WHERE role = 'student' AND status = 'pending' AND pending_teacher_id = ?
         ORDER BY created_at DESC`
      )
      .bind(teacherId)
      .all<Record<string, string | null>>();
    return (res.results ?? []).map((r) => ({
      id: String(r.id),
      username: String(r.username),
      displayName: String(r.display_name),
      createdAt: String(r.created_at),
      status: normalizeUserStatus(r.status),
    }));
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const res = await pool.query(
      `SELECT id, username, display_name, created_at, status
       FROM app_users
       WHERE role = 'student' AND status = 'pending' AND pending_teacher_id = $1
       ORDER BY created_at DESC`,
      [teacherId]
    );
    return res.rows.map((r: Record<string, string | null>) => ({
      id: String(r.id),
      username: String(r.username),
      displayName: String(r.display_name),
      createdAt: String(r.created_at),
      status: normalizeUserStatus(r.status),
    }));
  }

  const db = readLocalDb();
  return db.users
    .filter(
      (u) =>
        u.role === "student" &&
        normalizeUserStatus(u.status) === "pending" &&
        u.pendingTeacherId === teacherId
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      createdAt: u.createdAt,
      status: "pending" as UserStatus,
    }));
}

/** 教师审批学生入班申请（通过后立即激活并自动绑定；拒绝后无法登录） */
export async function reviewPendingStudent(input: {
  teacherId: string;
  studentId: string;
  decision: "approve" | "reject";
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const nextStatus: UserStatus = input.decision === "approve" ? "active" : "rejected";

  const d1 = await getD1Database();
  if (d1) {
    const row = await d1
      .prepare(
        `SELECT id, status, pending_teacher_id FROM app_users WHERE id = ? AND role = 'student'`
      )
      .bind(input.studentId)
      .first<Record<string, string | null>>();
    if (!row || normalizeUserStatus(row.status) !== "pending" || row.pending_teacher_id !== input.teacherId) {
      throw new Error("未找到对应的待确认申请或已被处理");
    }
    await d1
      .prepare(`UPDATE app_users SET status = ?, pending_teacher_id = NULL WHERE id = ?`)
      .bind(nextStatus, input.studentId)
      .run();
    if (input.decision === "approve") {
      await d1
        .prepare(
          `INSERT INTO teacher_student_bindings (teacher_id, student_id, bound_at)
           VALUES (?, ?, ?) ON CONFLICT (teacher_id, student_id) DO NOTHING`
        )
        .bind(input.teacherId, input.studentId, nowIso)
        .run();
    }
    return;
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const res = await pool.query(
      `SELECT id, status, pending_teacher_id FROM app_users WHERE id = $1 AND role = 'student'`,
      [input.studentId]
    );
    const row = res.rows[0] as Record<string, string | null> | undefined;
    if (!row || normalizeUserStatus(row.status) !== "pending" || row.pending_teacher_id !== input.teacherId) {
      throw new Error("未找到对应的待确认申请或已被处理");
    }
    await pool.query(
      `UPDATE app_users SET status = $1, pending_teacher_id = NULL WHERE id = $2`,
      [nextStatus, input.studentId]
    );
    if (input.decision === "approve") {
      await pool.query(
        `INSERT INTO teacher_student_bindings (teacher_id, student_id, bound_at)
         VALUES ($1, $2, $3) ON CONFLICT (teacher_id, student_id) DO NOTHING`,
        [input.teacherId, input.studentId, nowIso]
      );
    }
    return;
  }

  await withLocalWriteLock((db) => {
    const target = db.users.find((u) => u.id === input.studentId && u.role === "student");
    if (
      !target ||
      normalizeUserStatus(target.status) !== "pending" ||
      target.pendingTeacherId !== input.teacherId
    ) {
      throw new Error("未找到对应的待确认申请或已被处理");
    }
    target.status = nextStatus;
    target.pendingTeacherId = null;
    if (
      input.decision === "approve" &&
      !db.bindings.some((b) => b.teacherId === input.teacherId && b.studentId === input.studentId)
    ) {
      db.bindings.push({ teacherId: input.teacherId, studentId: input.studentId, boundAt: nowIso });
    }
  });
}

/** 教师管理名下已绑定学生账号（停用/启用或重置密码） */
export async function updateBoundStudentAccount(input: {
  teacherId: string;
  studentId: string;
  status?: "active" | "disabled";
  newPassword?: string;
}): Promise<void> {
  const bound = await assertTeacherBoundToStudent(input.teacherId, input.studentId);
  if (!bound) {
    throw new Error("仅可管理已绑定在当前教师名下的学生账号");
  }

  let nextHash: string | null = null;
  if (typeof input.newPassword === "string" && input.newPassword.length > 0) {
    if (input.newPassword.length < 4 || input.newPassword.length > 64) {
      throw new Error("新密码长度需在 4～64 位之间");
    }
    nextHash = await hashPasswordAsync(input.newPassword);
  }
  if (!input.status && !nextHash) {
    throw new Error("未指定要更新的状态或密码");
  }

  const d1 = await getD1Database();
  if (d1) {
    if (input.status && nextHash) {
      await d1
        .prepare(`UPDATE app_users SET status = ?, password_hash = ? WHERE id = ? AND role = 'student'`)
        .bind(input.status, nextHash, input.studentId)
        .run();
    } else if (input.status) {
      await d1
        .prepare(`UPDATE app_users SET status = ? WHERE id = ? AND role = 'student'`)
        .bind(input.status, input.studentId)
        .run();
    } else if (nextHash) {
      await d1
        .prepare(`UPDATE app_users SET password_hash = ? WHERE id = ? AND role = 'student'`)
        .bind(nextHash, input.studentId)
        .run();
    }
    return;
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    if (input.status && nextHash) {
      await pool.query(
        `UPDATE app_users SET status = $1, password_hash = $2 WHERE id = $3 AND role = 'student'`,
        [input.status, nextHash, input.studentId]
      );
    } else if (input.status) {
      await pool.query(
        `UPDATE app_users SET status = $1 WHERE id = $2 AND role = 'student'`,
        [input.status, input.studentId]
      );
    } else if (nextHash) {
      await pool.query(
        `UPDATE app_users SET password_hash = $1 WHERE id = $2 AND role = 'student'`,
        [nextHash, input.studentId]
      );
    }
    return;
  }

  await withLocalWriteLock((db) => {
    const target = db.users.find((u) => u.id === input.studentId && u.role === "student");
    if (!target) throw new Error("学生账号不存在");
    if (input.status) target.status = input.status;
    if (nextHash) target.passwordHash = nextHash;
  });
}

// ==========================================================================
// 全局标准题库持久化（D1 / Postgres / 本地文件三端一致，初始题库保持为空）
// ==========================================================================

export interface NewQuestionBankInput {
  subject: Subject;
  gradeTrack?: EnglishGradeTrack | "all";
  topic: string;
  tags?: string[];
  errorTypes?: ErrorType[];
  difficulty?: Difficulty;
  questionType?: string;
  stem: string;
  options?: string[];
  referenceAnswer: string;
  explanation: string;
  source?: string;
}

function normalizeQuestionBankItem(
  raw: NewQuestionBankInput,
  createdBy?: string
): QuestionBankItem {
  const nowIso = new Date().toISOString();
  return {
    id: `qb-${crypto.randomUUID()}`,
    subject: raw.subject,
    gradeTrack:
      raw.gradeTrack === "middle_school" || raw.gradeTrack === "high_school"
        ? raw.gradeTrack
        : "all",
    topic: raw.topic.trim().slice(0, 120) || "综合知识点",
    tags: Array.isArray(raw.tags)
      ? raw.tags
          .map((t) => String(t || "").trim())
          .filter(Boolean)
          .slice(0, 12)
      : [],
    errorTypes: Array.isArray(raw.errorTypes) ? raw.errorTypes.slice(0, 6) : [],
    difficulty:
      raw.difficulty === "基础巩固" || raw.difficulty === "拔高迁移"
        ? raw.difficulty
        : "同类变式",
    questionType: (raw.questionType || "综合题").trim().slice(0, 32),
    stem: raw.stem.trim(),
    options: Array.isArray(raw.options)
      ? raw.options.map((o) => String(o || "").trim()).filter(Boolean)
      : undefined,
    referenceAnswer: raw.referenceAnswer.trim(),
    explanation: raw.explanation.trim(),
    source: raw.source?.trim().slice(0, 80) || undefined,
    createdBy,
    createdAt: nowIso,
  };
}

export async function listQuestionBank(filters?: {
  subject?: Subject | "全科";
  gradeTrack?: EnglishGradeTrack | "all";
  keyword?: string;
}): Promise<QuestionBankItem[]> {
  let items: QuestionBankItem[] = [];

  const d1 = await getD1Database();
  if (d1) {
    const res = await d1
      .prepare(`SELECT payload_json FROM question_bank ORDER BY created_at DESC LIMIT 500`)
      .all<{ payload_json?: string }>();
    items = (res.results ?? [])
      .map((r) => {
        try {
          return r.payload_json ? (JSON.parse(r.payload_json) as QuestionBankItem) : null;
        } catch {
          return null;
        }
      })
      .filter((x): x is QuestionBankItem => Boolean(x));
  } else if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    const res = await pool.query(
      `SELECT payload_json FROM question_bank ORDER BY created_at DESC LIMIT 500`
    );
    items = (res.rows as { payload_json?: string }[])
      .map((r) => {
        try {
          return r.payload_json ? (JSON.parse(r.payload_json) as QuestionBankItem) : null;
        } catch {
          return null;
        }
      })
      .filter((x): x is QuestionBankItem => Boolean(x));
  } else {
    const db = readLocalDb();
    items = Array.isArray(db.questionBank) ? [...db.questionBank] : [];
  }

  return items.filter((item) => {
    if (filters?.subject && filters.subject !== "全科" && item.subject !== filters.subject) {
      return false;
    }
    if (
      filters?.gradeTrack &&
      filters.gradeTrack !== "all" &&
      item.gradeTrack !== "all" &&
      item.gradeTrack !== filters.gradeTrack
    ) {
      return false;
    }
    if (filters?.keyword?.trim()) {
      const kw = filters.keyword.trim().toLowerCase();
      const hay = `${item.subject} ${item.topic} ${item.tags.join(" ")} ${item.stem} ${item.source || ""}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
}

export async function addQuestionBankItems(
  inputs: NewQuestionBankInput[],
  createdBy?: string
): Promise<QuestionBankItem[]> {
  const valid = inputs.filter(
    (item) => item && item.stem?.trim() && item.referenceAnswer?.trim()
  );
  if (valid.length === 0) {
    throw new Error("请至少提供 1 道包含题干与参考答案的有效题目");
  }

  const normalized = valid.map((item) => normalizeQuestionBankItem(item, createdBy));

  const d1 = await getD1Database();
  if (d1) {
    const stmts = normalized.map((q) =>
      d1
        .prepare(
          `INSERT INTO question_bank (id, subject, grade_track, topic, difficulty, question_type, payload_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          q.id,
          q.subject,
          q.gradeTrack,
          q.topic,
          q.difficulty,
          q.questionType,
          JSON.stringify(q),
          q.createdBy || null,
          q.createdAt
        )
    );
    await d1.batch(stmts);
    return normalized;
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    for (const q of normalized) {
      await pool.query(
        `INSERT INTO question_bank (id, subject, grade_track, topic, difficulty, question_type, payload_json, created_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          q.id,
          q.subject,
          q.gradeTrack,
          q.topic,
          q.difficulty,
          q.questionType,
          JSON.stringify(q),
          q.createdBy || null,
          q.createdAt,
        ]
      );
    }
    return normalized;
  }

  return withLocalWriteLock((db) => {
    if (!Array.isArray(db.questionBank)) db.questionBank = [];
    db.questionBank = [...normalized, ...db.questionBank];
    return normalized;
  });
}

export async function deleteQuestionBankItem(id: string): Promise<void> {
  const d1 = await getD1Database();
  if (d1) {
    await d1.prepare(`DELETE FROM question_bank WHERE id = ?`).bind(id).run();
    return;
  }

  if (getDbDriver() === "postgres") {
    const pool = await getPgPool();
    await pool.query(`DELETE FROM question_bank WHERE id = $1`, [id]);
    return;
  }

  await withLocalWriteLock((db) => {
    if (!Array.isArray(db.questionBank)) return;
    db.questionBank = db.questionBank.filter((q) => q.id !== id);
  });
}
