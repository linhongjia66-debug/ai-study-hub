import crypto from "node:crypto";
import type { UserRole } from "@/types/study";

export interface TeacherInviteLookupResult {
  id: string;
  displayName: string;
}

export type InviteValidationResult =
  | {
      ok: true;
      source: "admin";
      normalizedCode: string;
    }
  | {
      ok: true;
      source: "teacher";
      normalizedCode: string;
      teacherId: string;
      teacherName: string;
    }
  | {
      ok: false;
      error: string;
    };

/** 将邀请码环境变量字符串解析为去重、大写的合法邀请码列表 */
export function parseInviteCodeList(raw?: string | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  for (const part of raw.split(/[,;\n\r]+/)) {
    const clean = normalizeInviteCode(part);
    if (clean) seen.add(clean);
  }
  return Array.from(seen);
}

/** 统一规范化用户输入的邀请码（去首尾空格、转大写） */
export function normalizeInviteCode(raw?: string | null): string {
  return String(raw || "").trim().toUpperCase();
}

/** 常数时间比对用户输入与静态邀请码集合 */
export function matchesStaticInviteCode(
  rawInput: string,
  allowedCodes: string[]
): boolean {
  const target = normalizeInviteCode(rawInput);
  if (!target || allowedCodes.length === 0) return false;
  const targetBuf = Buffer.from(target, "utf8");
  for (const code of allowedCodes) {
    const clean = normalizeInviteCode(code);
    if (!clean) continue;
    const candidateBuf = Buffer.from(clean, "utf8");
    if (
      candidateBuf.length === targetBuf.length &&
      crypto.timingSafeEqual(candidateBuf, targetBuf)
    ) {
      return true;
    }
  }
  return false;
}

/** 从 Node process.env 与 Cloudflare Workers env 合并读取指定角色的注册邀请码 */
export function resolveEnvInviteCodes(
  role: UserRole,
  cfEnv?: Record<string, unknown>
): string[] {
  const envKey = role === "teacher" ? "TEACHER_INVITE_CODES" : "STUDENT_INVITE_CODES";
  const nodeVal = process.env[envKey];
  const cfVal = cfEnv && typeof cfEnv[envKey] === "string" ? (cfEnv[envKey] as string) : "";
  return parseInviteCodeList([nodeVal, cfVal].filter(Boolean).join(","));
}

/** 运行时获取指定角色的静态注册邀请码（自动兼容 OpenNext Cloudflare Workers） */
export async function getRuntimeInviteCodes(role: UserRole): Promise<string[]> {
  let cfEnv: Record<string, unknown> | undefined;
  try {
    const mod = await import("@opennextjs/cloudflare");
    const ctx = await mod.getCloudflareContext({ async: true });
    if (ctx?.env && typeof ctx.env === "object") {
      cfEnv = ctx.env as unknown as Record<string, unknown>;
    }
  } catch {
    // 非 Cloudflare Workers 环境直接忽略，回退 process.env
  }
  return resolveEnvInviteCodes(role, cfEnv);
}

/**
 * 校验注册准入邀请码：
 * - 教师端：仅接受管理员配置的 TEACHER_INVITE_CODES
 * - 学生端：接受管理员配置的 STUDENT_INVITE_CODES，或已注册老师的专属码（T-XXXXXX）并自动绑定
 */
export async function validateRegistrationInvite(
  role: UserRole,
  rawInviteCode: string,
  options: {
    allowedCodes: string[];
    teacherLookup?: (normalizedCode: string) => Promise<TeacherInviteLookupResult | null>;
  }
): Promise<InviteValidationResult> {
  const normalizedCode = normalizeInviteCode(rawInviteCode);
  if (!normalizedCode) {
    return {
      ok: false,
      error:
        role === "teacher"
          ? "教师端当前为邀请制，请输入教师邀请码后再注册"
          : "学生端当前为邀请制，请输入学生邀请码或老师专属码（T-开头）",
    };
  }

  if (matchesStaticInviteCode(normalizedCode, options.allowedCodes)) {
    return {
      ok: true,
      source: "admin",
      normalizedCode,
    };
  }

  if (role === "student" && options.teacherLookup) {
    const teacher = await options.teacherLookup(normalizedCode);
    if (teacher) {
      return {
        ok: true,
        source: "teacher",
        normalizedCode,
        teacherId: teacher.id,
        teacherName: teacher.displayName,
      };
    }
  }

  if (role === "teacher") {
    if (options.allowedCodes.length === 0) {
      return {
        ok: false,
        error: "教师端当前为邀请制且暂未开放自助注册，请联系管理员获取教师邀请码",
      };
    }
    return {
      ok: false,
      error: "教师邀请码无效，请核对后重试",
    };
  }

  return {
    ok: false,
    error: "学生邀请码无效，请核对管理员发放的学生码或老师专属码（T-开头）",
  };
}
