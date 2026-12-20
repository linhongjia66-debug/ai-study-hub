import { NextResponse } from "next/server";
import { z } from "zod";
import { buildGradeSystemPrompt, extractJsonPayload } from "@/lib/ai-prompts";
import { callDeepSeekJson, resolveAiConfig } from "@/lib/deepseek-client";

const reqSchema = z.object({
  stem: z.string().min(1),
  referenceAnswer: z.string().min(1),
  explanation: z.string().optional(),
  userAnswer: z.string().max(4000).optional().default(""),
  answerImageDataUrl: z.string().max(4_000_000).optional(),
});

export async function POST(req: Request) {
  try {
    const body = reqSchema.parse(await req.json());
    const textAns = body.userAnswer.trim();
    const hasPhoto = Boolean(body.answerImageDataUrl && body.answerImageDataUrl.startsWith("data:image/"));

    if (!textAns && !hasPhoto) {
      return NextResponse.json(
        { error: "请先输入作答内容，或拍一张草稿纸解答照片再提交批改。" },
        { status: 400 }
      );
    }

    const config = resolveAiConfig(req);

    if (!config.apiKey) {
      if (hasPhoto) {
        return NextResponse.json({
          demo: true,
          isCorrect: null,
          feedback:
            "（演示模式 · 已收到你上传的手写草稿照片）接入在线视觉 AI 引擎后，系统将逐行识别你的手写步骤、正负号与单位并精准批改。目前你可以先点下方「参考答案与完整解析」自行对照核验。",
        });
      }

      const normalizedUser = textAns.replace(/\s+/g, "").toLowerCase();
      const numsInRef = body.referenceAnswer.match(/-?\d+(?:\.\d+)?/g) || [];
      const matchedAll =
        numsInRef.length > 0 && numsInRef.every((n) => normalizedUser.includes(n));
      const isStall = /不会|不知道|没思路|卡住/.test(textAns);

      return NextResponse.json({
        demo: true,
        isCorrect: isStall ? null : matchedAll,
        feedback: isStall
          ? "（演示模式）没关系，先不用硬猜！建议点上方「看一步提示」找到第一步切入条件，或者把这道题发到 AI 导师问答里的「一步一步教」模式慢慢拆解。"
          : matchedAll
            ? "（演示模式）关键结果与参考答案一致，干得漂亮！请对照下方标准解析核对一下单位与步骤完整性。"
            : "（演示模式）你的结果与参考数值存在偏差。建议重点检查换向分段、正负号或区间端点，可点「看一步提示」或核对下方完整解析。",
      });
    }

    const promptText = [
      `【题目】\n${body.stem}`,
      `【参考答案】\n${body.referenceAnswer}`,
      body.explanation ? `【标准解析】\n${body.explanation}` : "",
      textAns ? `【学生文字补充】\n${textAns}` : "",
      hasPhoto
        ? "【学生手写草稿照片】请仔细阅读附图中的手写解题过程、公式推导、正负号、单位与最终结论，逐行指出哪些步骤正确、哪一步出现卡点或笔误，给出清晰鼓励的反馈。"
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const userMessageContent = hasPhoto
      ? [
          { type: "text", text: promptText },
          { type: "image_url", image_url: { url: body.answerImageDataUrl! } },
        ]
      : promptText;

    const { content } = await callDeepSeekJson(
      config,
      {
        model: hasPhoto ? config.visionModel : config.chatModel,
        messages: [
          { role: "system", content: buildGradeSystemPrompt() },
          { role: "user", content: userMessageContent },
        ],
        response_format: { type: "json_object" },
        thinking: { type: "disabled" },
        max_tokens: 4096,
      },
      hasPhoto ? 75000 : 60000
    );

    const parsed = extractJsonPayload<{ isCorrect?: boolean | null; feedback?: string }>(content);
    return NextResponse.json({
      demo: false,
      isCorrect: typeof parsed.isCorrect === "boolean" ? parsed.isCorrect : null,
      feedback: parsed.feedback || "已记录你的作答，请结合参考解析核对步骤。",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "批改失败，请重试";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
