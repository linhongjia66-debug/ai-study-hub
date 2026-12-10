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
  contextImageDataUrl: z.string().min(30).optional(),
  subjectHint: z.string().optional(),
  extraNote: z.string().max(400).optional(),
  scanScope: z.enum(["wrong_only", "cropped_focus", "all"]).default("wrong_only"),
  penConvention: z
    .enum([
      "black_answer_red_correction",
      "blue_answer_red_correction",
      "no_color_distinction",
    ])
    .default("black_answer_red_correction"),
  regionId: z.string().optional(),
  ocrText: z.string().max(4000).optional(),
  solveMode: z.enum(["fast", "deep"]).default("fast"),
});

const rawItemSchema = z.object({
  subject: z.unknown().optional(),
  topic: z.string().optional(),
  stem: z.string().min(1),
  studentAnswer: z.string().optional(),
  correctionNote: z.string().optional(),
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
      const demoPool = body.regionId
        ? DEMO_SCAN_CANDIDATES.filter((c) => c.regionId === body.regionId)
        : DEMO_SCAN_CANDIDATES;
      const pickedDemo = demoPool.length > 0 ? demoPool : [DEMO_SCAN_CANDIDATES[0]];
      return NextResponse.json({
        demo: true,
        model: "demo-vision",
        skippedCorrectCount: 0,
        notice:
          "当前未配置 DeepSeek API Key，已返回示例识卷结果供体验；配置 Key 后将真实识别你的作业照片。",
        items: pickedDemo.map((item, idx) => ({
          ...item,
          regionId: body.regionId || item.regionId,
          tempId: `demo-scan-${Date.now()}-${idx}`,
        })),
      });
    }

    const hasContextImage =
      body.scanScope === "cropped_focus" &&
      Boolean(body.contextImageDataUrl) &&
      body.contextImageDataUrl !== body.imageDataUrl;

    const userText = [
      body.scanScope === "cropped_focus"
        ? hasContextImage
          ? "请精准识读并解答【图 1（目标单题高清裁剪图）】对应的这道题。若图 1 边缘轻微裁掉了末尾选项（A/B/C/D）或紧邻的配图（如图甲/图乙），请务必从【图 2（整页原图）】定位同一道题补全完整信息后再严谨推导作答（先写分步推导与单位/数量级验算，再输出最终答案）。返回标准 JSON。"
          : "请精准识读并解答这张学生框选出的单题图片（只解画面内的目标题目；先写分步推导与单位/数量级验算，再输出最终答案），返回标准 JSON。"
        : body.scanScope === "wrong_only"
          ? "请识别这张作业/试卷照片中的错题、订正题或未完成题（跳过已打勾做对的题；先分步推导验算再定答案），按 JSON 格式输出。"
          : "请识别这张作业/试卷照片中的所有完整题目（先分步推导验算再定答案），按 JSON 格式输出。",
      body.ocrText?.trim()
        ? `【读光 OCR 预识别文字（供核对数字/指数，若与图片不符以图片为准）】\n${body.ocrText.trim()}`
        : "",
      body.extraNote ? `用户筛选/补充要求（务必严格遵守）：${body.extraNote}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const userContent: Array<
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string; detail: "auto" | "high" } }
    > = [
      { type: "text", text: userText },
      {
        type: "image_url",
        image_url: {
          url: body.imageDataUrl,
          detail: body.solveMode === "deep" ? "high" : "auto",
        },
      },
    ];

    if (hasContextImage && body.contextImageDataUrl) {
      userContent.push({
        type: "image_url",
        image_url: {
          url: body.contextImageDataUrl,
          detail: "auto",
        },
      });
    }

    const requestPayload: Record<string, unknown> = {
      model: config.visionModel,
      temperature: 0,
      messages: [
        {
          role: "system",
          content: buildScanSystemPrompt(
            body.subjectHint,
            body.scanScope,
            body.penConvention,
            body.extraNote,
            hasContextImage
          ),
        },
        {
          role: "user",
          content: userContent,
        },
      ],
      response_format: { type: "json_object" },
      max_tokens: body.solveMode === "deep" ? 16384 : 4096,
    };

    if (body.solveMode === "fast") {
      requestPayload.thinking = { type: "disabled" };
    }

    const { content } = await callDeepSeekJson(
      config,
      requestPayload,
      body.solveMode === "deep" ? 110000 : 65000
    );

    const parsed = extractJsonPayload<{ items?: unknown[] } | unknown[]>(content);
    const list = Array.isArray(parsed) ? parsed : parsed?.items;
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error("未在照片中识别到符合条件的题目，可以尝试框选单题或调整识别范围。");
    }

    const mapped: ScannedCandidate[] = list
      .map((raw, idx): ScannedCandidate | null => {
        const res = rawItemSchema.safeParse(raw);
        if (!res.success) return null;
        const d = res.data;
        const subject = normalizeSubject(
          d.subject,
          normalizeSubject(body.subjectHint, "物理")
        );
        const isWrong = d.isWrong ?? true;
        return {
          tempId: `scan-${Date.now()}-${idx}`,
          regionId: body.regionId,
          selected: body.scanScope === "cropped_focus" ? true : isWrong,
          subject,
          topic: (d.topic || "待补充知识点").trim(),
          stem: d.stem.trim(),
          studentAnswer: (d.studentAnswer || "未作答 / 未识别到手写").trim(),
          correctionNote: (d.correctionNote || "").trim() || undefined,
          correctAnswer: (d.correctAnswer || "待核对").trim(),
          analysis: (d.analysis || "请使用 DeepSeek 问答进一步展开解析。").trim(),
          errorType: normalizeErrorType(d.errorType, subject),
          errorReason: (d.errorReason || "待复核具体错因").trim(),
          isWrong,
        };
      })
      .filter((x): x is ScannedCandidate => x !== null);

    if (mapped.length === 0) {
      throw new Error("题目结构解析失败，请重新拍照或手动框选单道题。");
    }

    let finalItems = mapped;
    let skippedCorrectCount = 0;

    if (body.scanScope === "wrong_only") {
      const wrongOnes = mapped.filter((x) => x.isWrong);
      if (wrongOnes.length > 0 && wrongOnes.length < mapped.length) {
        skippedCorrectCount = mapped.length - wrongOnes.length;
        finalItems = wrongOnes;
      }
    }

    return NextResponse.json({
      demo: false,
      model: config.visionModel,
      skippedCorrectCount,
      items: finalItems,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "识卷失败，请重试";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
