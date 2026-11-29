import { NextResponse } from "next/server";
import { resolveAiConfig, translateUpstreamError } from "@/lib/deepseek-client";

export async function GET(req: Request) {
  const config = resolveAiConfig(req);
  return NextResponse.json({
    serverKeyConfigured: config.source === "env",
    defaultBaseUrl: config.baseUrl,
    defaultVisionModel: config.visionModel,
    defaultChatModel: config.chatModel,
  });
}

export async function POST(req: Request) {
  const config = resolveAiConfig(req);
  if (!config.apiKey) {
    return NextResponse.json(
      { ok: false, error: "尚未填写 DeepSeek API Key，当前处于演示模式。" },
      { status: 400 }
    );
  }
  try {
    const res = await fetch(`${config.baseUrl}/models`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
      },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: translateUpstreamError(res.status) },
        { status: 400 }
      );
    }
    const data = (await res.json()) as { data?: { id: string }[] };
    const models = (data.data || []).map((m) => m.id);
    return NextResponse.json({
      ok: true,
      models,
      visionModelReady: models.length === 0 || models.includes(config.visionModel),
      chatModelReady: models.length === 0 || models.includes(config.chatModel),
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "无法连接至 DeepSeek 服务器，请检查网络或 Base URL。" },
      { status: 502 }
    );
  }
}
