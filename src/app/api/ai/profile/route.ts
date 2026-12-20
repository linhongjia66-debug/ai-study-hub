import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildStudentProfileSynthesisPrompt,
  extractJsonPayload,
} from "@/lib/ai-prompts";
import { callDeepSeekJson, resolveAiConfig } from "@/lib/deepseek-client";
import { buildLocalStudentProfile } from "@/lib/paper-assembler";
import type { StudyWorkspaceData } from "@/types/study";

export const runtime = "nodejs";

const reqSchema = z.object({
  englishGradeTrack: z.enum(["middle_school", "high_school"]).default("high_school"),
  mistakes: z.array(z.unknown()).default([]),
  englishErrorMemory: z.array(z.unknown()).default([]),
  essayReviews: z.array(z.unknown()).default([]),
  paperAnalyses: z.array(z.unknown()).default([]),
});

export async function POST(req: Request) {
  try {
    const body = reqSchema.parse(await req.json());
    const baseProfile = buildLocalStudentProfile(
      body as unknown as Pick<
        StudyWorkspaceData,
        "mistakes" | "englishGradeTrack" | "englishErrorMemory" | "essayReviews" | "paperAnalyses"
      >
    );

    const config = resolveAiConfig(req);
    if (!config.apiKey) {
      return NextResponse.json({
        demo: true,
        profile: baseProfile,
      });
    }

    // 用真实确定性统计喂给大模型润色综合诊断与周计划，杜绝编造分数和不存在的薄弱点
    const digestPayload = {
      gradeTrack: baseProfile.gradeTrack,
      weaknessesTop10: baseProfile.weaknesses.slice(0, 10),
      subjectScores: baseProfile.subjectScores,
      englishActiveErrorsCount: Array.isArray(body.englishErrorMemory)
        ? body.englishErrorMemory.length
        : 0,
      essayReviewCount: Array.isArray(body.essayReviews) ? body.essayReviews.length : 0,
      paperAnalysisCount: Array.isArray(body.paperAnalyses) ? body.paperAnalyses.length : 0,
      localSummaryHint: baseProfile.overallSummary,
      localEnglishHint: baseProfile.englishFocusSummary,
    };

    try {
      const { content } = await callDeepSeekJson(
        config,
        {
          model: config.chatModel,
          temperature: 0.25,
          max_tokens: 1400,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: buildStudentProfileSynthesisPrompt() },
            { role: "user", content: JSON.stringify(digestPayload, null, 2) },
          ],
        },
        55000
      );

      const parsed = extractJsonPayload(content) as Record<string, unknown>;
      const mergedProfile = {
        ...baseProfile,
        overallSummary: String(parsed.overallSummary || baseProfile.overallSummary).trim(),
        englishFocusSummary: String(
          parsed.englishFocusSummary || baseProfile.englishFocusSummary
        ).trim(),
        strengths:
          Array.isArray(parsed.strengths) && parsed.strengths.length > 0
            ? parsed.strengths.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 4)
            : baseProfile.strengths,
        weeklyStudyPlan:
          Array.isArray(parsed.weeklyStudyPlan) && parsed.weeklyStudyPlan.length > 0
            ? parsed.weeklyStudyPlan.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 5)
            : baseProfile.weeklyStudyPlan,
      };
      return NextResponse.json({ demo: false, profile: mergedProfile });
    } catch {
      // 模型润色超时或异常时，回退返回确定性统计画像，确保功能 100% 可用
      return NextResponse.json({ demo: false, profile: baseProfile });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "学情画像生成失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
