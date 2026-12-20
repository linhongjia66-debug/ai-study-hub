"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  BookPlus,
  Compass,
  LoaderCircle,
  Menu,
  MessageSquarePlus,
  Plus,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { buildAiRequestHeaders } from "@/lib/ai-headers";
import { shouldShowTutorBubbleActions } from "@/lib/ai-prompts";
import { compressImageFile } from "@/lib/image-utils";
import { latexToReadablePreview } from "@/lib/math-markdown";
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
  pendingAutoPrompt,
  onAutoPromptConsumed,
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
  pendingAutoPrompt?: {
    id: number;
    text: string;
    mode: TutorMode;
    imageDataUrl?: string;
  } | null;
  onAutoPromptConsumed?: () => void;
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
  const [showMobileDrawer, setShowMobileDrawer] = useState(false);

  const imgInputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const consumedAutoIdRef = useRef<number>(0);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [activeThread?.messages.length, streaming]);

  useEffect(() => {
    if (
      pendingAutoPrompt &&
      (pendingAutoPrompt.text.trim() || pendingAutoPrompt.imageDataUrl) &&
      pendingAutoPrompt.id !== consumedAutoIdRef.current &&
      activeThread &&
      !streaming
    ) {
      consumedAutoIdRef.current = pendingAutoPrompt.id;
      onAutoPromptConsumed?.();
      void sendMessage(
        pendingAutoPrompt.text,
        pendingAutoPrompt.mode,
        pendingAutoPrompt.imageDataUrl
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAutoPrompt, activeThread?.id]);

  async function handleAttachImage(file: File) {
    if (!file.type.startsWith("image/")) {
      setChatError("仅支持上传图片格式（JPG/PNG/WebP）。");
      return;
    }
    try {
      const compressed = await compressImageFile(file, 1024, 0.76);
      setPendingImg(compressed.dataUrl);
      setChatError("");
    } catch (e) {
      setChatError(e instanceof Error ? e.message : "图片读取失败");
    }
  }

  async function sendMessage(
    overrideText?: string,
    overrideMode?: TutorMode,
    overrideImg?: string
  ) {
    if (!activeThread || streaming) return;
    const isOverride = overrideText !== undefined || overrideImg !== undefined;
    const text = (overrideText !== undefined ? overrideText : input).trim();
    const img = overrideImg !== undefined ? overrideImg : isOverride ? "" : pendingImg;
    if (!text && !img) return;

    const mode: TutorMode = overrideMode || activeThread.mode;
    setChatError("");
    if (!isOverride) {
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
        ? (latexToReadablePreview(text) || "拍照提问").slice(0, 26)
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
        <h3>开始一次 AI 导师辅导对话</h3>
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

  function renderThreadList(closeOnPick: boolean) {
    return (
      <div className="thread-list">
        {threads.map((t) => (
          <div key={t.id} className={`thread-item ${t.id === activeThread.id ? "active" : ""}`}>
            <button
              type="button"
              className="thread-select-btn"
              onClick={() => {
                onSelectThread(t.id);
                if (closeOnPick) setShowMobileDrawer(false);
              }}
            >
              <span className="thread-title">{latexToReadablePreview(t.title)}</span>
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
    );
  }

  function handleSwitchMode(nextMode: TutorMode) {
    if (!activeThread || activeThread.mode === nextMode) return;
    onUpdateThread(activeThread.id, (t) => {
      // 如果当前会话仍停留在初始欢迎语（尚未开始真正问答），同步更新欢迎语与徽章中的模式描述
      const hasUserMessage = t.messages.some((m) => m.role === "user");
      if (!hasUserMessage && t.messages.length === 1 && t.messages[0].role === "assistant") {
        const first = t.messages[0];
        const nextWelcomeContent =
          nextMode === "step_by_step"
            ? first.content
                .replace(/当前为\s*\*\*一键解答\*\*\s*模式/g, "当前为 **一步一步教** 模式")
                .replace(/已进入\s*\*\*一键解答\*\*\s*模式/g, "已进入 **一步一步教** 模式")
                .replace(/（一键解答模式）/g, "（一步一步教模式）")
            : first.content
                .replace(/当前为\s*\*\*一步一步教\*\*\s*模式/g, "当前为 **一键解答** 模式")
                .replace(/已进入\s*\*\*一步一步教\*\*\s*模式/g, "已进入 **一键解答** 模式")
                .replace(/（一步一步教模式）/g, "（一键解答模式）");
        return {
          ...t,
          mode: nextMode,
          messages: [{ ...first, mode: nextMode, content: nextWelcomeContent }],
        };
      }
      return { ...t, mode: nextMode };
    });
  }

  return (
    <div className="chat-layout">
      <aside className="thread-sidebar">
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
        {renderThreadList(false)}
      </aside>

      <section className="chat-main">
        <div className="chat-topbar">
          <button
            type="button"
            className="ios-circle-btn chat-mobile-drawer-btn"
            aria-label="打开历史会话列表"
            onClick={() => setShowMobileDrawer(true)}
          >
            <Menu size={17} />
          </button>

          <div className="chat-mode-capsule" role="tablist" aria-label="切换问答模式">
            <button
              type="button"
              role="tab"
              aria-selected={activeThread.mode === "step_by_step"}
              className={activeThread.mode === "step_by_step" ? "active" : ""}
              onClick={() => handleSwitchMode("step_by_step")}
            >
              <Compass size={14} />
              一步步教
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeThread.mode === "direct_answer"}
              className={activeThread.mode === "direct_answer" ? "active" : ""}
              onClick={() => handleSwitchMode("direct_answer")}
            >
              <Zap size={14} />
              一键解答
            </button>
          </div>

          <button
            type="button"
            className="ios-circle-btn chat-new-thread-btn"
            title={isLiveAi ? "AI 导师在线 · 新建对话" : "新建对话"}
            aria-label="新建对话"
            onClick={() => onCreateThread(activeThread.mode)}
          >
            <MessageSquarePlus size={16} />
          </button>
        </div>

        {linkedMistake && (
          <details className="linked-mistake-bar">
            <summary>
              关联错题：[{linkedMistake.subject}] {linkedMistake.topic}（点击展开）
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
                {m.role === "user" ? (
                  <div className="bubble-user-pill">
                    {m.imageDataUrl && (
                      <img src={m.imageDataUrl} alt="提问附图" className="chat-attached-img" />
                    )}
                    <MathMarkdown content={m.content} />
                  </div>
                ) : (
                  <div className="bubble-ai-flow">
                    <div className="bubble-ai-badge">
                      <Sparkles size={12} />
                      <span>
                        AI 导师 · {m.mode === "direct_answer" ? "一键解答" : "一步一步教"}
                      </span>
                    </div>
                    {m.imageDataUrl && (
                      <img src={m.imageDataUrl} alt="提问附图" className="chat-attached-img" />
                    )}
                    {m.content ? (
                      <MathMarkdown content={m.content} />
                    ) : (
                      <span className="typing-dots">正在思考与整理步骤…</span>
                    )}

                    {shouldShowTutorBubbleActions({
                      assistantContent: m.content,
                      streaming,
                      hasLinkedMistake: !!linkedMistake,
                      prevUserContent: prevUser?.content,
                      prevUserHasImage: !!prevUser?.imageDataUrl,
                    }) && (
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
                )}
              </div>
            );
          })}
          <div ref={endRef} />
        </div>

        {chatError && (
          <div className="alert error" style={{ margin: "0 14px 8px" }}>
            {chatError}
          </div>
        )}

        <div className="chat-composer">
          {activeThread.mode === "step_by_step" && (
            <div className="quick-prompts">
              <button
                type="button"
                disabled={streaming}
                onClick={() =>
                  sendMessage("我没太看懂这道题的切入点，能给我一个最小的起点提示吗？", "step_by_step")
                }
              >
                给个起点提示
              </button>
              <button
                type="button"
                disabled={streaming}
                onClick={() =>
                  sendMessage("这一步我还是有点卡壳，能再拆细一点讲吗？", "step_by_step")
                }
              >
                再拆细点讲
              </button>
              <button
                type="button"
                disabled={streaming}
                onClick={() =>
                  sendMessage(
                    "我卡住了，请切换到一键解答模式，直接给我完整规范解析和通法总结。",
                    "direct_answer"
                  )
                }
              >
                直接看完整解析
              </button>
            </div>
          )}

          {pendingImg && (
            <div className="pending-img-bar">
              <img src={pendingImg} alt="待发送图片" />
              <span className="meta-muted">已附带 1 张题目图片</span>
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

          <div className="ios-composer-pill">
            <button
              type="button"
              className="ios-composer-circle"
              title="拍照或上传题目图片"
              aria-label="上传题目图片"
              disabled={streaming}
              onClick={() => imgInputRef.current?.click()}
            >
              <Plus size={19} />
            </button>
            <textarea
              rows={1}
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
                  ? "有问题，随时问…"
                  : "输入题目或粘贴截图，直接给规范解析…"
              }
              disabled={streaming}
            />
            <button
              type="button"
              className="ios-composer-send"
              aria-label="发送消息"
              disabled={streaming || (!input.trim() && !pendingImg)}
              onClick={() => void sendMessage()}
            >
              {streaming ? <LoaderCircle size={17} className="spin" /> : <ArrowUp size={18} />}
            </button>
          </div>
        </div>
      </section>

      {showMobileDrawer && (
        <div
          className="chat-drawer-mask"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowMobileDrawer(false);
          }}
        >
          <div className="chat-drawer-panel">
            <div className="modal-head">
              <h2>问答历史</h2>
              <button
                type="button"
                className="icon-btn"
                aria-label="关闭历史列表"
                onClick={() => setShowMobileDrawer(false)}
              >
                <X size={18} />
              </button>
            </div>
            <button
              type="button"
              className="btn-primary wide"
              onClick={() => {
                onCreateThread(activeThread.mode);
                setShowMobileDrawer(false);
              }}
            >
              <MessageSquarePlus size={16} />
              开启新对话
            </button>
            {renderThreadList(true)}
          </div>
        </div>
      )}
    </div>
  );
}
