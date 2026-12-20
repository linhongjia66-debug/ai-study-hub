import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest } from "@/lib/server-auth";
import {
  assertTeacherBoundToStudent,
  getCloudWorkspace,
  getUserById,
  saveCloudWorkspace,
} from "@/lib/server-db";
import type { StudyWorkspaceData } from "@/types/study";

export const runtime = "nodejs";

const putSchema = z.object({
  mistakes: z.array(z.unknown()),
  practices: z.array(z.unknown()),
  threads: z.array(z.unknown()).default([]),
  scanHistory: z.array(z.unknown()).default([]),
  studyActivityDates: z.array(z.string()).optional(),
  parentMessages: z.array(z.unknown()).optional(),
  englishGradeTrack: z.enum(["middle_school", "high_school"]).optional(),
  englishErrorMemory: z.array(z.unknown()).optional(),
  essayReviews: z.array(z.unknown()).optional(),
  englishAgentMessages: z.array(z.unknown()).optional(),
  paperAnalyses: z.array(z.unknown()).optional(),
  studentProfile: z.unknown().optional(),
  assembledPapers: z.array(z.unknown()).optional(),
  settings: z.record(z.unknown()).optional(),
});

function resolveTargetStudentId(
  req: Request,
  session: { uid: string; role: "student" | "teacher" }
): string {
  const url = new URL(req.url);
  const qStudentId = url.searchParams.get("studentId")?.trim();
  if (session.role === "student") return session.uid;
  return qStudentId || "";
}

export async function GET(req: Request) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }
  const actor = await getUserById(session.uid);
  if (!actor || (actor.status && actor.status !== "active")) {
    return NextResponse.json({ error: "当前账号未激活或已暂停使用" }, { status: 403 });
  }

  const targetStudentId = resolveTargetStudentId(req, session);
  if (!targetStudentId) {
    return NextResponse.json({ error: "请先绑定并选择一名学生" }, { status: 400 });
  }

  if (session.role === "teacher") {
    const ok = await assertTeacherBoundToStudent(session.uid, targetStudentId);
    if (!ok) {
      return NextResponse.json({ error: "无权查看未绑定的学生数据" }, { status: 403 });
    }
  }

  const workspace = await getCloudWorkspace(targetStudentId);
  return NextResponse.json({ workspace, studentId: targetStudentId });
}

export async function PUT(req: Request) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }
  const actor = await getUserById(session.uid);
  if (!actor || (actor.status && actor.status !== "active")) {
    return NextResponse.json({ error: "当前账号未激活或已暂停使用" }, { status: 403 });
  }

  const targetStudentId = resolveTargetStudentId(req, session);
  if (!targetStudentId) {
    return NextResponse.json({ error: "缺少目标学生 ID" }, { status: 400 });
  }

  if (session.role === "teacher") {
    const ok = await assertTeacherBoundToStudent(session.uid, targetStudentId);
    if (!ok) {
      return NextResponse.json({ error: "无权修改未绑定的学生数据" }, { status: 403 });
    }
  }

  try {
    const body = putSchema.parse(await req.json());
    const saved = await saveCloudWorkspace(
      targetStudentId,
      body as unknown as StudyWorkspaceData,
      session.role === "teacher"
    );
    return NextResponse.json({ workspace: saved, studentId: targetStudentId });
  } catch (err) {
    const message = err instanceof Error ? err.message : "同步保存失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
