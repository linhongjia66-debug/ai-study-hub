import { NextResponse } from "next/server";
import { z } from "zod";
import { buildGradeSystemPrompt, extractJsonPayload } from "@/lib/ai-prompts";
import { callDeepSeekJson, resolveAiConfig } from "@/lib/deepseek-client";

const reqSchema = z.object({
  stem: z.string().min(1),
  referenceAnswer: z.string().min(1),
  explanation: z.string().optional(),
  userAnswer: z.string().min(1).max(4000),
});

export async function POST(req: Request) {
  try {
    const body = reqSchema.parse(await req.json());
    const config = resolveAiConfig(req);

    if (!config.apiKey) {
      const normalizedUser = body.userAnswer.replace(/\s+/g, "").toLowerCase();
      const numsInRef = body.referenceAnswer.match(/-?\d+(?:\.\d+)?/g) || [];
      const matchedAll =
        numsInRef.length > 0 && numsInRef.every((n) => normalizedUser.includes(n));
      const isStall = /不会|不知道|没思路|卡住/.test(body.userAnswer);

      return NextResponse.json({
        demo: true,
        isCorrect: isStall ? null : matchedAll,
        feedback: isStall
          ? "（演示模式）没关系，先不用硬猜！建议点上方「看一步提示」找到第一步切入条件，或者把这道题发到 DeepSeek 问答里的「一步一步教」模式慢慢拆解。"
          : matchedAll
            ? "（演示模式）关键结果与参考答案一致，干得漂亮！请对照下方标准解析核对一下单位与步骤完整性。"
            : "（演示模式）你的结果与参考数值存在偏差。建议重点检查换向分段、正负号或区间端点，可点「看一步提示」或核对下方完整解析。",
      });
    }

    const { content } = await callDeepSeekJson(
      config,
      {
        model: config.chatModel,
        messages: [
          { role: "system", content: buildGradeSystemPrompt() },
          {
            role: "user",
            content: [
              `【题目】\n${body.stem}`,
              `【参考答案】\n${body.referenceAnswer}`,
              body.explanation ? `【标准解析】\n${body.explanation}` : "",
              `【学生作答】\n${body.userAnswer}`,
            ]
              .filter(Boolean)
              .join("\n\n"),
          },
        ],
        response_format: { type: "json_object" },
        thinking: { type: "disabled" },
        max_tokens: 4096,
      },
      60000
    );

    const parsed = extractJsonPayload<{ isCorrect?: boolean | null; feedback?: string }>(content);
    return NextResponse.json({
      demo: false,
      isCorrect:
        typeof parsed.isCorrect === "boolean" ? parsed.isCorrect : null,
      feedback: parsed.feedback || "已记录你的作答，请结合参考解析核对步骤。",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "批改失败，请重试";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
