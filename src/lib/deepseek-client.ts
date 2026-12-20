const FALLBACK_BASE_URL = "https://api.deepseek.com";
const FALLBACK_VISION_MODEL = "deepseek-flash";
const FALLBACK_CHAT_MODEL = "deepseek-v4-pro";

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
      baseUrl: (headerBase || envBase || FALLBACK_BASE_URL).replace(/\/+$/, ""),
      visionModel: headerVision || envVision || FALLBACK_VISION_MODEL,
      chatModel: headerChat || envChat || FALLBACK_CHAT_MODEL,
      source: "header",
    };
  }
  if (envKey) {
    return {
      apiKey: envKey,
      baseUrl: (envBase || FALLBACK_BASE_URL).replace(/\/+$/, ""),
      visionModel: envVision || FALLBACK_VISION_MODEL,
      chatModel: envChat || FALLBACK_CHAT_MODEL,
      source: "env",
    };
  }
  return {
    apiKey: "",
    baseUrl: (headerBase || envBase || FALLBACK_BASE_URL).replace(/\/+$/, ""),
    visionModel: headerVision || envVision || FALLBACK_VISION_MODEL,
    chatModel: headerChat || envChat || FALLBACK_CHAT_MODEL,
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

  const thinkingObj = next.thinking as
    | { type?: string; budget_tokens?: number }
    | undefined;
  if (thinkingObj) {
    delete next.thinking;
    const enabled = thinkingObj.type !== "disabled";
    next.enable_thinking = enabled;
    if (
      enabled &&
      typeof thinkingObj.budget_tokens === "number" &&
      Number.isFinite(thinkingObj.budget_tokens) &&
      thinkingObj.budget_tokens > 0
    ) {
      next.thinking_budget = Math.round(thinkingObj.budget_tokens);
    }
  }

  // 百炼在 enable_thinking: true 时不支持 response_format: json_object
  if (next.enable_thinking === true && "response_format" in next) {
    delete next.response_format;
  }
  return next;
}

