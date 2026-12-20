import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getRuntimeInviteCodes,
  validateRegistrationInvite,
} from "@/lib/invite-gate";
import { buildSessionCookieHeader, signSessionToken } from "@/lib/server-auth";
import {
  findTeacherByInviteCode,
  getDbDriverAsync,
  registerUser,
} from "@/lib/server-db";
import type { BoundPeer } from "@/types/study";

export const runtime = "nodejs";

const schema = z.object({
  username: z.string().min(2, "账号至少 2 个字符").max(32),
  displayName: z.string().min(1).max(32).optional(),
  password: z.string().min(4, "密码至少 4 位").max(64),
  role: z.enum(["student", "teacher"]),
  inviteCode: z.string().trim().min(1, "当前为邀请制，请输入邀请码").max(64),
});

export async function POST(req: Request) {
  try {
    const body = schema.parse(await req.json());
    const allowedCodes = await getRuntimeInviteCodes(body.role);
    const inviteCheck = await validateRegistrationInvite(body.role, body.inviteCode, {
      allowedCodes,
      teacherLookup:
        body.role === "student"
          ? async (code) => {
              const teacher = await findTeacherByInviteCode(code);
              return teacher ? { id: teacher.id, displayName: teacher.displayName } : null;
            }
          : undefined,
    });

    if (!inviteCheck.ok) {
      return NextResponse.json({ error: inviteCheck.error }, { status: 403 });
    }

    const requireTeacherApproval =
      body.role === "student" && inviteCheck.source === "teacher";

    const user = await registerUser({
      username: body.username,
      displayName: body.displayName || body.username,
      password: body.password,
      role: body.role,
      status: requireTeacherApproval ? "pending" : "active",
      pendingTeacherId: requireTeacherApproval ? inviteCheck.teacherId : null,
    });

    const storageDriver = await getDbDriverAsync();

    // 学生凭老师专属码申请时，必须等待对应老师在教师端确认后才能登录
    if (requireTeacherApproval) {
      return NextResponse.json({
        user,
        peers: [],
        storageDriver,
        pendingApproval: true,
        pendingTeacherName: inviteCheck.teacherName,
      });
    }

    const peers: BoundPeer[] = [];
    const token = signSessionToken({ uid: user.id, role: user.role });
    return NextResponse.json(
      { user, peers, storageDriver },
      { headers: { "Set-Cookie": buildSessionCookieHeader(token, req) } }
    );
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "请检查注册信息是否完整" },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : "注册失败，请检查输入";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
