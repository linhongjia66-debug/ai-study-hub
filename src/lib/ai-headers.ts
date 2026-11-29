import type { AiSettings } from "@/types/study";

export function buildAiRequestHeaders(settings: AiSettings): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (settings.apiKey.trim()) {
    headers["x-deepseek-key"] = settings.apiKey.trim();
  }
  if (settings.baseUrl.trim()) {
    headers["x-deepseek-base-url"] = settings.baseUrl.trim();
  }
  if (settings.visionModel.trim()) {
    headers["x-deepseek-vision-model"] = settings.visionModel.trim();
  }
  if (settings.chatModel.trim()) {
    headers["x-deepseek-chat-model"] = settings.chatModel.trim();
  }
  return headers;
}
