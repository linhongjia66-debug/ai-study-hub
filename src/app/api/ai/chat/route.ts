import { z } from "zod";
import { buildDemoTutorReply, buildTutorSystemPrompt } from "@/lib/ai-prompts";
import {
  normalizeUpstreamPayload,
  resolveAiConfig,
  translateUpstreamError,
} from "@/lib/deepseek-client";

const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  imageDataUrl: z.string().optional(),
});

const reqSchema = z.object({
  mode: z.enum(["step_by_step", "direct_answer"]),
  messages: z.array(messageSchema).min(1).max(30),
  linkedContext: z.string().max(4000).optional(),
});

function createSseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ delta: chunk })}\n\n`));
        await new Promise((r) => setTimeout(r, 18));
      }
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
}

export async function POST(req: Request) {
  try {
    const body = reqSchema.parse(await req.json());
    const config = resolveAiConfig(req);
    const lastUser = [...body.messages].reverse().find((m) => m.role === "user");
    const hasAnyImage = body.messages.some((m) => !!m.imageDataUrl);

    // 未配置 Key 时提供流畅的 SSE 演示回复
    if (!config.apiKey) {
      const text = buildDemoTutorReply(
        body.mode,
        lastUser?.content || "",
        hasAnyImage
      );
      const pieces = text.match(/.{1,12}/gs) || [text];
      return new Response(createSseStream(pieces), {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
        },
      });
    }

    // 仅保留最近 10 条上下文；且只有最后 2 条消息内的图片才会随请求发送，避免后续纯文字追问反复重传高清图烧钱
    const recentMessages = body.messages.slice(-10);
    const lastImageIdx = recentMessages.reduce(
      (acc, m, idx) => (m.role === "user" && m.imageDataUrl ? idx : acc),
      -1
    );
    const keepImageInPayload =
      lastImageIdx !== -1 && lastImageIdx >= recentMessages.length - 2;

    const upstreamMessages = [
      { role: "system", content: buildTutorSystemPrompt(body.mode, body.linkedContext) },
      ...recentMessages.map((m, idx) => {
        if (keepImageInPayload && idx === lastImageIdx && m.role === "user" && m.imageDataUrl) {
          return {
            role: "user",
            content: [
              { type: "text", text: m.content || "请结合这张题目图片辅导我。" },
              {
                type: "image_url",
                image_url: { url: m.imageDataUrl, detail: "auto" },
              },
            ],
          };
        }
        return { role: m.role, content: m.content };
      }),
    ];

    const selectedModel = keepImageInPayload ? config.visionModel : config.chatModel;

    const requestUpstream = (withThinkingDisabled: boolean) => {
      const basePayload: Record<string, unknown> = {
        model: selectedModel,
        messages: upstreamMessages,
        stream: true,
        max_tokens: 3072,
      };
      if (withThinkingDisabled) {
        basePayload.thinking = { type: "disabled" };
      }
      const payload = normalizeUpstreamPayload(config, basePayload);
      return fetch(`${config.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(90000),
      });
    };

    let upstream = await requestUpstream(true);
    if (!upstream.ok && upstream.status === 400) {
      upstream = await requestUpstream(false);
    }

    if (!upstream.ok || !upstream.body) {
      let detail = "";
      try {
        const j = (await upstream.json()) as { error?: { message?: string } };
        detail = j.error?.message || "";
      } catch {
        // ignore
      }
      return new Response(
        JSON.stringify({ error: translateUpstreamError(upstream.status, detail) }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let buffer = "";
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";

            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (!line.startsWith("data:")) continue;
              const payload = line.slice(5).trim();
              if (payload === "[DONE]") {
                controller.enqueue(encoder.encode("data: [DONE]\n\n"));
                continue;
              }
              try {
                const parsed = JSON.parse(payload) as {
                  choices?: { delta?: { content?: string } }[];
                };
                const delta = parsed.choices?.[0]?.delta?.content;
                if (delta) {
                  controller.enqueue(encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`));
                }
              } catch {
                // 忽略非完整 JSON 行
              }
            }
          }
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        } catch (e) {
          const msg = e instanceof Error ? e.message : "流式连接中断";
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: msg })}\n\n`));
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
  } catch (err) {
    const message = err instanceof Error ? err.message : "问答请求失败";
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
}
