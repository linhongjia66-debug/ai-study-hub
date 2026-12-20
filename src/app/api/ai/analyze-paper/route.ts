import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildPaperAnalysisSystemPrompt,
  extractJsonPayload,
  normalizeErrorType,
  normalizeSubject,
} from "@/lib/ai-prompts";
import { callDeepSeekJson, resolveAiConfig } from "@/lib/deepseek-client";
import type { PaperAnalysisRecord, PaperWeakPointItem } from "@/types/study";

export const runtime = "nodejs";

const reqSchema = z.object({
  images: z.array(z.string().min(20)).max(3).default([]),
  subjectHint: z.string().optional(),
  title: z.string().max(120).optional(),
  scoreNote: z.string().max(40).optional(),
  studentNote: z.string().max(2000).optional(),
  gradeTrack: z.enum(["middle_school", "high_school"]).default("high_school"),
});

export async function POST(req: Request) {
  try {
    const body = reqSchema.parse(await req.json());
    if (body.images.length === 0 && !body.studentNote?.trim()) {
      return NextResponse.json(
        { error: "请至少上传 1 张作业/试卷照片，或在备注中填写错题题号与失分情况。" },
        { status: 400 }
      );
    }

    const config = resolveAiConfig(req);
    const fallbackSubject = normalizeSubject(body.subjectHint, "其他");

    if (!config.apiKey) {
      const demoRecord: PaperAnalysisRecord = {
        id: `pa-demo-${Date.now()}`,
        title: body.title?.trim() || `${fallbackSubject}作业/试卷分析（演示）`,
        subject: fallbackSubject === "其他" ? "数学" : fallbackSubject,
        gradeTrack: body.gradeTrack,
        scoreNote: body.scoreNote?.trim() || undefined,
        studentNote: body.studentNote?.trim() || undefined,
        hasCorrectionMarks: Boolean(body.studentNote?.trim() || body.images.length > 0),
        warningNote: "当前处于无 Key 演示模式，返回示例薄弱点结构；配置在线 AI Key 后将结合真实卷面红笔错痕进行分析。",
        summary:
          "本次卷面失分主要集中在综合应用题与审题边界条件，基础概念题得分较稳，建议优先围绕前 2 个高权重薄弱点从题库组卷巩固。",
        weakPoints: [
          {
            subject: fallbackSubject === "其他" ? "数学" : fallbackSubject,
            topic: fallbackSubject === "物理" ? "受力分析与牛顿第二定律" : "含参二次函数与单调性区间",
            errorType: "思路方法缺失",
            questionNumbers: "第 8、15 题",
            evidence: body.studentNote?.trim() || "卷面大题步骤中断，未讨论临界情况",
            severity: "high",
            suggestion: "先画数轴或受力草图，明确分类讨论的临界点后再列式。",
          },
          {
            subject: fallbackSubject === "其他" ? "数学" : fallbackSubject,
            topic: fallbackSubject === "物理" ? "v-t 图像换向与路程计算" : "审题条件与定义域限制",
            errorType: "审题/条件遗漏",
            questionNumbers: "第 4 题",
            evidence: "漏看隐含限制条件导致结果多解或符号失误",
            severity: "medium",
            suggestion: "动笔前用红笔圈出题干中的所有限制词与单位。",
          },
        ],
        nextActions: [
          "把高权重薄弱知识点同步进「全科学情画像」",
          "在「学情画像与组卷」中按该学科薄弱点从题库匹配相似题限时重做",
        ],
        createdAt: new Date().toISOString(),
      };
      return NextResponse.json({ demo: true, record: demoRecord });
    }

    const textLines = [
      `学段：${body.gradeTrack === "middle_school" ? "初中" : "高中"}`,
      body.subjectHint && body.subjectHint !== "自动识别" ? `指定学科：${body.subjectHint}` : "学科：请从卷面自动识别",
      body.title?.trim() ? `作业/试卷标题：${body.title.trim()}` : "",
      body.scoreNote?.trim() ? `得分情况：${body.scoreNote.trim()}` : "",
      body.studentNote?.trim()
        ? `学生补充的错题题号/失分说明：\n${body.studentNote.trim()}`
        : "学生未填写额外错题备注，请严格依据卷面实际红笔打叉/扣分/订正痕迹判断。",
    ]
      .filter(Boolean)
      .join("\n");

    const userContent: unknown[] = [{ type: "text", text: textLines }];
    for (const img of body.images) {
      userContent.push({ type: "image_url", image_url: { url: img } });
    }

    const useVision = body.images.length > 0;
    const { content } = await callDeepSeekJson(
      config,
      {
        model: useVision ? config.visionModel : config.chatModel,
        temperature: 0.15,
        max_tokens: 2600,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: buildPaperAnalysisSystemPrompt() },
          { role: "user", content: useVision ? userContent : textLines },
        ],
      },
      75000
    );

    const parsed = extractJsonPayload(content) as Record<string, unknown>;
    const resolvedSubject = normalizeSubject(parsed.subject, fallbackSubject);
    const hasCorrectionMarks =
      typeof parsed.hasCorrectionMarks === "boolean"
        ? parsed.hasCorrectionMarks
        : Boolean(body.studentNote?.trim());

    const weakPoints: PaperWeakPointItem[] = Array.isArray(parsed.weakPoints)
      ? parsed.weakPoints
          .map((item) => {
            const obj = item as Record<string, unknown>;
            const wpSubj = normalizeSubject(obj.subject, resolvedSubject);
            const rawSev = String(obj.severity || "medium");
            const severity: "high" | "medium" | "low" =
              rawSev === "high" || rawSev === "low" ? rawSev : "medium";
            return {
              subject: wpSubj,
              topic: String(obj.topic || "").trim().slice(0, 80),
              errorType: normalizeErrorType(obj.errorType, wpSubj),
              questionNumbers: String(obj.questionNumbers || "").trim() || undefined,
              evidence: String(obj.evidence || "卷面综合失分迹象").trim().slice(0, 200),
              severity: hasCorrectionMarks ? severity : "low",
              suggestion: String(obj.suggestion || "围绕该知识点复盘错因并做同类变式巩固").trim(),
            };
          })
          .filter((w) => w.topic)
      : [];

    const record: PaperAnalysisRecord = {
      id: `pa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title:
        body.title?.trim() ||
        String(parsed.title || "").trim() ||
        `${resolvedSubject}试卷/作业薄弱点分析`,
      subject: resolvedSubject,
      gradeTrack: body.gradeTrack,
      scoreNote: body.scoreNote?.trim() || String(parsed.scoreNote || "").trim() || undefined,
      studentNote: body.studentNote?.trim() || undefined,
      hasCorrectionMarks,
      warningNote: String(parsed.warningNote || "").trim() || undefined,
      summary: String(parsed.summary || "已完成本次作业/试卷的薄弱点汇总。").trim(),
      weakPoints,
      nextActions: Array.isArray(parsed.nextActions)
        ? parsed.nextActions.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 5)
        : ["将薄弱知识点同步更新至全科学情画像"],
      createdAt: new Date().toISOString(),
    };

    return NextResponse.json({ demo: false, record });
  } catch (err) {
    const message = err instanceof Error ? err.message : "作业/试卷分析失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
