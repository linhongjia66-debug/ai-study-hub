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

  const headerBase = (req.headers.get("x-deepseek-base-url") || "").trim();
  const envBase = (process.env.DEEPSEEK_BASE_URL || "").trim();

  const headerVision = (req.headers.get("x-deepseek-vision-model") || "").trim();
  const envVision = (process.env.DEEPSEEK_VISION_MODEL || "").trim();

  const headerChat = (req.headers.get("x-deepseek-chat-model") || "").trim();
  const envChat = (process.env.DEEPSEEK_CHAT_MODEL || "").trim();

  if (headerKey) {
    return {
      apiKey: headerKey,
      baseUrl: (headerBase || envBase || DEFAULT_SETTINGS.baseUrl).replace(/\/+$/, ""),
      visionModel: headerVision || envVision || DEFAULT_SETTINGS.visionModel,
      chatModel: headerChat || envChat || DEFAULT_SETTINGS.chatModel,
      source: "header",
    };
  }
  if (envKey) {
    return {
      apiKey: envKey,
      baseUrl: (envBase || DEFAULT_SETTINGS.baseUrl).replace(/\/+$/, ""),
      visionModel: envVision || DEFAULT_SETTINGS.visionModel,
      chatModel: envChat || DEFAULT_SETTINGS.chatModel,
      source: "env",
    };
  }
  return {
    apiKey: "",
    baseUrl: (headerBase || envBase || DEFAULT_SETTINGS.baseUrl).replace(/\/+$/, ""),
    visionModel: headerVision || envVision || DEFAULT_SETTINGS.visionModel,
    chatModel: headerChat || envChat || DEFAULT_SETTINGS.chatModel,
    source: "none",
  };
}

export function isDashScopeConfig(config: ResolvedAiConfig, model?: string): boolean {
  return (
    /dashscope(?:-intl)?\.aliyuncs\.com/i.test(config.baseUrl) ||
    /^qwen/i.test(String(model || ""))
  );
}

/**
 * 适配不同 OpenAI 兼容网关的思考开关参数：
 * 阿里云百炼（DashScope / Qwen）使用 enable_thinking，且与 json_object 互斥。
 */
export function normalizeUpstreamPayload(
  config: ResolvedAiConfig,
  payload: Record<string, unknown>
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...payload };
  const model = typeof next.model === "string" ? next.model : "";
  if (!isDashScopeConfig(config, model)) {
    return next;
  }

  const thinkingObj = next.thinking as { type?: string } | undefined;
  if (thinkingObj) {
    delete next.thinking;
    next.enable_thinking = thinkingObj.type !== "disabled";
  }

  // 百炼在 enable_thinking: true 时不支持 response_format: json_object
  if (next.enable_thinking === true && "response_format" in next) {
    delete next.response_format;
  }
  return next;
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

async function postChatCompletion(
  config: ResolvedAiConfig,
  payload: Record<string, unknown>,
  timeoutMs: number
): Promise<{
  ok: boolean;
  status: number;
  errDetail: string;
  content?: string;
  reasoningOnly?: boolean;
  finishReason?: string;
  usage?: Record<string, number>;
}> {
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
    return { ok: false, status: res.status, errDetail };
  }

  const data = (await res.json()) as {
    choices?: {
      finish_reason?: string;
      message?: { content?: string; reasoning_content?: string };
    }[];
    usage?: Record<string, number>;
  };
  const choice = data.choices?.[0];
  const msg = choice?.message;
  const rawContent = typeof msg?.content === "string" ? msg.content.trim() : "";
  const rawReasoning = typeof msg?.reasoning_content === "string" ? msg.reasoning_content.trim() : "";
  const content = rawContent || rawReasoning;
  return {
    ok: true,
    status: res.status,
    errDetail: "",
    content,
    reasoningOnly: !rawContent && Boolean(rawReasoning),
    finishReason: choice?.finish_reason,
    usage: data.usage,
  };
}

export async function callDeepSeekJson(
  config: ResolvedAiConfig,
  payload: Record<string, unknown>,
  timeoutMs = 75000
): Promise<{ content: string; usage?: Record<string, number> }> {
  const normalizedPayload = normalizeUpstreamPayload(config, payload);
  let attempt = await postChatCompletion(config, normalizedPayload, timeoutMs);

  // 兼容部分推理模型或第三方中转站/百炼不支持 response_format / thinking / enable_thinking / temperature 的情况
  if (!attempt.ok && attempt.status === 400) {
    const fallbackPayload: Record<string, unknown> = { ...normalizedPayload };
    let changed = false;
    if (/thinking/i.test(attempt.errDetail) && ("thinking" in fallbackPayload || "enable_thinking" in fallbackPayload)) {
      delete fallbackPayload.thinking;
      delete fallbackPayload.enable_thinking;
      changed = true;
    }
    if (/response_format|json_object/i.test(attempt.errDetail) && "response_format" in fallbackPayload) {
      delete fallbackPayload.response_format;
      changed = true;
    }
    if (/temperature/i.test(attempt.errDetail) && "temperature" in fallbackPayload) {
      delete fallbackPayload.temperature;
      changed = true;
    }
    if (
      !changed &&
      ("thinking" in fallbackPayload ||
        "enable_thinking" in fallbackPayload ||
        "response_format" in fallbackPayload)
    ) {
      delete fallbackPayload.thinking;
      delete fallbackPayload.enable_thinking;
      delete fallbackPayload.response_format;
      changed = true;
    }
    if (changed) {
      attempt = await postChatCompletion(config, fallbackPayload, timeoutMs);
    }
  }

  // 若推理模型把 token 全耗在 reasoning_content 导致 content 为空且未产出结构化 JSON，关闭思考快速重试一次
  if (
    attempt.ok &&
    attempt.reasoningOnly &&
    (!attempt.content || !/"(?:items|regions|questions|isCorrect)"\s*:/.test(attempt.content))
  ) {
    const fastFallback = await postChatCompletion(
      config,
      normalizeUpstreamPayload(config, { ...payload, thinking: { type: "disabled" } }),
      Math.min(timeoutMs, 60000)
    );
    if (fastFallback.ok && fastFallback.content && !fastFallback.reasoningOnly) {
      attempt = fastFallback;
    }
  }

  if (!attempt.ok) {
    throw new Error(translateUpstreamError(attempt.status, attempt.errDetail));
  }

  if (!attempt.content) {
    throw new Error("DeepSeek 返回内容为空，请重试。");
  }
  return { content: attempt.content, usage: attempt.usage };
}
