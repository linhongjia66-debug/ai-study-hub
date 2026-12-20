import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest } from "@/lib/server-auth";
import {
  createStudentByTeacher,
  getUserById,
  listBoundPeers,
  listPendingStudentsForTeacher,
} from "@/lib/server-db";

export const runtime = "nodejs";

const createSchema = z.object({
  username: z.string().trim().min(2, "账号至少 2 个字符").max(32, "账号最多 32 个字符"),
  displayName: z.string().trim().min(1, "请填写学生姓名").max(32, "姓名最多 32 个字符"),
  password: z.string().min(4, "初始密码至少 4 位").max(64, "密码最多 64 位"),
});

async function requireActiveTeacher(req: Request) {
  const session = getSessionFromRequest(req);
  if (!session || session.role !== "teacher") {
    return null;
  }
  const teacher = await getUserById(session.uid);
  if (!teacher || teacher.role !== "teacher" || (teacher.status && teacher.status !== "active")) {
    return null;
  }
  return teacher;
}

export async function GET(req: Request) {
  const teacher = await requireActiveTeacher(req);
  if (!teacher) {
    return NextResponse.json({ error: "仅已登录的教师可访问学生账号管理" }, { status: 401 });
  }

  const [peers, pendingRequests] = await Promise.all([
    listBoundPeers(teacher.id, "teacher"),
    listPendingStudentsForTeacher(teacher.id),
  ]);
  return NextResponse.json({ peers, pendingRequests });
}

export async function POST(req: Request) {
  const teacher = await requireActiveTeacher(req);
  if (!teacher) {
    return NextResponse.json({ error: "仅已登录的教师可创建学生账号" }, { status: 401 });
  }

  try {
    const body = createSchema.parse(await req.json());
    const created = await createStudentByTeacher({
      teacherId: teacher.id,
      username: body.username,
      displayName: body.displayName,
      password: body.password,
    });
    const [peers, pendingRequests] = await Promise.all([
      listBoundPeers(teacher.id, "teacher"),
      listPendingStudentsForTeacher(teacher.id),
    ]);
    return NextResponse.json({
      user: created.user,
      peer: created.peer,
      peers,
      pendingRequests,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || "请检查学生账号信息是否完整" },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : "创建学生账号失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
