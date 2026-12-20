import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/server-auth";
import {
  assertTeacherBoundToStudent,
  ensureParentShareCode,
  getParentShareCode,
  revokeParentShareCode,
} from "@/lib/server-db";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }

  const url = new URL(req.url);
  let targetStudentId = session.uid;

  if (session.role === "teacher") {
    targetStudentId = (url.searchParams.get("studentId") || "").trim();
    if (!targetStudentId) {
      return NextResponse.json({ error: "请先选择一名已绑定学生" }, { status: 400 });
    }
    const ok = await assertTeacherBoundToStudent(session.uid, targetStudentId);
    if (!ok) {
      return NextResponse.json({ error: "无权获取未绑定学生的家长查看码" }, { status: 403 });
    }
  }

  const shareCode = await getParentShareCode(targetStudentId);
  return NextResponse.json({ shareCode });
}

export async function POST(req: Request) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }

  let body: { rotate?: boolean; studentId?: string } = {};
  try {
    body = (await req.json()) as { rotate?: boolean; studentId?: string };
  } catch {
    body = {};
  }

  let targetStudentId = session.uid;
  let allowRotate = Boolean(body.rotate);

  if (session.role === "teacher") {
    targetStudentId = (body.studentId || "").trim();
    if (!targetStudentId) {
      return NextResponse.json({ error: "缺少学生 ID" }, { status: 400 });
    }
    const ok = await assertTeacherBoundToStudent(session.uid, targetStudentId);
    if (!ok) {
      return NextResponse.json({ error: "无权为未绑定学生生成家长链接" }, { status: 403 });
    }
    // 老师端仅可确保已生成，不可强制重置学生已发给家长的旧查看码
    allowRotate = false;
  }

  const shareCode = await ensureParentShareCode(targetStudentId, allowRotate);
  return NextResponse.json({ shareCode });
}

export async function DELETE(req: Request) {
  const session = getSessionFromRequest(req);
  if (!session || session.role !== "student") {
    return NextResponse.json({ error: "仅学生本人可关闭家长查看码" }, { status: 403 });
  }
  await revokeParentShareCode(session.uid);
  return NextResponse.json({ ok: true, shareCode: null });
}
