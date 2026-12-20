import { NextResponse } from "next/server";
import { z } from "zod";
import { normalizeErrorType, normalizeSubject } from "@/lib/ai-prompts";
import { getSessionFromRequest } from "@/lib/server-auth";
import {
  addQuestionBankItems,
  deleteQuestionBankItem,
  getUserById,
  listQuestionBank,
  type NewQuestionBankInput,
} from "@/lib/server-db";
import type { Difficulty, EnglishGradeTrack, Subject } from "@/types/study";

export const runtime = "nodejs";

const singleItemSchema = z.object({
  subject: z.string().min(1),
  gradeTrack: z.enum(["middle_school", "high_school", "all"]).default("all"),
  topic: z.string().min(1).max(120),
  tags: z.array(z.string()).optional(),
  errorTypes: z.array(z.string()).optional(),
  difficulty: z.enum(["基础巩固", "同类变式", "拔高迁移"]).default("同类变式"),
  questionType: z.string().max(32).default("综合题"),
  stem: z.string().min(2).max(5000),
  options: z.array(z.string()).optional(),
  referenceAnswer: z.string().min(1).max(3000),
  explanation: z.string().default("参考标准解析。"),
  source: z.string().max(80).optional(),
});

const postSchema = z.object({
  items: z.array(singleItemSchema).min(1).max(200),
});

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const subjectRaw = url.searchParams.get("subject")?.trim();
    const gradeTrackRaw = url.searchParams.get("gradeTrack")?.trim();
    const keyword = url.searchParams.get("keyword")?.trim() || undefined;

    const subject: Subject | "全科" | undefined =
      subjectRaw && subjectRaw !== "全科"
        ? normalizeSubject(subjectRaw, "其他")
        : undefined;
    const gradeTrack: EnglishGradeTrack | "all" | undefined =
      gradeTrackRaw === "middle_school" || gradeTrackRaw === "high_school"
        ? gradeTrackRaw
        : undefined;

    const [items, allItems] = await Promise.all([
      listQuestionBank({ subject, gradeTrack, keyword }),
      listQuestionBank(),
    ]);

    const subjectCounts: Record<string, number> = {};
    for (const q of allItems) {
      subjectCounts[q.subject] = (subjectCounts[q.subject] || 0) + 1;
    }

    return NextResponse.json({
      items,
      total: allItems.length,
      filteredTotal: items.length,
      subjectCounts,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "读取题库失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "请先以教师账号登录后导入题库" }, { status: 401 });
  }
  const actor = await getUserById(session.uid);
  if (!actor || actor.role !== "teacher" || (actor.status && actor.status !== "active")) {
    return NextResponse.json({ error: "仅有效教师账号可向题库录入或导入题目" }, { status: 403 });
  }

  try {
    const body = postSchema.parse(await req.json());
    const normalizedInputs: NewQuestionBankInput[] = body.items.map((item) => {
      const subject = normalizeSubject(item.subject, "其他");
      return {
        subject,
        gradeTrack: item.gradeTrack,
        topic: item.topic,
        tags: item.tags,
        errorTypes: Array.isArray(item.errorTypes)
          ? item.errorTypes.map((e) => normalizeErrorType(e, subject))
          : [],
        difficulty: item.difficulty as Difficulty,
        questionType: item.questionType,
        stem: item.stem,
        options: item.options,
        referenceAnswer: item.referenceAnswer,
        explanation: item.explanation,
        source: item.source,
      };
    });

    const created = await addQuestionBankItems(normalizedInputs, actor.displayName);
    return NextResponse.json({
      addedCount: created.length,
      items: created,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "导入题库失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }
  const actor = await getUserById(session.uid);
  if (!actor || actor.role !== "teacher" || (actor.status && actor.status !== "active")) {
    return NextResponse.json({ error: "仅教师账号可删除题库题目" }, { status: 403 });
  }

  const url = new URL(req.url);
  const id = url.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "缺少题目 ID" }, { status: 400 });
  }

  await deleteQuestionBankItem(id);
  return NextResponse.json({ ok: true });
}
