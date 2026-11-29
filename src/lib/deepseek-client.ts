import { DEFAULT_SETTINGS } from "@/types/study";

export interface ResolvedAiConfig {
  apiKey: string;
  baseUrl: string;
  visionModel: string;
  chatModel: string;
  source: "env" | "header" | "none";
}

export function resolveAiConfig(req: Request): ResolvedAiConfig {
  const envKey = (process.env.DEEPSEEK_API_KEY || "").trim();
  const headerKey = (req.headers.get("x-deepseek-key") || "").trim();

  const rawBase =
    (req.headers.get("x-deepseek-base-url") || "").trim() ||
    (process.env.DEEPSEEK_BASE_URL || "").trim() ||
    DEFAULT_SETTINGS.baseUrl;

  const baseUrl = rawBase.replace(/\/+$/, "");
  const visionModel =
    (req.headers.get("x-deepseek-vision-model") || "").trim() ||
    (process.env.DEEPSEEK_VISION_MODEL || "").trim() ||
    DEFAULT_SETTINGS.visionModel;

  const chatModel =
    (req.headers.get("x-deepseek-chat-model") || "").trim() ||
    (process.env.DEEPSEEK_CHAT_MODEL || "").trim() ||
    DEFAULT_SETTINGS.chatModel;

  if (headerKey) {
    return { apiKey: headerKey, baseUrl, visionModel, chatModel, source: "header" };
  }
  if (envKey) {
    return { apiKey: envKey, baseUrl, visionModel, chatModel, source: "env" };
  }
  return { apiKey: "", baseUrl, visionModel, chatModel, source: "none" };
}

export function translateUpstreamError(status: number, detail?: string): string {
  if (status === 401 || status === 403) {
    return "DeepSeek API Key 无效或无该模型权限，请检查密钥与模型名称。";
  }
  if (status === 402) {
    return "DeepSeek 账户余额不足，请先在 DeepSeek 开放平台充值后重试。";
  }
  if (status === 429) {
    return "DeepSeek 接口请求过于频繁（限流），请稍等几秒再试。";
  }
  if (status >= 500) {
    return "DeepSeek 上游服务暂时繁忙，请稍后重试。";
  }
  return detail ? `DeepSeek 请求失败（${status}）：${detail}` : `DeepSeek 请求失败（HTTP ${status}）`;
}

export async function callDeepSeekJson(
  config: ResolvedAiConfig,
  payload: Record<string, unknown>,
  timeoutMs = 75000
): Promise<{ content: string; usage?: Record<string, number> }> {
  const res = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ...payload,
      stream: false,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    let errDetail = "";
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      errDetail = errJson.error?.message || "";
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(translateUpstreamError(res.status, errDetail));
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: Record<string, number>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("DeepSeek 返回内容为空，请重试。");
  }
  return { content, usage: data.usage };
}
