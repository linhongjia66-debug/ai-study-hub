import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildGenerateSystemPrompt,
  extractJsonPayload,
  normalizeSubject,
} from "@/lib/ai-prompts";
import { callDeepSeekJson, resolveAiConfig } from "@/lib/deepseek-client";
import type { Difficulty, GeneratedQuestion, Subject } from "@/types/study";

const reqSchema = z.object({
  subject: z.string().default("物理"),
  topic: z.string().min(1).max(200),
  sourceMistakeStems: z.array(z.string()).default([]),
  errorReasons: z.array(z.string()).default([]),
  fromMistakeId: z.string().optional(),
  difficulty: z.enum(["基础巩固", "同类变式", "拔高迁移"]).default("同类变式"),
  count: z.number().int().min(1).max(3).default(2),
});

const rawQuestionSchema = z.object({
  subject: z.unknown().optional(),
  topic: z.string().optional(),
  difficulty: z.string().optional(),
  stem: z.string().min(1),
  hints: z.array(z.string()).min(1),
  referenceAnswer: z.string().min(1),
  explanation: z.string().min(1),
});

function buildDemoGeneratedQuestions(
  subject: Subject,
  topic: string,
  difficulty: Difficulty,
  count: number,
  fromMistakeId?: string
): GeneratedQuestion[] {
  const pool: Omit<GeneratedQuestion, "id" | "createdAt">[] = [
    {
      fromMistakeId,
      subject,
      topic,
      difficulty,
      stem: `【演示出题 · ${difficulty}】针对「${topic}」：物体沿直线运动，$0\\sim 2\\,\\text{s}$ 以 $v=-3\\,\\text{m/s}$ 匀速运动；$2\\sim 4\\,\\text{s}$ 速度均匀从 $-3\\,\\text{m/s}$ 变为 $+3\\,\\text{m/s}$。求 $0\\sim 4\\,\\text{s}$ 的合位移、总路程与换向时刻。`,
      hints: [
        "先找出速度从负变正、恰好等于 $0$ 的时刻，把整个运动分成三段。",
        "$0\\sim 2\\,\\text{s}$ 是矩形面积，$2\\sim 3\\,\\text{s}$ 和 $3\\sim 4\\,\\text{s}$ 是两个三角形面积；位移带符号相加，路程取绝对值相加。",
        "前 $2\\,\\text{s}$ 位移 $-6\\,\\text{m}$；$2\\sim 3\\,\\text{s}$ 位移 $-1.5\\,\\text{m}$，$3\\sim 4\\,\\text{s}$ 位移 $+1.5\\,\\text{m}$。试着合并合位移与总路程。",
      ],
      referenceAnswer: "合位移 $-6\\,\\text{m}$，总路程 $9\\,\\text{m}$，换向时刻 $t=3\\,\\text{s}$。",
      explanation:
        "后 $2\\,\\text{s}$ 正负三角形位移恰好抵消，所以合位移等于前 $2\\,\\text{s}$ 的 $-6\\,\\text{m}$；但路程不能抵消，为 $6 + 1.5 + 1.5 = 9\\,\\text{m}$。",
      hintsUsed: 0,
    },
    {
      fromMistakeId,
      subject,
      topic,
      difficulty,
      stem: `【演示出题 · ${difficulty}】针对「${topic}」：某质点先向北走 $12\\,\\text{m}$ 用时 $4\\,\\text{s}$，紧接着折返向南走 $8\\,\\text{m}$ 用时 $4\\,\\text{s}$。取向北为正方向，求全过程的平均速度与平均速率。`,
      hints: [
        "区分平均速度（位移/总时间）与平均速率（路程/总时间）。",
        "取向北为正，向南的 $8\\,\\text{m}$ 位移为 $-8\\,\\text{m}$；总时间是 $4+4=8\\,\\text{s}$。",
        "总位移 $=12-8=4\\,\\text{m}$，总路程 $=12+8=20\\,\\text{m}$，再分别除以 $8\\,\\text{s}$。",
      ],
      referenceAnswer: "平均速度 $0.5\\,\\text{m/s}$（向北），平均速率 $2.5\\,\\text{m/s}$。",
      explanation:
        "平均速度 $\\bar{v} = \\frac{4}{8} = 0.5\\,\\text{m/s}$；平均速率 $\\bar{v}_{\\text{率}} = \\frac{20}{8} = 2.5\\,\\text{m/s}$。",
      hintsUsed: 0,
    },
    {
      fromMistakeId,
      subject,
      topic,
      difficulty,
      stem: `【演示出题 · ${difficulty}】针对「${topic}」：已知二次函数 $g(x)=x^2-4ax+1$ 在区间 $[2,5]$ 上单调递增，求实数 $a$ 的取值范围。`,
      hints: [
        "先写出开口向上二次函数的对称轴方程 $x = -\\frac{b}{2a}$。",
        "函数在 $[2a,+\\infty)$ 上递增，要求 $[2,5]$ 完全落在这个递增区间内。",
        "画数轴可得对称轴 $2a \\le 2$，解出 $a$ 即可。",
      ],
      referenceAnswer: "$a \\le 1$",
      explanation: "对称轴为 $x=2a$，开口向上，递增区间 $[2a,+\\infty)$ 包含 $[2,5]$，故 $2a \\le 2 \\Rightarrow a \\le 1$。",
      hintsUsed: 0,
    },
  ];

  const nowIso = new Date().toISOString();
  return pool.slice(0, count).map((item, idx) => ({
    ...item,
    id: `gen-demo-${Date.now()}-${idx}`,
    createdAt: nowIso,
  }));
}

