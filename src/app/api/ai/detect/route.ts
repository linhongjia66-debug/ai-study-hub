import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildDetectRegionsSystemPrompt,
  extractJsonPayload,
  normalizeSubject,
} from "@/lib/ai-prompts";
import { callAliyunEduPaperCut, resolveAliyunOcrConfig } from "@/lib/aliyun-ocr";
import { callDeepSeekJson, resolveAiConfig } from "@/lib/deepseek-client";
import {
  consolidateDetectedRegions,
  expandRegionBoxesSafely,
} from "@/lib/region-utils";
import { DEMO_DETECTED_REGIONS } from "@/lib/seed-data";
import type { DetectedQuestionRegion } from "@/types/study";

const reqSchema = z.object({
  imageDataUrl: z.string().min(30),
  penConvention: z
    .enum([
      "black_answer_red_correction",
      "blue_answer_red_correction",
      "no_color_distinction",
    ])
    .default("black_answer_red_correction"),
  subjectHint: z.string().optional(),
});

const rawRegionSchema = z.object({
  indexLabel: z.string().optional(),
  bbox: z.array(z.number()).length(4),
  summary: z.string().optional(),
  subject: z.unknown().optional(),
  statusGuess: z
    .enum(["wrong", "corrected", "unanswered", "correct", "unknown"])
    .optional(),
  hasRedMark: z.boolean().optional(),
  hasOptions: z.boolean().optional(),
  hasDiagram: z.boolean().optional(),
});

function clampBox(raw: number[]) {
  const x = Math.max(0, Math.min(0.95, Number(raw[0]) || 0));
  const y = Math.max(0, Math.min(0.95, Number(raw[1]) || 0));
  const w = Math.max(0.05, Math.min(1 - x, Number(raw[2]) || 0.2));
  const h = Math.max(0.05, Math.min(1 - y, Number(raw[3]) || 0.15));
  return { x, y, width: w, height: h };
}

export async function POST(req: Request) {
  try {
    const body = reqSchema.parse(await req.json());
    const config = resolveAiConfig(req);
    const aliyunConfig = resolveAliyunOcrConfig(req);

    // 1. 优先走阿里云读光 OCR「试卷切题识别」（像素级精准框 + 自带题干 OCR，免花视觉大模型切题费）
    let aliyunFallbackNote = "";
    if (aliyunConfig) {
      try {
        const aliRes = await callAliyunEduPaperCut(aliyunConfig, body.imageDataUrl, {
          cutType: "question",
          imageType: "photo",
          subject: body.subjectHint,
        });
        if (aliRes.regions.length > 0) {
          return NextResponse.json({
            demo: false,
            detector: "aliyun_ocr",
            model: "aliyun-duguang-edu-paper-cut",
            notice: `已由阿里云读光 OCR 精准切出 ${aliRes.regions.length} 道题（点任意题号按需解析）`,
            regions: aliRes.regions,
          });
        }
        aliyunFallbackNote = "阿里云读光 OCR 未在画面中识别出题目框，已自动改用视觉模型切题。";
      } catch (aliErr) {
        const errMsg = aliErr instanceof Error ? aliErr.message : "调用失败";
        aliyunFallbackNote = `阿里云切题暂不可用（${errMsg.slice(0, 60)}），已自动回退视觉模型切题。`;
      }
    }

    if (!config.apiKey) {
      return NextResponse.json({
        demo: true,
        detector: "demo",
        model: "demo-detector",
        notice:
          aliyunFallbackNote ||
          "演示模式：已自动切出示例作业的 2 道题目框，点击任意题框可秒看解析。",
        regions: DEMO_DETECTED_REGIONS,
      });
    }

    const { content } = await callDeepSeekJson(
      config,
      {
        model: config.visionModel,
        temperature: 0,
        messages: [
          {
            role: "system",
            content: buildDetectRegionsSystemPrompt(body.penConvention),
          },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "请精准识别这张作业/试卷/教材照片中的每道独立完整题目边界框（bbox）：连续独立题号（如 2-1、2-2、2-3… 或 1.、2.、3.…）必须逐题单框，严禁多题合并；选择题包全 A/B/C/D 选项，紧邻配图包入本题，双栏严禁跨栏。只返回 JSON。",
              },
              {
                type: "image_url",
                image_url: { url: body.imageDataUrl, detail: "auto" },
              },
            ],
          },
        ],
        response_format: { type: "json_object" },
        thinking: { type: "disabled" },
        max_tokens: 2048,
      },
      60000
    );

    const parsed = extractJsonPayload<{ regions?: unknown[] } | unknown[]>(content);
    const list = Array.isArray(parsed) ? parsed : parsed?.regions;
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error("未能切出清晰题目框，可以尝试在原图上直接手动框选，或点「直接识别整图」。");
    }

    const regions: DetectedQuestionRegion[] = list
      .map((raw, idx): DetectedQuestionRegion | null => {
        const res = rawRegionSchema.safeParse(raw);
        if (!res.success) return null;
        const d = res.data;
        const statusGuess = d.statusGuess || "unknown";
        return {
          id: `reg-${Date.now()}-${idx}`,
          indexLabel: (d.indexLabel || `第 ${idx + 1} 题`).trim(),
          bbox: clampBox(d.bbox),
          summary: (d.summary || `题目 ${idx + 1}`).trim().slice(0, 60),
          subject: normalizeSubject(d.subject, "物理"),
          statusGuess,
          hasRedMark: d.hasRedMark ?? (statusGuess === "wrong" || statusGuess === "corrected"),
          hasOptions: d.hasOptions,
          hasDiagram: d.hasDiagram,
          source: "vision_llm",
        };
      })
      .filter((x): x is DetectedQuestionRegion => x !== null);

    if (regions.length === 0) {
      throw new Error("题目框坐标解析失败，请直接手动框选目标题目。");
    }

    const consolidated = consolidateDetectedRegions(regions);
    const safelyExpanded = expandRegionBoxesSafely(consolidated);

    return NextResponse.json({
      demo: false,
      detector: "vision_llm",
      model: config.visionModel,
      notice: aliyunFallbackNote || undefined,
      regions: safelyExpanded,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "整页切题失败，请重试";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
