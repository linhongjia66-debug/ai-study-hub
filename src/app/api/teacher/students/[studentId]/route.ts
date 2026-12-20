import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest } from "@/lib/server-auth";
import {
  getUserById,
  listBoundPeers,
  listPendingStudentsForTeacher,
  reviewPendingStudent,
  updateBoundStudentAccount,
} from "@/lib/server-db";

export const runtime = "nodejs";

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("approve"),
  }),
  z.object({
    action: z.literal("reject"),
  }),
  z.object({
    action: z.literal("setStatus"),
    status: z.enum(["active", "disabled"]),
  }),
  z.object({
    action: z.literal("resetPassword"),
    newPassword: z.string().min(4, "新密码至少 4 位").max(64, "密码最多 64 位"),
  }),
]);

export async function PATCH(
  req: Request,
  context: { params: Promise<{ studentId: string }> }
) {
  const session = getSessionFromRequest(req);
  if (!session || session.role !== "teacher") {
    return NextResponse.json({ error: "仅已登录的教师可执行该操作" }, { status: 401 });
  }
  const teacher = await getUserById(session.uid);
  if (!teacher || teacher.role !== "teacher" || (teacher.status && teacher.status !== "active")) {
    return NextResponse.json({ error: "当前教师账号未激活或已暂停使用" }, { status: 403 });
  }

  const { studentId } = await context.params;
  if (!studentId?.trim()) {
    return NextResponse.json({ error: "缺少学生标识" }, { status: 400 });
  }

  try {
    const body = patchSchema.parse(await req.json());
    if (body.action === "approve" || body.action === "reject") {
      await reviewPendingStudent({
        teacherId: teacher.id,
        studentId,
        decision: body.action,
      });
    } else if (body.action === "setStatus") {
      await updateBoundStudentAccount({
        teacherId: teacher.id,
        studentId,
        status: body.status,
      });
    } else if (body.action === "resetPassword") {
      await updateBoundStudentAccount({
        teacherId: teacher.id,
        studentId,
        newPassword: body.newPassword,
      });
    }

    const [peers, pendingRequests] = await Promise.all([
      listBoundPeers(teacher.id, "teacher"),
      listPendingStudentsForTeacher(teacher.id),
    ]);
    return NextResponse.json({ ok: true, peers, pendingRequests });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "操作参数无效" },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : "操作失败，请重试";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