export async function POST(req: Request) {
  try {
    const body = reqSchema.parse(await req.json());
    const config = resolveAiConfig(req);
    const subject = normalizeSubject(body.subject, "物理");

    if (!config.apiKey) {
      return NextResponse.json({
        demo: true,
        model: "demo-generator",
        notice: "当前处于无 Key 演示模式，已生成示例变式题；配置 DeepSeek API Key 后将按你的真实错题实时命题。",
        questions: buildDemoGeneratedQuestions(
          subject,
          body.topic,
          body.difficulty,
          body.count,
          body.fromMistakeId
        ),
      });
    }

    const userPrompt = [
      `学科：${subject}`,
      `核心知识点：${body.topic}`,
      `目标难度：${body.difficulty}`,
      `出题数量：${body.count} 道`,
      body.sourceMistakeStems.length
        ? `参考原错题：\n${body.sourceMistakeStems.map((s, i) => `${i + 1}. ${s}`).join("\n")}`
        : "",
      body.errorReasons.length
        ? `学生历史易错卡点：\n${body.errorReasons.map((r, i) => `${i + 1}. ${r}`).join("\n")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    let content = "";
    try {
      const primary = await callDeepSeekJson(
        config,
        {
          model: config.chatModel,
          messages: [
            { role: "system", content: buildGenerateSystemPrompt(body.count, body.difficulty) },
            { role: "user", content: userPrompt },
          ],
          response_format: { type: "json_object" },
          thinking: { type: "disabled" },
          max_tokens: 8192,
        },
        75000
      );
      content = primary.content;
    } catch {
      // 若所选模型不支持 thinking 参数或偶发空内容，回退至 vision/flash 快速模型稳定生成 JSON
      const fallback = await callDeepSeekJson(
        config,
        {
          model: config.visionModel,
          messages: [
            { role: "system", content: buildGenerateSystemPrompt(body.count, body.difficulty) },
            { role: "user", content: userPrompt },
          ],
          response_format: { type: "json_object" },
          thinking: { type: "disabled" },
          max_tokens: 8192,
        },
        75000
      );
      content = fallback.content;
    }

    const parsed = extractJsonPayload<{ questions?: unknown[] } | unknown[]>(content);
    const list = Array.isArray(parsed) ? parsed : parsed?.questions;
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error("AI 未返回有效的题目列表，请重试。");
    }

    const nowIso = new Date().toISOString();
    const questions: GeneratedQuestion[] = list
      .map((raw, idx): GeneratedQuestion | null => {
        const res = rawQuestionSchema.safeParse(raw);
        if (!res.success) return null;
        const d = res.data;
        return {
          id: `gen-${Date.now()}-${idx}`,
          fromMistakeId: body.fromMistakeId,
          subject: normalizeSubject(d.subject, subject),
          topic: (d.topic || body.topic).trim(),
          difficulty: body.difficulty,
          stem: d.stem.trim(),
          hints: d.hints.slice(0, 3),
          referenceAnswer: d.referenceAnswer.trim(),
          explanation: d.explanation.trim(),
          hintsUsed: 0,
          createdAt: nowIso,
        };
      })
      .filter((x): x is GeneratedQuestion => x !== null);

    if (!questions.length) {
      throw new Error("生成题目格式解析失败，请重试。");
    }

    return NextResponse.json({
      demo: false,
      model: config.chatModel,
      questions,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "AI 出题失败，请重试";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