export function translateUpstreamError(status: number, detail?: string): string {
  if (status === 401 || status === 403) {
    return "AI 引擎密钥无效或无该模型权限，请检查配置后重试。";
  }
  if (status === 402) {
    return "AI 服务账户余额不足，请充值或联系管理员后重试。";
  }
  if (status === 429) {
    return "AI 服务请求过于频繁（限流），请稍等几秒再试。";
  }
  if (status >= 500) {
    return "AI 上游服务暂时繁忙，请稍后重试。";
  }
  return detail ? `AI 请求失败（${status}）：${detail}` : `AI 请求失败（HTTP ${status}）`;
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

function build400FallbackPayload(
  normalizedPayload: Record<string, unknown>,
  errDetail: string
): { payload: Record<string, unknown>; changed: boolean } {
  const fallbackPayload: Record<string, unknown> = { ...normalizedPayload };
  let changed = false;
  if (/thinking_budget/i.test(errDetail) && "thinking_budget" in fallbackPayload) {
    delete fallbackPayload.thinking_budget;
    changed = true;
  }
  if (/thinking/i.test(errDetail) && ("thinking" in fallbackPayload || "enable_thinking" in fallbackPayload)) {
    delete fallbackPayload.thinking;
    delete fallbackPayload.enable_thinking;
    delete fallbackPayload.thinking_budget;
    changed = true;
  }
  if (/response_format|json_object/i.test(errDetail) && "response_format" in fallbackPayload) {
    delete fallbackPayload.response_format;
    changed = true;
  }
  if (/seed/i.test(errDetail) && "seed" in fallbackPayload) {
    delete fallbackPayload.seed;
    changed = true;
  }
  if (/top_p/i.test(errDetail) && "top_p" in fallbackPayload) {
    delete fallbackPayload.top_p;
    changed = true;
  }
  if (/temperature/i.test(errDetail) && "temperature" in fallbackPayload) {
    delete fallbackPayload.temperature;
    changed = true;
  }
  if (
    !changed &&
    ("thinking" in fallbackPayload ||
      "enable_thinking" in fallbackPayload ||
      "thinking_budget" in fallbackPayload ||
      "response_format" in fallbackPayload ||
      "seed" in fallbackPayload)
  ) {
    delete fallbackPayload.thinking;
    delete fallbackPayload.enable_thinking;
    delete fallbackPayload.thinking_budget;
    delete fallbackPayload.response_format;
    delete fallbackPayload.seed;
    changed = true;
  }
  return { payload: fallbackPayload, changed };
}

export async function callDeepSeekJson(
  config: ResolvedAiConfig,
  payload: Record<string, unknown>,
  timeoutMs = 75000
): Promise<{ content: string; usage?: Record<string, number> }> {
  const normalizedPayload = normalizeUpstreamPayload(config, payload);
  let attempt = await postChatCompletion(config, normalizedPayload, timeoutMs);

  // 兼容部分推理模型或第三方中转站/百炼不支持 response_format / thinking / thinking_budget / seed 的情况
  if (!attempt.ok && attempt.status === 400) {
    const fb = build400FallbackPayload(normalizedPayload, attempt.errDetail);
    if (fb.changed) {
      attempt = await postChatCompletion(config, fb.payload, timeoutMs);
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
    throw new Error("AI 返回内容为空，请重试。");
  }
  return { content: attempt.content, usage: attempt.usage };
}

export interface StreamJsonProgress {
  phase: "thinking" | "writing";
  reasoningChars: number;
  contentChars: number;
}

async function consumeChatCompletionStream(
  config: ResolvedAiConfig,
  payload: Record<string, unknown>,
  timeoutMs: number,
  onProgress?: (progress: StreamJsonProgress) => void
): Promise<{
  ok: boolean;
  status: number;
  errDetail: string;
  content?: string;
  reasoningOnly?: boolean;
}> {
  const res = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ...payload,
      stream: true,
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

  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  if (!res.body || contentType.includes("application/json")) {
    const data = (await res.json()) as {
      choices?: { message?: { content?: string; reasoning_content?: string } }[];
    };
    const msg = data.choices?.[0]?.message;
    const rawContent = typeof msg?.content === "string" ? msg.content.trim() : "";
    const rawReasoning =
      typeof msg?.reasoning_content === "string" ? msg.reasoning_content.trim() : "";
    return {
      ok: true,
      status: res.status,
      errDetail: "",
      content: rawContent || rawReasoning,
      reasoningOnly: !rawContent && Boolean(rawReasoning),
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let contentAcc = "";
  let reasoningAcc = "";
  let lastReportedLen = 0;
  let lastPhase: "thinking" | "writing" | "" = "";

  const maybeEmit = (phase: "thinking" | "writing", force = false) => {
    if (!onProgress) return;
    const total = reasoningAcc.length + contentAcc.length;
    if (force || phase !== lastPhase || total - lastReportedLen >= 48) {
      lastPhase = phase;
      lastReportedLen = total;
      onProgress({
        phase,
        reasoningChars: reasoningAcc.length,
        contentChars: contentAcc.length,
      });
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const chunk = line.slice(5).trim();
      if (!chunk || chunk === "[DONE]") continue;
      try {
        const parsed = JSON.parse(chunk) as {
          choices?: {
            delta?: { content?: string; reasoning_content?: string };
          }[];
        };
        const delta = parsed.choices?.[0]?.delta;
        if (delta?.reasoning_content) {
          reasoningAcc += delta.reasoning_content;
          maybeEmit("thinking");
        }
        if (delta?.content) {
          contentAcc += delta.content;
          maybeEmit("writing");
        }
      } catch {
        // ignore partial chunk
      }
    }
  }

  const trimmedContent = contentAcc.trim();
  const trimmedReasoning = reasoningAcc.trim();
  return {
    ok: true,
    status: res.status,
    errDetail: "",
    content: trimmedContent || trimmedReasoning,
    reasoningOnly: !trimmedContent && Boolean(trimmedReasoning),
  };
}

/**
 * 流式调用百炼 / OpenAI 兼容网关并聚合结构化 JSON：
 * 完美适配 qwen3-vl-plus 开启 enable_thinking + thinking_budget，同时向前端实时汇报审题与生成进度。
 */
export async function callDeepSeekJsonStream(
  config: ResolvedAiConfig,
  payload: Record<string, unknown>,
  timeoutMs = 75000,
  onProgress?: (progress: StreamJsonProgress) => void
): Promise<{ content: string }> {
  const normalizedPayload = normalizeUpstreamPayload(config, payload);
  let attempt = await consumeChatCompletionStream(
    config,
    normalizedPayload,
    timeoutMs,
    onProgress
  );

  if (!attempt.ok && attempt.status === 400) {
    const fb = build400FallbackPayload(normalizedPayload, attempt.errDetail);
    if (fb.changed) {
      attempt = await consumeChatCompletionStream(config, fb.payload, timeoutMs, onProgress);
    }
  }

  if (
    attempt.ok &&
    attempt.reasoningOnly &&
    (!attempt.content || !/"(?:items|regions|questions|isCorrect)"\s*:/.test(attempt.content))
  ) {
    const fastFallback = await consumeChatCompletionStream(
      config,
      normalizeUpstreamPayload(config, { ...payload, thinking: { type: "disabled" } }),
      Math.min(timeoutMs, 60000),
      onProgress
    );
    if (fastFallback.ok && fastFallback.content && !fastFallback.reasoningOnly) {
      attempt = fastFallback;
    }
  }

  if (!attempt.ok) {
    throw new Error(translateUpstreamError(attempt.status, attempt.errDetail));
  }
  if (!attempt.content) {
    throw new Error("AI 返回内容为空，请重试。");
  }
  return { content: attempt.content };
}

export interface AgentToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface AgentToolCallItem {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface AgentChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_call_id?: string;
  tool_calls?: AgentToolCallItem[];
}

export interface ToolCallingLoopResult {
  content: string;
  toolTraces: { name: string; summary: string }[];
}

/**
 * 面向英语提分 Agent 的 OpenAI 兼容 Tool Calling 循环执行器（兼容阿里云百炼 qwen-plus / DeepSeek）。
 * 若上游网关不支持 tools 参数，自动降级为无工具普通对话，保证稳定不报错。
 */
export async function runToolCallingLoop(params: {
  config: ResolvedAiConfig;
  model?: string;
  messages: AgentChatMessage[];
  tools: AgentToolDefinition[];
  executeTool: (
    name: string,
    args: Record<string, unknown>
  ) => Promise<{ result: unknown; summary: string }>;
  maxSteps?: number;
  temperature?: number;
  timeoutMs?: number;
}): Promise<ToolCallingLoopResult> {
  const {
    config,
    model = config.chatModel,
    tools,
    executeTool,
    maxSteps = 4,
    temperature = 0.35,
    timeoutMs = 70000,
  } = params;

  const history: AgentChatMessage[] = [...params.messages];
  const toolTraces: { name: string; summary: string }[] = [];
  let toolsEnabled = tools.length > 0;

  for (let step = 0; step < maxSteps; step++) {
    const rawPayload: Record<string, unknown> = {
      model,
      messages: history,
      temperature,
      max_tokens: 2800,
      stream: false,
    };
    if (toolsEnabled) {
      rawPayload.tools = tools;
      rawPayload.tool_choice = "auto";
    }
    const payload = normalizeUpstreamPayload(config, rawPayload);

    const res = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      let errDetail = "";
      try {
        const errJson = (await res.json()) as { error?: { message?: string } };
        errDetail = errJson.error?.message || "";
      } catch {
        // ignore
      }
      if (res.status === 400 && toolsEnabled && /tool|function/i.test(errDetail)) {
        toolsEnabled = false;
        continue;
      }
      throw new Error(translateUpstreamError(res.status, errDetail));
    }

    const data = (await res.json()) as {
      choices?: {
        message?: {
          role?: string;
          content?: string | null;
          reasoning_content?: string | null;
          tool_calls?: AgentToolCallItem[];
        };
      }[];
    };

    const msg = data.choices?.[0]?.message;
    const toolCalls = Array.isArray(msg?.tool_calls) ? msg!.tool_calls : [];

    if (toolCalls.length > 0 && step < maxSteps - 1) {
      history.push({
        role: "assistant",
        content: msg?.content ?? null,
        tool_calls: toolCalls,
      });

      for (const tc of toolCalls) {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          parsedArgs = {};
        }
        try {
          const executed = await executeTool(tc.function.name, parsedArgs);
          toolTraces.push({ name: tc.function.name, summary: executed.summary });
          history.push({
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify(executed.result),
          });
        } catch (toolErr) {
          const msgText = toolErr instanceof Error ? toolErr.message : "工具执行失败";
          toolTraces.push({ name: tc.function.name, summary: `失败：${msgText}` });
          history.push({
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify({ ok: false, error: msgText }),
          });
        }
      }
      continue;
    }

    const finalText = (msg?.content || msg?.reasoning_content || "").trim();
    if (!finalText) {
      throw new Error("英语 Agent 返回内容为空，请重试。");
    }
    return { content: finalText, toolTraces };
  }

  return {
    content: "本次分析已完成工具更新，请继续追问或提交你的订正句子让我验收。",
    toolTraces,
  };
}
