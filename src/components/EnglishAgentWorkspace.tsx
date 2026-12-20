"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Camera,
  CheckCircle2,
  FileCheck2,
  History,
  Loader2,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wand2,
  Wrench,
} from "lucide-react";
import { buildAiRequestHeaders } from "@/lib/ai-headers";
import { compressImageFile } from "@/lib/image-utils";
import { MathMarkdown } from "./MathMarkdown";
import {
  ENGLISH_ERROR_CATEGORIES,
  ENGLISH_ESSAY_TYPE_LABEL,
  ENGLISH_GRADE_TRACK_LABEL,
  type AiSettings,
  type EnglishAgentMessage,
  type EnglishErrorCategory,
  type EnglishErrorMemoryItem,
  type EnglishEssayType,
  type EnglishGradeTrack,
  type EssayReviewRecord,
  type StudentProfile,
} from "@/types/study";

interface EnglishAgentWorkspaceProps {
  settings: AiSettings;
  hasServerKey: boolean;
  gradeTrack: EnglishGradeTrack;
  errorMemory: EnglishErrorMemoryItem[];
  essayReviews: EssayReviewRecord[];
  agentMessages: EnglishAgentMessage[];
  studentProfile?: StudentProfile;
  onChangeGradeTrack: (track: EnglishGradeTrack) => void;
  onUpdateErrorMemory: (next: EnglishErrorMemoryItem[]) => void;
  onSaveEssayReview: (review: EssayReviewRecord, updatedMemory: EnglishErrorMemoryItem[]) => void;
  onUpdateEssayReview: (id: string, patch: Partial<EssayReviewRecord>) => void;
  onUpdateAgentMessages: (messages: EnglishAgentMessage[]) => void;
  onJumpToProfile: () => void;
  onNotify: (msg: string) => void;
}

type SubMode = "essay" | "chat" | "memory";

const QUICK_PROMPTS: Record<EnglishGradeTrack, string[]> = {
  middle_school: [
    "复查我最近的英语高频错因，出 3 道中考中译英考考我",
    "中考书面表达如何从第三档提到第五档？给我 4 个考纲内万能连接句",
    "帮我区分初中英语里一般过去时和现在完成时的常见考法",
  ],
  high_school: [
    "复查我的英语错因黑名单，按高考标准出 2 句中译英闭卷测验",
    "高考读后续写怎样用 3500 词内写出动作与情绪细节？给我示范模板",
    "帮我把这句话用非谓语动词或定语从句升格：I was very tired, so I went to bed early.",
  ],
};

