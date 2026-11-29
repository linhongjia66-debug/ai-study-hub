"use client";

import { useEffect, useRef, useState } from "react";
import {
  BookPlus,
  Compass,
  ImagePlus,
  LoaderCircle,
  MessageSquarePlus,
  Send,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { buildAiRequestHeaders } from "@/lib/ai-headers";
import { compressImageFile } from "@/lib/image-utils";
import { MathMarkdown } from "./MathMarkdown";
import type {
  AiSettings,
  ChatMessage,
  ChatThread,
  MistakeItem,
  TutorMode,
} from "@/types/study";

export function TutorChat({
  threads,
  activeThreadId,
  mistakes,
  settings,
  hasServerKey,
  onSelectThread,
  onCreateThread,
  onDeleteThread,
  onUpdateThread,
  onSaveMsgToMistake,
  onGenerateFromChat,
  onNotify,
}: {
  threads: ChatThread[];
  activeThreadId: string;
  mistakes: MistakeItem[];
  settings: AiSettings;
  hasServerKey: boolean;
  onSelectThread: (id: string) => void;
  onCreateThread: (mode: TutorMode) => void;
  onDeleteThread: (id: string) => void;
  onUpdateThread: (id: string, updater: (t: ChatThread) => ChatThread) => void;
  onSaveMsgToMistake: (questionText: string, answerText: string, imageDataUrl?: string) => void;
  onGenerateFromChat: (topicHint: string, stemText: string) => void;
  onNotify: (msg: string) => void;
}) {
  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];
  const linkedMistake = mistakes.find((m) => m.id === activeThread?.linkedMistakeId);

  const [input, setInput] = useState("");
  const [pendingImg, setPendingImg] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [chatError, setChatError] = useState("");

  const imgInputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [activeThread?.messages.length, streaming]);

  async function handleAttachImage(file: File) {
    if (!file.type.startsWith("image/")) {
      setChatError("仅支持上传图片格式（JPG/PNG/WebP）。");
      return;
    }
    try {
      const compressed = await compressImageFile(file, 1400, 0.82);
      setPendingImg(compressed.dataUrl);
      setChatError("");
    } catch (e) {
      setChatError(e instanceof Error ? e.message : "图片读取失败");
    }
  }

  async function sendMessage(overrideText?: string, overrideMode?: TutorMode) {
    if (!activeThread || streaming) return;
    const text = (overrideText ?? input).trim();
    const img = overrideText ? "" : pendingImg;
    if (!text && !img) return;

    const mode: TutorMode = overrideMode || activeThread.mode;
    setChatError("");
    if (!overrideText) {
      setInput("");
      setPendingImg("");
    }

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text || "请帮我看一下这张题目图片。",
      mode,
      imageDataUrl: img || undefined,
      createdAt: new Date().toISOString(),
    };

    const assistantId = `a-${Date.now() + 1}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      mode,
      createdAt: new Date().toISOString(),
    };

    const nextMessages = [...activeThread.messages, userMsg];
    const nextTitle =
      activeThread.messages.length <= 1 && activeThread.title.startsWith("新对话")
        ? (text || "拍照提问").slice(0, 22)
        : activeThread.title;

    onUpdateThread(activeThread.id, (t) => ({
      ...t,
      title: nextTitle,
      mode,
      updatedAt: new Date().toISOString(),
      messages: [...t.messages, userMsg, assistantPlaceholder],
    }));

    const linkedContext = linkedMistake
      ? [
          `学科：${linkedMistake.subject}`,
          `知识点：${linkedMistake.topic}`,
          `题干：${linkedMistake.stem}`,
          `学生历史错答：${linkedMistake.studentAnswer}`,
          `历史错因：${linkedMistake.errorReason}`,
          `参考答案：${linkedMistake.correctAnswer}`,
        ].join("\n")
      : undefined;

    setStreaming(true);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: buildAiRequestHeaders(settings),
        body: JSON.stringify({
          mode,
          linkedContext,
          messages: nextMessages.map((m) => ({
            role: m.role,
            content: m.content,
            imageDataUrl: m.imageDataUrl,
          })),
        }),
      });

      if (!res.ok || !res.body) {
        let errText = `问答请求失败（HTTP ${res.status}）`;
        try {
          const j = (await res.json()) as { error?: string };
          if (j.error) errText = j.error;
        } catch {
          // ignore
        }
        throw new Error(errText);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";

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
          if (payload === "[DONE]") continue;
          try {
            const parsed = JSON.parse(payload) as { delta?: string; error?: string };
            if (parsed.error) throw new Error(parsed.error);
            if (parsed.delta) {
              accumulated += parsed.delta;
              const snapshot = accumulated;
              onUpdateThread(activeThread.id, (t) => ({
                ...t,
                messages: t.messages.map((m) =>
                  m.id === assistantId ? { ...m, content: snapshot } : m
                ),
              }));
            }
          } catch (e) {
            if (e instanceof Error && e.message !== "Unexpected end of JSON input") {
              throw e;
            }
          }
        }
      }

      if (!accumulated.trim()) {
        onUpdateThread(activeThread.id, (t) => ({
          ...t,
          messages: t.messages.map((m) =>
            m.id === assistantId ? { ...m, content: "未能收到有效回复，请重试一次。" } : m
          ),
        }));
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "问答连接失败";
      setChatError(msg);
      onUpdateThread(activeThread.id, (t) => ({
        ...t,
        messages: t.messages.filter((m) => m.id !== assistantId),
      }));
    } finally {
      setStreaming(false);
    }
  }

  if (!activeThread) {
    return (
      <div className="panel empty-box">
        <MessageSquarePlus size={28} />
        <h3>开始一次 DeepSeek 辅导对话</h3>
        <button
          type="button"
          className="btn-primary"
          onClick={() => onCreateThread("step_by_step")}
        >
          新建辅导会话
        </button>
      </div>
    );
  }

  const isLiveAi = !!settings.apiKey.trim() || hasServerKey;

  return (
    <div className="chat-layout">
      <aside className="panel thread-sidebar">
        <div className="thread-sidebar-head">
          <strong>问答历史</strong>
          <button
            type="button"
            className="btn-secondary sm"
            onClick={() => onCreateThread(activeThread.mode)}
          >
            <MessageSquarePlus size={15} />
            新对话
          </button>
        </div>

        <div className="thread-list">
          {threads.map((t) => (
            <div
              key={t.id}
              className={`thread-item ${t.id === activeThread.id ? "active" : ""}`}
            >
              <button
                type="button"
                className="thread-select-btn"
                onClick={() => onSelectThread(t.id)}
              >
                <span className="thread-mode-dot" title={t.mode === "step_by_step" ? "一步一步教" : "一键解答"}>
                  {t.mode === "step_by_step" ? "🧭" : "⚡"}
                </span>
                <span className="thread-title">{t.title}</span>
              </button>
              {threads.length > 1 && (
                <button
                  type="button"
                  className="icon-btn tiny"
                  aria-label="删除对话"
                  onClick={() => onDeleteThread(t.id)}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
      </aside>

      <section className="panel chat-main">
        <div className="chat-topbar">
          <div className="mode-switch" role="tablist" aria-label="切换问答模式">
            <button
              type="button"
              role="tab"
              aria-selected={activeThread.mode === "step_by_step"}
              className={`mode-btn ${activeThread.mode === "step_by_step" ? "active step" : ""}`}
              onClick={() =>
                onUpdateThread(activeThread.id, (t) => ({ ...t, mode: "step_by_step" }))
              }
            >
              <Compass size={16} />
              一步一步教
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeThread.mode === "direct_answer"}
              className={`mode-btn ${activeThread.mode === "direct_answer" ? "active direct" : ""}`}
              onClick={() =>
                onUpdateThread(activeThread.id, (t) => ({ ...t, mode: "direct_answer" }))
              }
            >
              <Zap size={16} />
              一键解答
            </button>
          </div>

          <span className={`badge ${isLiveAi ? "ok" : "info"}`}>
            {isLiveAi ? `DeepSeek · ${settings.chatModel}` : "无 Key 演示模式"}
          </span>
        </div>

        <div className="mode-hint-bar">
          {activeThread.mode === "step_by_step" ? (
            <span>
              <strong>一步一步教：</strong>
              先拆条件、定位卡点、逐级引导你自己算出答案，避免一上来被剧透。
            </span>
          ) : (
            <span>
              <strong>一键解答：</strong>
              直接输出规范分步解析、核心考点、易错坑点与同类题通法，适合快速订正。
            </span>
          )}
        </div>

        {linkedMistake && (
          <details className="linked-mistake-bar">
            <summary>
              关联错题：[{linkedMistake.subject}] {linkedMistake.topic}（点此展开题干）
            </summary>
            <div className="linked-mistake-body">
              <MathMarkdown content={linkedMistake.stem} />
            </div>
          </details>
        )}

        <div className="chat-messages">
          {activeThread.messages.map((m, idx) => {
            const prevUser =
              m.role === "assistant"
                ? [...activeThread.messages.slice(0, idx)].reverse().find((x) => x.role === "user")
                : undefined;

            return (
              <div key={m.id} className={`bubble-row ${m.role}`}>
                <div className="bubble-avatar">{m.role === "user" ? "我" : "AI"}</div>
                <div className="bubble-content">
                  <div className="bubble-meta">
                    <span>{m.role === "user" ? "我" : "DeepSeek 辅导"}</span>
                    {m.role === "assistant" && m.mode && (
                      <span className={`mini-mode ${m.mode}`}>
                        {m.mode === "step_by_step" ? "一步一步教" : "一键解答"}
                      </span>
                    )}
                  </div>

                  <div className="bubble-box">
                    {m.imageDataUrl && (
                      <img src={m.imageDataUrl} alt="提问附图" className="chat-attached-img" />
                    )}
                    {m.content ? (
                      <MathMarkdown content={m.content} />
                    ) : (
                      <span className="typing-dots">正在思考与整理步骤…</span>
                    )}
                  </div>

                  {m.role === "assistant" && m.content && !streaming && (
                    <div className="bubble-actions">
                      <button
                        type="button"
                        className="btn-ghost tiny"
                        onClick={() => {
                          onSaveMsgToMistake(
                            linkedMistake?.stem || prevUser?.content || activeThread.title,
                            m.content,
                            prevUser?.imageDataUrl
                          );
                          onNotify("已整理收录进自动错题本！");
                        }}
                      >
                        <BookPlus size={14} />
                        收进错题本
                      </button>
                      <button
                        type="button"
                        className="btn-ghost tiny"
                        onClick={() =>
                          onGenerateFromChat(
                            linkedMistake?.topic || activeThread.title,
                            linkedMistake?.stem || prevUser?.content || m.content.slice(0, 120)
                          )
                        }
                      >
                        <Sparkles size={14} />
                        照这道题出变式
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={endRef} />
        </div>

        {chatError && <div className="alert error" style={{ margin: "0 18px 10px" }}>{chatError}</div>}

        <div className="chat-composer">
          {activeThread.mode === "step_by_step" && (
            <div className="quick-prompts">
              <button
                type="button"
                disabled={streaming}
                onClick={() => sendMessage("我没太看懂这道题的切入点，能给我一个最小的起点提示吗？", "step_by_step")}
              >
                给个起点提示
              </button>
              <button
                type="button"
                disabled={streaming}
                onClick={() => sendMessage("这一步我还是有点卡壳，能再拆细一点讲吗？", "step_by_step")}
              >
                这一步再讲细点
              </button>
              <button
                type="button"
                disabled={streaming}
                onClick={() =>
                  sendMessage("我卡住了，请切换到一键解答模式，直接给我完整规范解析和通法总结。", "direct_answer")
                }
              >
                切「一键解答」看完整步骤
              </button>
            </div>
          )}

          {pendingImg && (
            <div className="pending-img-bar">
              <img src={pendingImg} alt="待发送图片" />
              <span className="meta-muted">已附带 1 张题目图片（将自动调用视觉模型）</span>
              <button
                type="button"
                className="icon-btn tiny"
                aria-label="移除图片"
                onClick={() => setPendingImg("")}
              >
                <X size={15} />
              </button>
            </div>
          )}

          <input
            ref={imgInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleAttachImage(f);
              e.target.value = "";
            }}
          />

          <div className="composer-box">
            <button
              type="button"
              className="icon-btn"
              title="拍照或上传题目图片"
              aria-label="上传题目图片"
              disabled={streaming}
              onClick={() => imgInputRef.current?.click()}
            >
              <ImagePlus size={20} />
            </button>
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onPaste={(e) => {
                const items = e.clipboardData?.items;
                if (!items) return;
                for (const item of items) {
                  if (item.type.startsWith("image/")) {
                    const f = item.getAsFile();
                    if (f) {
                      e.preventDefault();
                      void handleAttachImage(f);
                      break;
                    }
                  }
                }
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder={
                activeThread.mode === "step_by_step"
                  ? "说说你的想法或粘贴题目截图（Ctrl + Enter 发送）…"
                  : "输入题目或粘贴截图，直接获取规范解析（Ctrl + Enter 发送）…"
              }
              disabled={streaming}
            />
            <button
              type="button"
              className="btn-primary send-btn"
              disabled={streaming || (!input.trim() && !pendingImg)}
              onClick={() => void sendMessage()}
            >
              {streaming ? <LoaderCircle size={17} className="spin" /> : <Send size={17} />}
              发送
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
