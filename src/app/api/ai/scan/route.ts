import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildScanSystemPrompt,
  enforceBlankAnswerErrorType,
  extractJsonPayload,
  normalizeErrorType,
  normalizeSubject,
} from "@/lib/ai-prompts";
import {
  callDeepSeekJsonStream,
  resolveAiConfig,
  type StreamJsonProgress,
} from "@/lib/deepseek-client";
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
  stream: z.boolean().optional(),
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

type ScanRequestBody = z.infer<typeof reqSchema>;

function buildScanResultPayload(
  content: string,
  body: ScanRequestBody,
  model: string
) {
  const parsed = extractJsonPayload<{ items?: unknown[] } | unknown[]>(content);
  const list = Array.isArray(parsed) ? parsed : parsed?.items;
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error("未在照片中识别到符合条件的题目，可以尝试框选单题或调整识别范围。");
  }

  const fallbackSubject = normalizeSubject(body.subjectHint, "其他");

  const mapped: ScannedCandidate[] = list
    .map((raw, idx): ScannedCandidate | null => {
      const res = rawItemSchema.safeParse(raw);
      if (!res.success) return null;
      const d = res.data;
      const subject = normalizeSubject(d.subject, fallbackSubject);
      const isWrong = d.isWrong ?? true;
      const studentAnswer = (d.studentAnswer || "未作答 / 未识别到手写").trim();
      const correctionNote = (d.correctionNote || "").trim() || undefined;
      const errorType = enforceBlankAnswerErrorType(
        studentAnswer,
        normalizeErrorType(d.errorType, subject),
        correctionNote
      );
      return {
        tempId: `scan-${Date.now()}-${idx}`,
        regionId: body.regionId,
        selected: body.scanScope === "cropped_focus" ? true : isWrong,
        subject,
        topic: (d.topic || "待补充知识点").trim(),
        stem: d.stem.trim(),
        studentAnswer,
        correctionNote,
        correctAnswer: (d.correctAnswer || "待核对").trim(),
        analysis: (d.analysis || "请使用 AI 导师进一步展开解析。").trim(),
        errorType,
        errorReason: (d.errorReason || "待复核具体错因").trim(),
        isWrong,
        solveModeUsed: body.solveMode,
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

  return {
    demo: false,
    model,
    skippedCorrectCount,
    items: finalItems,
  };
}

export async function POST(req: Request) {
  try {
    const body = reqSchema.parse(await req.json());
    const config = resolveAiConfig(req);
    const wantsStream =
      body.stream === true ||
      (req.headers.get("accept") || "").toLowerCase().includes("text/event-stream");

    // 未配置 Key 时走内置脱敏演示识别结果
    if (!config.apiKey) {
      const demoPool = body.regionId
        ? DEMO_SCAN_CANDIDATES.filter((c) => c.regionId === body.regionId)
        : DEMO_SCAN_CANDIDATES;
      const pickedDemo = demoPool.length > 0 ? demoPool : [DEMO_SCAN_CANDIDATES[0]];
      const demoPayload = {
        demo: true,
        model: "demo-vision",
        skippedCorrectCount: 0,
        notice:
          "当前未配置 AI API Key，已返回示例识卷结果供体验；配置 Key 后将真实识别你的作业照片。",
        items: pickedDemo.map((item, idx) => ({
          ...item,
          regionId: body.regionId || item.regionId,
          tempId: `demo-scan-${Date.now()}-${idx}`,
          solveModeUsed: body.solveMode,
        })),
      };
      if (wantsStream) {
        const enc = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              enc.encode(`data: ${JSON.stringify({ type: "result", payload: demoPayload })}\n\n`)
            );
            controller.enqueue(enc.encode("data: [DONE]\n\n"));
            controller.close();
          },
        });
        return new Response(stream, {
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
          },
        });
      }
      return NextResponse.json(demoPayload);
    }

    const hasContextImage =
      body.scanScope === "cropped_focus" &&
      Boolean(body.contextImageDataUrl) &&
      body.contextImageDataUrl !== body.imageDataUrl;
    const trimmedOcr = (body.ocrText || "").trim();
    const hasOcrText = trimmedOcr.length >= 12;

    const userText = [
      body.scanScope === "cropped_focus"
        ? hasContextImage
          ? "请精准识读并解答【图 1（目标单题裁剪图）】对应的这道题。若图 1 边缘轻微裁掉了末尾选项（A/B/C/D）或紧邻的配图，请从【图 2（整页原图）】补全完整信息后再严谨推导作答（先在 analysis 中分步验算，再输出与之完全一致的 correctAnswer）。返回标准 JSON。"
          : "请精准识读并解答这张学生框选出的单题图片（只解画面内的目标题目；先分步验算再定答案，确保选项字母与结论完全一致），返回标准 JSON。"
        : body.scanScope === "wrong_only"
          ? "请识别这张作业/试卷照片中的错题、订正题或未完成题（跳过已打勾做对的题；先分步推导验算再定答案），按 JSON 格式输出。"
          : "请识别这张作业/试卷照片中的所有完整题目（先分步推导验算再定答案），按 JSON 格式输出。",
      hasOcrText
        ? `【读光 OCR 预识别文字（供核对题干与数字，若与图片不符以图片为准）】\n${trimmedOcr}`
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

    // 准确率 × 速度 × 成本平衡配置：
    // 1) 固定 seed + temperature=0 + top_p=0.01，显著压低多次解析答案漂移；
    // 2) 极速模式保留轻量思考预算（640 tokens）做关键推导与选项验算，避免“无思考瞎蒙导致答案反复变”；
    // 3) 深度模式使用高分辨率 + 原图上下文 + 3072 思考预算，专攻压轴大题且防止无限绕圈烧钱。
    const requestPayload: Record<string, unknown> = {
      model: config.visionModel,
      temperature: 0,
      top_p: 0.01,
      seed: 42,
      messages: [
        {
          role: "system",
          content: buildScanSystemPrompt(
            body.subjectHint,
            body.scanScope,
            body.penConvention,
            body.extraNote,
            hasContextImage,
            hasOcrText,
            body.solveMode
          ),
        },
        {
          role: "user",
          content: userContent,
        },
      ],
      response_format: { type: "json_object" },
      thinking:
        body.solveMode === "deep"
          ? { type: "enabled", budget_tokens: 3072 }
          : { type: "enabled", budget_tokens: 640 },
      max_tokens: body.solveMode === "deep" ? 8192 : 3072,
    };

    const timeoutMs = body.solveMode === "deep" ? 110000 : 65000;

    if (wantsStream) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const sendEvent = (obj: Record<string, unknown>) => {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
          };
          try {
            sendEvent({
              type: "progress",
              phase: "thinking",
              reasoningChars: 0,
              contentChars: 0,
            });
            const { content } = await callDeepSeekJsonStream(
              config,
              requestPayload,
              timeoutMs,
              (progress: StreamJsonProgress) => {
                sendEvent({ type: "progress", ...progress });
              }
            );
            const resultPayload = buildScanResultPayload(content, body, config.visionModel);
            sendEvent({ type: "result", payload: resultPayload });
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          } catch (err) {
            const message = err instanceof Error ? err.message : "识卷失败，请重试";
            sendEvent({ type: "error", error: message });
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          } finally {
            controller.close();
          }
        },
      });
      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
        },
      });
    }

    const { content } = await callDeepSeekJsonStream(config, requestPayload, timeoutMs);
    const resultPayload = buildScanResultPayload(content, body, config.visionModel);
    return NextResponse.json(resultPayload);
  } catch (err) {
    const message = err instanceof Error ? err.message : "识卷失败，请重试";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