export function EnglishAgentWorkspace({
  settings,
  hasServerKey,
  gradeTrack,
  errorMemory,
  essayReviews,
  agentMessages,
  studentProfile,
  onChangeGradeTrack,
  onUpdateErrorMemory,
  onSaveEssayReview,
  onUpdateEssayReview,
  onUpdateAgentMessages,
  onJumpToProfile,
  onNotify,
}: EnglishAgentWorkspaceProps) {
  const [subMode, setSubMode] = useState<SubMode>("essay");

  // 作文精批表单态
  const [essayType, setEssayType] = useState<EnglishEssayType>(
    gradeTrack === "middle_school" ? "practical" : "application"
  );
  const [promptTitle, setPromptTitle] = useState("");
  const [essayText, setEssayText] = useState("");
  const [ocrUncertain, setOcrUncertain] = useState("");
  const [ocrLoading, setOcrLoading] = useState(false);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [selectedReviewId, setSelectedReviewId] = useState<string>(essayReviews[0]?.id || "");
  const [showUpgraded, setShowUpgraded] = useState(false);
  const [drillInput, setDrillInput] = useState("");
  const [drillLoading, setDrillLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Agent 对话态
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);

  // 错因黑名单手动录入态
  const [newErrCategory, setNewErrCategory] = useState<EnglishErrorCategory>("中式表达");
  const [newErrPattern, setNewErrPattern] = useState("");
  const [newErrRule, setNewErrRule] = useState("");

  const activeErrors = useMemo(
    () => errorMemory.filter((e) => e.status !== "resolved"),
    [errorMemory]
  );

  const selectedReview = useMemo(
    () => essayReviews.find((r) => r.id === selectedReviewId) || essayReviews[0] || null,
    [essayReviews, selectedReviewId]
  );

  const isLiveAi = Boolean(settings.apiKey.trim() || hasServerKey);

  async function handlePhotoUpload(file: File | null) {
    if (!file) return;
    setOcrLoading(true);
    setOcrUncertain("");
    try {
      const compressed = await compressImageFile(file, 1600, 0.85);
      const res = await fetch("/api/ai/english-agent", {
        method: "POST",
        headers: buildAiRequestHeaders(settings),
        body: JSON.stringify({
          action: "ocr_essay",
          imageDataUrl: compressed.dataUrl,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        promptTitle?: string;
        recognizedText?: string;
        uncertainNotes?: string;
      };
      if (!res.ok) throw new Error(json.error || "作文识图转写失败");
      if (json.promptTitle && !promptTitle.trim()) {
        setPromptTitle(json.promptTitle);
      }
      setEssayText(json.recognizedText || "");
      setOcrUncertain(json.uncertainNotes || "");
      onNotify("已完成原样转写！请先一眼核对下方英文原文，确认无误再提交精批。");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "作文拍照转写失败");
    } finally {
      setOcrLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleSubmitReview() {
    if (essayText.trim().length < 10) {
      onNotify("请先输入或拍照转写完整的英文作文内容（至少 10 个字符）。");
      return;
    }
    setReviewLoading(true);
    try {
      const res = await fetch("/api/ai/english-agent", {
        method: "POST",
        headers: buildAiRequestHeaders(settings),
        body: JSON.stringify({
          action: "review_essay",
          gradeTrack,
          essayType,
          promptTitle: promptTitle.trim(),
          essayText: essayText.trim(),
          errorMemory,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        review?: EssayReviewRecord;
        updatedErrorMemory?: EnglishErrorMemoryItem[];
      };
      if (!res.ok || !json.review) {
        throw new Error(json.error || "作文精批失败");
      }
      onSaveEssayReview(json.review, json.updatedErrorMemory || errorMemory);
      setSelectedReviewId(json.review.id);
      setDrillInput("");
      setShowUpgraded(false);
      onNotify(
        `精批完成：${json.review.score}/${json.review.maxScore} 分（${json.review.bandLabel}），已更新你的英语错因档案！`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "作文精批失败");
    } finally {
      setReviewLoading(false);
    }
  }

  async function handleSubmitDrill() {
    if (!selectedReview) return;
    if (drillInput.trim().length < 3) {
      onNotify("请先写出你的闭卷仿写英文句子。");
      return;
    }
    setDrillLoading(true);
    try {
      const res = await fetch("/api/ai/english-agent", {
        method: "POST",
        headers: buildAiRequestHeaders(settings),
        body: JSON.stringify({
          action: "check_drill",
          gradeTrack: selectedReview.gradeTrack,
          drillPrompt: selectedReview.drillPrompt,
          drillSubmission: drillInput.trim(),
          errorMemory,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        passed?: boolean;
        feedback?: string;
        updatedErrorMemory?: EnglishErrorMemoryItem[];
      };
      if (!res.ok) throw new Error(json.error || "闭卷验收失败");

      onUpdateEssayReview(selectedReview.id, {
        drillSubmission: drillInput.trim(),
        drillFeedback: json.feedback || "",
        drillPassed: Boolean(json.passed),
      });
      if (json.updatedErrorMemory) {
        onUpdateErrorMemory(json.updatedErrorMemory);
      }
      onNotify(json.passed ? "闭卷仿写验收通过！错因档案已同步更新。" : "发现可改进之处，请查看逐句点评后再改一遍。");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "闭卷验收失败");
    } finally {
      setDrillLoading(false);
    }
  }

  async function handleSendChat(overrideText?: string) {
    const content = (overrideText ?? chatInput).trim();
    if (!content || chatLoading) return;

    const userMsg: EnglishAgentMessage = {
      id: `eng-u-${Date.now()}`,
      role: "user",
      content,
      createdAt: new Date().toISOString(),
    };
    const nextMessages = [...agentMessages, userMsg];
    onUpdateAgentMessages(nextMessages);
    setChatInput("");
    setChatLoading(true);

    try {
      const recentReviewsSummary = essayReviews
        .slice(0, 3)
        .map(
          (r) =>
            `${r.createdAt.slice(0, 10)} ${ENGLISH_ESSAY_TYPE_LABEL[r.essayType]}：${r.score}/${r.maxScore}（${r.bandLabel}），总评：${r.summaryComment}`
        )
        .join("\n");

      const profileWeakSummary = studentProfile
        ? studentProfile.weaknesses
            .filter((w) => w.subject === "英语")
            .slice(0, 5)
            .map((w) => `${w.topic}(权重${w.weight})`)
            .join("；")
        : "";

      const res = await fetch("/api/ai/english-agent", {
        method: "POST",
        headers: buildAiRequestHeaders(settings),
        body: JSON.stringify({
          action: "chat",
          gradeTrack,
          messages: nextMessages.slice(-14).map((m) => ({ role: m.role, content: m.content })),
          errorMemory,
          recentReviewsSummary,
          profileWeakSummary,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        reply?: string;
        toolTraces?: { name: string; summary: string }[];
        updatedErrorMemory?: EnglishErrorMemoryItem[];
      };
      if (!res.ok || !json.reply) {
        throw new Error(json.error || "英语 Agent 回复失败");
      }

      const assistantMsg: EnglishAgentMessage = {
        id: `eng-a-${Date.now()}`,
        role: "assistant",
        content: json.reply,
        toolTraces: json.toolTraces,
        createdAt: new Date().toISOString(),
      };
      onUpdateAgentMessages([...nextMessages, assistantMsg]);
      if (json.updatedErrorMemory) {
        onUpdateErrorMemory(json.updatedErrorMemory);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "英语 Agent 对话失败");
    } finally {
      setChatLoading(false);
    }
  }

  function handleAddManualError() {
    if (!newErrPattern.trim()) {
      onNotify("请填写具体的英语错因习惯或错例。");
      return;
    }
    const nowIso = new Date().toISOString();
    const item: EnglishErrorMemoryItem = {
      id: `eng-err-${Date.now()}`,
      category: newErrCategory,
      pattern: newErrPattern.trim(),
      correctionRule: newErrRule.trim() || "写完作文前逐句自查该类表达。",
      occurrences: 1,
      status: "active",
      lastSeenAt: nowIso,
      createdAt: nowIso,
    };
    onUpdateErrorMemory([item, ...errorMemory]);
    setNewErrPattern("");
    setNewErrRule("");
    onNotify("已记入个人英语错因黑名单，下次批改作文将自动复查。");
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 px-4 pb-16 pt-2">
      {/* 顶部产品聚焦横幅 + 学段切换 */}
      <section
        className="rounded-2xl border p-5"
        style={{
          background: "var(--bg-surface)",
          borderColor: "var(--border)",
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
              >
                <Sparkles size={13} />
                核心提分引擎
              </span>
              {!isLiveAi && (
                <span
                  className="rounded-full px-2.5 py-0.5 text-xs font-medium"
                  style={{ background: "var(--warn-soft)", color: "var(--warn-ink)" }}
                >
                  演示模式（未配置 API Key）
                </span>
              )}
            </div>
            <h1 className="text-xl font-bold tracking-tight" style={{ color: "var(--ink-primary)" }}>
              初高中英语提分 Agent
            </h1>
            <p className="text-sm" style={{ color: "var(--ink-secondary)" }}>
              先核对原文再按考纲 5 档精批 · 自动记住你的高频英语错因 · 考纲词内升格 + 闭卷仿写验收
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(["middle_school", "high_school"] as EnglishGradeTrack[]).map((t) => {
              const active = gradeTrack === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    onChangeGradeTrack(t);
                    setEssayType(t === "middle_school" ? "practical" : "application");
                  }}
                  className="rounded-xl border px-3.5 py-2 text-xs font-semibold transition"
                  style={{
                    background: active ? "var(--brand)" : "var(--bg-surface-elevated)",
                    color: active ? "#ffffff" : "var(--ink-primary)",
                    borderColor: active ? "var(--brand)" : "var(--border)",
                  }}
                >
                  {ENGLISH_GRADE_TRACK_LABEL[t]}
                </button>
              );
            })}
          </div>
        </div>

        {/* 关键指标与子模式切换 */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4" style={{ borderColor: "var(--border)" }}>
          <div className="flex flex-wrap gap-2">
            {[
              { id: "essay" as SubMode, label: "作文考纲精批", icon: FileCheck2, count: essayReviews.length },
              { id: "chat" as SubMode, label: "Agent 对话教练", icon: Bot, count: agentMessages.length },
              { id: "memory" as SubMode, label: "英语错因黑名单", icon: ShieldAlert, count: activeErrors.length },
            ].map((item) => {
              const Icon = item.icon;
              const active = subMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSubMode(item.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition"
                  style={{
                    background: active ? "var(--brand-soft)" : "transparent",
                    color: active ? "var(--brand)" : "var(--ink-secondary)",
                    border: active ? "1px solid var(--brand-border)" : "1px solid transparent",
                  }}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                  {item.count > 0 && (
                    <span
                      className="rounded-full px-1.5 py-0.5 text-[11px] font-semibold"
                      style={{
                        background: active ? "var(--brand)" : "var(--bg-subtle)",
                        color: active ? "#fff" : "var(--ink-secondary)",
                      }}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onJumpToProfile}
            className="text-xs font-medium underline-offset-4 hover:underline"
            style={{ color: "var(--brand)" }}
          >
            查看全科学情画像与题库组卷 →
          </button>
        </div>
      </section>

      {/* ==================== 模式 1：作文考纲精批 ==================== */}
      {subMode === "essay" && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* 左侧：输入 / 拍照 OCR 核对区 */}
          <div className="space-y-4 lg:col-span-5">
            <div
              className="space-y-3.5 rounded-2xl border p-4"
              style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold" style={{ color: "var(--ink-primary)" }}>
                  第一步：输入或拍照转写作文
                </h2>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handlePhotoUpload(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  disabled={ocrLoading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition"
                  style={{
                    background: "var(--bg-surface-elevated)",
                    borderColor: "var(--border-strong)",
                    color: "var(--ink-primary)",
                  }}
                >
                  {ocrLoading ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
                  <span>{ocrLoading ? "原样转写中…" : "拍照转文字核对"}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(
                  gradeTrack === "middle_school"
                    ? (["practical", "general"] as EnglishEssayType[])
                    : (["application", "continuation", "general"] as EnglishEssayType[])
                ).map((et) => {
                  const active = essayType === et;
                  return (
                    <button
                      key={et}
                      type="button"
                      onClick={() => setEssayType(et)}
                      className="rounded-xl border px-2.5 py-2 text-left text-xs font-medium transition"
                      style={{
                        background: active ? "var(--brand-soft)" : "var(--bg-grouped-field)",
                        borderColor: active ? "var(--brand-border)" : "var(--border)",
                        color: active ? "var(--brand)" : "var(--ink-secondary)",
                      }}
                    >
                      {ENGLISH_ESSAY_TYPE_LABEL[et]}
                    </button>
                  );
                })}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: "var(--ink-secondary)" }}>
                  题目要求（可选，填写后可检查审题遗漏）
                </label>
                <input
                  type="text"
                  value={promptTitle}
                  onChange={(e) => setPromptTitle(e.target.value)}
                  placeholder="例如：写信邀请外教参加周五校园文化节，包含时间、地点与两项活动"
                  className="w-full rounded-xl border px-3 py-2 text-sm outline-none"
                  style={{
                    background: "var(--bg-grouped-field)",
                    borderColor: "var(--border)",
                    color: "var(--ink-primary)",
                  }}
                />
              </div>

              {ocrUncertain && (
                <div
                  className="flex items-start gap-2 rounded-xl border p-2.5 text-xs"
                  style={{
                    background: "var(--warn-soft)",
                    borderColor: "var(--warn)",
                    color: "var(--warn-ink)",
                  }}
                >
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                  <span>核对提示：{ocrUncertain}</span>
                </div>
              )}

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-medium" style={{ color: "var(--ink-secondary)" }}>
                    学生英文作文原文（拍照后请先核对再批改）
                  </label>
                  <span className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
                    约 {essayText.trim() ? essayText.trim().split(/\s+/).length : 0} 词
                  </span>
                </div>
                <textarea
                  rows={9}
                  value={essayText}
                  onChange={(e) => setEssayText(e.target.value)}
                  placeholder="直接输入你的英文作文，或点右上角「拍照转文字核对」自动识别手写作文…"
                  className="w-full resize-y rounded-xl border p-3 font-mono text-sm leading-relaxed outline-none"
                  style={{
                    background: "var(--bg-grouped-field)",
                    borderColor: "var(--border)",
                    color: "var(--ink-primary)",
                  }}
                />
              </div>

              {activeErrors.length > 0 && (
                <div
                  className="rounded-xl p-2.5 text-xs"
                  style={{ background: "var(--bg-surface-elevated)", color: "var(--ink-secondary)" }}
                >
                  本次将自动复查你的 <strong style={{ color: "var(--ink-primary)" }}>{activeErrors.length}</strong> 条历史错因黑名单：
                  {activeErrors
                    .slice(0, 3)
                    .map((e) => `「${e.category}」`)
                    .join("、")}
                </div>
              )}

              <button
                type="button"
                disabled={reviewLoading || essayText.trim().length < 10}
                onClick={() => void handleSubmitReview()}
                className="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white transition disabled:opacity-50"
                style={{ background: "var(--brand)" }}
              >
                {reviewLoading ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>按考纲 5 档逐句精批中…</span>
                  </>
                ) : (
                  <>
                    <Wand2 size={16} />
                    <span>开始考纲 5 档精批</span>
                  </>
                )}
              </button>
            </div>

            {/* 历史批改列表 */}
            {essayReviews.length > 0 && (
              <div
                className="space-y-2 rounded-2xl border p-4"
                style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: "var(--ink-secondary)" }}>
                  <History size={14} />
                  <span>历史精批记录（{essayReviews.length} 篇）</span>
                </div>
                <div className="max-h-56 space-y-1.5 overflow-y-auto">
                  {essayReviews.map((r) => {
                    const active = selectedReview?.id === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setSelectedReviewId(r.id);
                          setDrillInput(r.drillSubmission || "");
                          setShowUpgraded(false);
                        }}
                        className="flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition"
                        style={{
                          background: active ? "var(--brand-soft)" : "var(--bg-grouped-field)",
                          borderColor: active ? "var(--brand-border)" : "var(--border)",
                        }}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="truncate font-medium" style={{ color: "var(--ink-primary)" }}>
                            {r.promptTitle}
                          </div>
                          <div className="mt-0.5 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                            {r.createdAt.slice(0, 10)} · {r.bandLabel}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="font-bold" style={{ color: "var(--brand)" }}>
                            {r.score}/{r.maxScore}
                          </div>
                          {r.drillPassed && (
                            <span className="text-[10px]" style={{ color: "var(--ok-ink)" }}>
                              已闭卷通过
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 右侧：精批报告 + 闭卷仿写验收 */}
          <div className="space-y-4 lg:col-span-7">
            {!selectedReview ? (
              <div
                className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border p-8 text-center"
                style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
              >
                <FileCheck2 size={36} style={{ color: "var(--brand)" }} />
                <h3 className="mt-3 text-base font-semibold" style={{ color: "var(--ink-primary)" }}>
                  提交你的第一篇初高中英语作文
                </h3>
                <p className="mt-1.5 max-w-md text-xs leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
                  与普通 AI 泛泛夸奖不同：我会严格按中考/高考 5 档评分，记住你的语法与中式表达老毛病，只在考纲词范围内升格，并出 2 句闭卷仿写题确认你真的学会。
                </p>
              </div>
            ) : (
              <>
                {/* 得分与档位卡片 */}
                <div
                  className="rounded-2xl border p-5"
                  style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium" style={{ color: "var(--ink-muted)" }}>
                        {ENGLISH_GRADE_TRACK_LABEL[selectedReview.gradeTrack]} ·{" "}
                        {ENGLISH_ESSAY_TYPE_LABEL[selectedReview.essayType]}
                      </div>
                      <h3 className="mt-1 text-base font-bold" style={{ color: "var(--ink-primary)" }}>
                        {selectedReview.promptTitle}
                      </h3>
                    </div>
                    <div className="text-right">
                      <div className="text-2xl font-bold" style={{ color: "var(--brand)" }}>
                        {selectedReview.score}
                        <span className="text-sm font-normal" style={{ color: "var(--ink-muted)" }}>
                          {" "}
                          / {selectedReview.maxScore}
                        </span>
                      </div>
                      <div className="text-xs font-semibold" style={{ color: "var(--warn-ink)" }}>
                        {selectedReview.bandLabel}
                      </div>
                    </div>
                  </div>

                  <p className="mt-3 text-sm leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
                    {selectedReview.summaryComment}
                  </p>

                  {selectedReview.recurringHits.length > 0 && (
                    <div
                      className="mt-3 rounded-xl border p-3 text-xs"
                      style={{
                        background: "var(--danger-soft)",
                        borderColor: "var(--danger)",
                        color: "var(--danger-ink)",
                      }}
                    >
                      <div className="font-semibold">复发历史错因预警：</div>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4">
                        {selectedReview.recurringHits.map((hit, idx) => (
                          <li key={idx}>{hit}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* 逐句诊断 */}
                <div
                  className="space-y-3 rounded-2xl border p-5"
                  style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
                >
                  <h4 className="text-sm font-semibold" style={{ color: "var(--ink-primary)" }}>
                    逐句硬伤诊断与考纲词内升格（{selectedReview.issues.length} 处）
                  </h4>
                  <div className="space-y-3">
                    {selectedReview.issues.map((issue, idx) => (
                      <div
                        key={idx}
                        className="space-y-2 rounded-xl border p-3.5 text-xs"
                        style={{
                          background: "var(--bg-grouped-field)",
                          borderColor: "var(--border)",
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="rounded-md px-2 py-0.5 font-semibold"
                            style={{ background: "var(--danger-soft)", color: "var(--danger-ink)" }}
                          >
                            #{idx + 1} {issue.issueType}
                          </span>
                        </div>
                        <div>
                          <span style={{ color: "var(--ink-muted)" }}>原句：</span>
                          <span className="font-mono line-through" style={{ color: "var(--danger-ink)" }}>
                            {issue.original}
                          </span>
                        </div>
                        <div style={{ color: "var(--ink-secondary)" }}>{issue.explanation}</div>
                        <div>
                          <span style={{ color: "var(--ink-muted)" }}>正确改法：</span>
                          <span className="font-mono font-medium" style={{ color: "var(--ok-ink)" }}>
                            {issue.corrected}
                          </span>
                        </div>
                        {issue.upgraded && (
                          <div>
                            <span style={{ color: "var(--ink-muted)" }}>考纲升格：</span>
                            <span className="font-mono font-semibold" style={{ color: "var(--brand)" }}>
                              {issue.upgraded}
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* 考纲升格范文（默认折叠，防止学生直接抄袭跳过闭卷练习） */}
                  {selectedReview.upgradedVersion && (
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => setShowUpgraded((v) => !v)}
                        className="text-xs font-semibold underline-offset-4 hover:underline"
                        style={{ color: "var(--brand)" }}
                      >
                        {showUpgraded ? "收起考纲词内升格范文" : "展开查看考纲词内升格范文（建议先做下方闭卷仿写）"}
                      </button>
                      {showUpgraded && (
                        <pre
                          className="mt-2 whitespace-pre-wrap rounded-xl border p-3.5 font-mono text-xs leading-relaxed"
                          style={{
                            background: "var(--bg-grouped-field)",
                            borderColor: "var(--border)",
                            color: "var(--ink-primary)",
                          }}
                        >
                          {selectedReview.upgradedVersion}
                        </pre>
                      )}
                    </div>
                  )}
                </div>

                {/* 闭卷仿写验收 */}
                <div
                  className="space-y-3 rounded-2xl border p-5"
                  style={{ background: "var(--bg-surface)", borderColor: "var(--brand-border)" }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold" style={{ color: "var(--ink-primary)" }}>
                      第二步：闭卷仿写验收（真正改掉老毛病）
                    </h4>
                    {selectedReview.drillPassed && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                        style={{ background: "var(--ok-soft)", color: "var(--ok-ink)" }}
                      >
                        <CheckCircle2 size={13} />
                        已验收通过
                      </span>
                    )}
                  </div>
                  <div
                    className="whitespace-pre-wrap rounded-xl p-3 text-xs leading-relaxed"
                    style={{ background: "var(--bg-grouped-field)", color: "var(--ink-primary)" }}
                  >
                    {selectedReview.drillPrompt}
                  </div>
                  <textarea
                    rows={3}
                    value={drillInput}
                    onChange={(e) => setDrillInput(e.target.value)}
                    placeholder="请不看范文，写出上面 2 句的英文译文…"
                    className="w-full rounded-xl border p-3 font-mono text-sm outline-none"
                    style={{
                      background: "var(--bg-grouped-field)",
                      borderColor: "var(--border)",
                      color: "var(--ink-primary)",
                    }}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={drillLoading}
                      onClick={() => void handleSubmitDrill()}
                      className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                      style={{ background: "var(--brand)" }}
                    >
                      {drillLoading ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                      <span>{drillLoading ? "验收批改中…" : "提交闭卷验收"}</span>
                    </button>
                  </div>
                  {selectedReview.drillFeedback && (
                    <div
                      className="rounded-xl border p-3 text-xs leading-relaxed"
                      style={{
                        background: selectedReview.drillPassed ? "var(--ok-soft)" : "var(--warn-soft)",
                        borderColor: selectedReview.drillPassed ? "var(--ok)" : "var(--warn)",
                        color: selectedReview.drillPassed ? "var(--ok-ink)" : "var(--warn-ink)",
                      }}
                    >
                      {selectedReview.drillFeedback}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================== 模式 2：英语提分 Agent 对话 ==================== */}
      {subMode === "chat" && (
        <div
          className="flex flex-col rounded-2xl border p-4"
          style={{ background: "var(--bg-surface)", borderColor: "var(--border)", minHeight: "520px" }}
        >
          <div className="mb-3 flex flex-wrap gap-2">
            {QUICK_PROMPTS[gradeTrack].map((q, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => void handleSendChat(q)}
                className="rounded-full border px-3 py-1.5 text-xs transition hover:opacity-90"
                style={{
                  background: "var(--bg-surface-elevated)",
                  borderColor: "var(--border)",
                  color: "var(--ink-secondary)",
                }}
              >
                {q}
              </button>
            ))}
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto py-2">
            {agentMessages.length === 0 ? (
              <div className="py-16 text-center text-sm" style={{ color: "var(--ink-muted)" }}>
                我是你的初高中英语提分 Agent。你可以问语法、让我就你的老毛病出中译英，或贴一段英语长难句拆解；我会自动调用工具把新发现的错因写进你的档案。
              </div>
            ) : (
              agentMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
                >
                  {msg.toolTraces && msg.toolTraces.length > 0 && (
                    <div className="mb-1.5 flex flex-wrap gap-1.5">
                      {msg.toolTraces.map((tr, i) => (
                        <span
                          key={i}
                          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px]"
                          style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
                        >
                          <Wrench size={11} />
                          {tr.summary}
                        </span>
                      ))}
                    </div>
                  )}
                  <div
                    className="max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed"
                    style={{
                      background:
                        msg.role === "user" ? "var(--brand)" : "var(--bg-surface-elevated)",
                      color: msg.role === "user" ? "#ffffff" : "var(--ink-primary)",
                    }}
                  >
                    {msg.role === "user" ? (
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    ) : (
                      <MathMarkdown content={msg.content} />
                    )}
                  </div>
                </div>
              ))
            )}
            {chatLoading && (
              <div className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs" style={{ background: "var(--bg-surface-elevated)", color: "var(--ink-secondary)" }}>
                <Loader2 size={14} className="animate-spin" />
                <span>英语 Agent 正在检索记忆并思考…</span>
              </div>
            )}
          </div>

          <div className="mt-3 flex items-end gap-2 border-t pt-3" style={{ borderColor: "var(--border)" }}>
            <textarea
              rows={2}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendChat();
                }
              }}
              placeholder="输入英语问题、中译英作答，或粘贴一个你想升格的英语句子（Enter 发送）…"
              className="flex-1 resize-none rounded-xl border px-3 py-2 text-sm outline-none"
              style={{
                background: "var(--bg-grouped-field)",
                borderColor: "var(--border)",
                color: "var(--ink-primary)",
              }}
            />
            <button
              type="button"
              disabled={chatLoading || !chatInput.trim()}
              onClick={() => void handleSendChat()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-white disabled:opacity-50"
              style={{ background: "var(--brand)" }}
            >
              <Send size={15} />
              <span>发送</span>
            </button>
          </div>
        </div>
      )}

      {/* ==================== 模式 3：个人英语错因黑名单 ==================== */}
      {subMode === "memory" && (
        <div className="space-y-4">
          <div
            className="rounded-2xl border p-4"
            style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
          >
            <h3 className="text-sm font-semibold" style={{ color: "var(--ink-primary)" }}>
              手动补充一条个人英语错因（批改作文与 Agent 对话也会自动写入）
            </h3>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-12">
              <select
                value={newErrCategory}
                onChange={(e) => setNewErrCategory(e.target.value as EnglishErrorCategory)}
                className="rounded-xl border px-3 py-2 text-xs outline-none sm:col-span-3"
                style={{
                  background: "var(--bg-grouped-field)",
                  borderColor: "var(--border)",
                  color: "var(--ink-primary)",
                }}
              >
                {ENGLISH_ERROR_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                value={newErrPattern}
                onChange={(e) => setNewErrPattern(e.target.value)}
                placeholder="典型错例或习惯（如：because 与 so 连用）"
                className="rounded-xl border px-3 py-2 text-xs outline-none sm:col-span-4"
                style={{
                  background: "var(--bg-grouped-field)",
                  borderColor: "var(--border)",
                  color: "var(--ink-primary)",
                }}
              />
              <input
                value={newErrRule}
                onChange={(e) => setNewErrRule(e.target.value)}
                placeholder="正确规则/避坑口诀"
                className="rounded-xl border px-3 py-2 text-xs outline-none sm:col-span-3"
                style={{
                  background: "var(--bg-grouped-field)",
                  borderColor: "var(--border)",
                  color: "var(--ink-primary)",
                }}
              />
              <button
                type="button"
                onClick={handleAddManualError}
                className="inline-flex items-center justify-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold text-white sm:col-span-2"
                style={{ background: "var(--brand)" }}
              >
                <Plus size={14} />
                <span>添加</span>
              </button>
            </div>
          </div>

          {errorMemory.length === 0 ? (
            <div
              className="rounded-2xl border p-10 text-center text-sm"
              style={{ background: "var(--bg-surface)", borderColor: "var(--border)", color: "var(--ink-muted)" }}
            >
              目前还没有英语错因记录。提交 1 篇作文精批，或在对话教练中做 2 道翻译题，Agent 会自动为你建立专属错因黑名单。
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {errorMemory.map((item) => (
                <div
                  key={item.id}
                  className="space-y-2 rounded-2xl border p-4"
                  style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="rounded-md px-2 py-0.5 text-xs font-semibold"
                        style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
                      >
                        {item.category}
                      </span>
                      <span className="text-xs font-medium" style={{ color: "var(--danger-ink)" }}>
                        复发 {item.occurrences} 次
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={item.status}
                        onChange={(e) => {
                          const nextStatus = e.target.value as EnglishErrorMemoryItem["status"];
                          onUpdateErrorMemory(
                            errorMemory.map((x) =>
                              x.id === item.id ? { ...x, status: nextStatus } : x
                            )
                          );
                        }}
                        className="rounded-lg border px-2 py-1 text-[11px]"
                        style={{
                          background: "var(--bg-grouped-field)",
                          borderColor: "var(--border)",
                          color: "var(--ink-primary)",
                        }}
                      >
                        <option value="active">高频未消</option>
                        <option value="improving">改善中</option>
                        <option value="resolved">已改掉</option>
                      </select>
                      <button
                        type="button"
                        aria-label="删除错因"
                        onClick={() =>
                          onUpdateErrorMemory(errorMemory.filter((x) => x.id !== item.id))
                        }
                        className="rounded-lg p-1 hover:opacity-80"
                        style={{ color: "var(--ink-muted)" }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  <div className="text-sm font-medium" style={{ color: "var(--ink-primary)" }}>
                    {item.pattern}
                  </div>
                  <div className="text-xs leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
                    避坑规则：{item.correctionRule}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
