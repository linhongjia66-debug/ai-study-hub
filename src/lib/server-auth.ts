import crypto from "node:crypto";
import type { UserRole } from "@/types/study";

export const SESSION_COOKIE_NAME = "study_hub_session";
const SESSION_TTL_MS = 14 * 24 * 3600 * 1000;

export interface SessionPayload {
  uid: string;
  role: UserRole;
  exp: number;
}

function getSessionSecret(): string {
  return (
    process.env.SESSION_SECRET?.trim() ||
    "local-dev-study-hub-session-secret-change-in-prod"
  );
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const expected = Buffer.from(hexHash, "hex");
    const actual = crypto.scryptSync(password, salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function signSessionToken(payload: {
  uid: string;
  role: UserRole;
  exp?: number;
}): string {
  const fullPayload: SessionPayload = {
    uid: payload.uid,
    role: payload.role,
    exp: payload.exp ?? Date.now() + SESSION_TTL_MS,
  };
  const data = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(data)
    .digest("base64url");
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  try {
    const expectedSig = crypto
      .createHmac("sha256", getSessionSecret())
      .update(data)
      .digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(
      Buffer.from(data, "base64url").toString("utf8")
    ) as SessionPayload;
    if (!parsed.uid || !parsed.role || typeof parsed.exp !== "number") return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function generateInviteCode(role: UserRole): string {
  // 排除易混淆字符 0/O/1/I
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const prefix = role === "teacher" ? "T" : "S";
  let code = "";
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return `${prefix}-${code}`;
}

export function getSessionFromRequest(req: Request): SessionPayload | null {
  const cookieHeader = req.headers.get("cookie") || "";
  const items = cookieHeader.split(";");
  for (const item of items) {
    const idx = item.indexOf("=");
    if (idx === -1) continue;
    const name = item.slice(0, idx).trim();
    if (name === SESSION_COOKIE_NAME) {
      const rawVal = item.slice(idx + 1).trim();
      try {
        return verifySessionToken(decodeURIComponent(rawVal));
      } catch {
        return verifySessionToken(rawVal);
      }
    }
  }
  return null;
}

export function buildSessionCookieHeader(token: string): string {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function buildClearCookieHeader(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}
