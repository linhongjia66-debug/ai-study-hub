import { NextResponse } from "next/server";
import { z } from "zod";
import { normalizeErrorType, normalizeSubject } from "@/lib/ai-prompts";
import { assembleSimilarPaper } from "@/lib/paper-assembler";
import { listQuestionBank } from "@/lib/server-db";
import type { ProfileWeaknessStat, Subject } from "@/types/study";

export const runtime = "nodejs";

const weaknessSchema = z.object({
  subject: z.string(),
  topic: z.string(),
  errorType: z.string().default("思路方法缺失"),
  weight: z.number().default(60),
  sources: z.array(z.string()).default([]),
  recommendation: z.string().default(""),
});

const reqSchema = z.object({
  targetSubject: z.string().default("全科"),
  gradeTrack: z.enum(["middle_school", "high_school"]).default("high_school"),
  weaknesses: z.array(weaknessSchema).default([]),
  customTopics: z.array(z.string()).default([]),
  count: z.number().int().min(1).max(20).default(6),
  title: z.string().max(120).optional(),
});

export async function POST(req: Request) {
  try {
    const body = reqSchema.parse(await req.json());
    const bank = await listQuestionBank();

    const targetSubject: Subject | "全科" =
      body.targetSubject === "全科"
        ? "全科"
        : normalizeSubject(body.targetSubject, "英语");

    const weaknesses: ProfileWeaknessStat[] = body.weaknesses.map((w) => {
      const subj = normalizeSubject(w.subject, "其他");
      return {
        subject: subj,
        topic: w.topic,
        errorType: normalizeErrorType(w.errorType, subj),
        weight: w.weight,
        sources: w.sources,
        recommendation: w.recommendation,
      };
    });

    const paper = assembleSimilarPaper({
      bank,
      weaknesses,
      targetSubject,
      gradeTrack: body.gradeTrack,
      customTopics: body.customTopics,
      count: body.count,
      title: body.title,
    });

    return NextResponse.json({
      paper,
      bankTotal: bank.length,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "相似题组卷失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
