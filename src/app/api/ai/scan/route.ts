import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildScanSystemPrompt,
  extractJsonPayload,
  normalizeErrorType,
  normalizeSubject,
} from "@/lib/ai-prompts";
import { callDeepSeekJson, resolveAiConfig } from "@/lib/deepseek-client";
import { DEMO_SCAN_CANDIDATES } from "@/lib/seed-data";
import type { ScannedCandidate } from "@/types/study";

const reqSchema = z.object({
  imageDataUrl: z.string().min(30),
  subjectHint: z.string().optional(),
  extraNote: z.string().max(400).optional(),
});

const rawItemSchema = z.object({
  subject: z.unknown().optional(),
  topic: z.string().optional(),
  stem: z.string().min(1),
  studentAnswer: z.string().optional(),
  correctAnswer: z.string().optional(),
  analysis: z.string().optional(),
  errorType: z.unknown().optional(),
  errorReason: z.string().optional(),
  isWrong: z.boolean().optional(),
});

export async function POST(req: Request) {
  try {
    const body = reqSchema.parse(await req.json());
    const config = resolveAiConfig(req);

    // 未配置 Key 时走内置脱敏演示识别结果
    if (!config.apiKey) {
      return NextResponse.json({
        demo: true,
        model: "demo-vision",
        notice: "当前未配置 DeepSeek API Key，已返回示例识卷结果供体验；配置 Key 后将真实识别你的作业照片。",
        items: DEMO_SCAN_CANDIDATES.map((item, idx) => ({
          ...item,
          tempId: `demo-scan-${Date.now()}-${idx}`,
        })),
      });
    }

    const userText = [
      "请识别这张作业/试卷照片中的题目（重点提取错题或学生作答有误/未完成的题），并按 JSON 格式输出。",
      body.extraNote ? `学生补充说明：${body.extraNote}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const { content } = await callDeepSeekJson(
      config,
      {
        model: config.visionModel,
        messages: [
          { role: "system", content: buildScanSystemPrompt(body.subjectHint) },
          {
            role: "user",
            content: [
              { type: "text", text: userText },
              {
                type: "image_url",
                image_url: {
                  url: body.imageDataUrl,
                  detail: "high",
                },
              },
            ],
          },
        ],
        response_format: { type: "json_object" },
        thinking: { type: "disabled" },
        max_tokens: 8192,
      },
      90000
    );

    const parsed = extractJsonPayload<{ items?: unknown[] } | unknown[]>(content);
    const list = Array.isArray(parsed) ? parsed : parsed?.items;
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error("未在照片中识别到清晰的题目，请尽量正拍、对焦后重试。");
    }

    const items: ScannedCandidate[] = list
      .map((raw, idx) => {
        const res = rawItemSchema.safeParse(raw);
        if (!res.success) return null;
        const d = res.data;
        const isWrong = d.isWrong ?? true;
        return {
          tempId: `scan-${Date.now()}-${idx}`,
          selected: isWrong,
          subject: normalizeSubject(d.subject, normalizeSubject(body.subjectHint, "物理")),
          topic: (d.topic || "待补充知识点").trim(),
          stem: d.stem.trim(),
          studentAnswer: (d.studentAnswer || "未识别到手写答案").trim(),
          correctAnswer: (d.correctAnswer || "待核对").trim(),
          analysis: (d.analysis || "请使用 DeepSeek 问答进一步展开解析。").trim(),
          errorType: normalizeErrorType(d.errorType),
          errorReason: (d.errorReason || "待复核具体错因").trim(),
          isWrong,
        };
      })
      .filter((x): x is ScannedCandidate => x !== null);

    if (items.length === 0) {
      throw new Error("题目结构解析失败，请重新拍照或缩小单次拍摄范围。");
    }

    return NextResponse.json({
      demo: false,
      model: config.visionModel,
      items,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "识卷失败，请重试";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
