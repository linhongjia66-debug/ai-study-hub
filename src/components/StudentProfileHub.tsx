"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Database,
  FileText,
  Layers,
  Loader2,
  Printer,
  RefreshCw,
  Sparkles,
  Target,
} from "lucide-react";
import { buildAiRequestHeaders } from "@/lib/ai-headers";
import { buildLocalStudentProfile } from "@/lib/paper-assembler";
import { MathMarkdown } from "./MathMarkdown";
import {
  ENGLISH_GRADE_TRACK_LABEL,
  SUBJECTS,
  type AiSettings,
  type AssembledPaper,
  type StudentProfile,
  type StudyWorkspaceData,
  type Subject,
} from "@/types/study";

interface StudentProfileHubProps {
  workspace: StudyWorkspaceData;
  settings: AiSettings;
  onUpdateProfile: (profile: StudentProfile) => void;
  onSaveAssembledPaper: (paper: AssembledPaper) => void;
  onNotify: (msg: string) => void;
}

export function StudentProfileHub({
  workspace,
  settings,
  onUpdateProfile,
  onSaveAssembledPaper,
  onNotify,
}: StudentProfileHubProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [bankTotal, setBankTotal] = useState<number | null>(null);
  const [targetSubject, setTargetSubject] = useState<Subject | "全科">("全科");
  const [questionCount, setQuestionCount] = useState<number>(6);
  const [customTopicsInput, setCustomTopicsInput] = useState("");
  const [assembling, setAssembling] = useState(false);
  const [activePaperId, setActivePaperId] = useState<string>(
    workspace.assembledPapers?.[0]?.id || ""
  );
  const [showAnswers, setShowAnswers] = useState(false);

  const profile: StudentProfile = useMemo(
    () => workspace.studentProfile || buildLocalStudentProfile(workspace),
    [workspace]
  );

  const assembledPapers = workspace.assembledPapers || [];
  const activePaper =
    assembledPapers.find((p) => p.id === activePaperId) || assembledPapers[0] || null;

  useEffect(() => {
    let active = true;
    fetch("/api/question-bank")
      .then((r) => r.json() as Promise<{ total?: number }>)
      .then((json) => {
        if (active && typeof json.total === "number") {
          setBankTotal(json.total);
        }
      })
      .catch(() => {
        if (active) setBankTotal(0);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleRefreshProfile() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/ai/profile", {
        method: "POST",
        headers: buildAiRequestHeaders(settings),
        body: JSON.stringify({
          englishGradeTrack: workspace.englishGradeTrack || "high_school",
          mistakes: workspace.mistakes,
          englishErrorMemory: workspace.englishErrorMemory || [],
          essayReviews: workspace.essayReviews || [],
          paperAnalyses: workspace.paperAnalyses || [],
        }),
      });
      const json = (await res.json()) as { error?: string; profile?: StudentProfile };
      if (!res.ok || !json.profile) {
        throw new Error(json.error || "刷新学情画像失败");
      }
      onUpdateProfile(json.profile);
      onNotify("全科学情画像已基于最新英语错因、试卷分析与错题本更新！");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "刷新学情画像失败");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleAssemblePaper() {
    setAssembling(true);
    try {
      const customTopics = customTopicsInput
        .split(/[,，、;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch("/api/question-bank/assemble", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetSubject,
          gradeTrack: workspace.englishGradeTrack || "high_school",
          weaknesses: profile.weaknesses,
          customTopics,
          count: questionCount,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        paper?: AssembledPaper;
        bankTotal?: number;
      };
      if (!res.ok || !json.paper) {
        throw new Error(json.error || "相似题组卷失败");
      }
      if (typeof json.bankTotal === "number") setBankTotal(json.bankTotal);
      onSaveAssembledPaper(json.paper);
      setActivePaperId(json.paper.id);
      setShowAnswers(false);
      onNotify(
        json.paper.questions.length > 0
          ? `已从题库匹配出 ${json.paper.questions.length} 道相似题并生成专项卷！`
          : json.paper.notice || "当前题库暂无可匹配题目。"
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "相似题组卷失败");
    } finally {
      setAssembling(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 px-4 pb-16 pt-2">
      {/* 顶部学情画像总览 */}
      <section
        className="rounded-2xl border p-5"
        style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium" style={{ color: "var(--brand)" }}>
              <Target size={14} />
              <span>{ENGLISH_GRADE_TRACK_LABEL[profile.gradeTrack]} · 动态学情画像</span>
            </div>
            <h1 className="mt-1 text-xl font-bold" style={{ color: "var(--ink-primary)" }}>
              学生全科学情画像 & 题库相似题组卷
            </h1>
            <p className="mt-1 text-xs" style={{ color: "var(--ink-muted)" }}>
              最近更新：{profile.updatedAt.slice(0, 16).replace("T", " ")} · 融合英语错因黑名单、作文记录、全科试卷分析与错题档案
            </p>
          </div>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleRefreshProfile()}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            style={{ background: "var(--brand)" }}
          >
            {refreshing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            <span>{refreshing ? "AI 汇总中…" : "AI 刷新学情画像"}</span>
          </button>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div
            className="rounded-xl p-3.5 text-sm leading-relaxed"
            style={{ background: "var(--bg-grouped-field)", color: "var(--ink-primary)" }}
          >
            <div className="mb-1 text-xs font-semibold" style={{ color: "var(--brand)" }}>
              全科综合画像
            </div>
            {profile.overallSummary}
          </div>
          <div
            className="rounded-xl p-3.5 text-sm leading-relaxed"
            style={{ background: "var(--bg-grouped-field)", color: "var(--ink-primary)" }}
          >
            <div className="mb-1 text-xs font-semibold" style={{ color: "var(--ok-ink)" }}>
              英语核心专项诊断
            </div>
            {profile.englishFocusSummary}
          </div>
        </div>

        {/* 亮点与本周计划 */}
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div className="rounded-xl border p-3.5" style={{ borderColor: "var(--border)" }}>
            <div className="text-xs font-semibold" style={{ color: "var(--ink-secondary)" }}>
              当前优势与进步
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs" style={{ color: "var(--ink-primary)" }}>
              {profile.strengths.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl border p-3.5" style={{ borderColor: "var(--border)" }}>
            <div className="text-xs font-semibold" style={{ color: "var(--ink-secondary)" }}>
              本周可执行提分计划
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs" style={{ color: "var(--ink-primary)" }}>
              {profile.weeklyStudyPlan.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* 薄弱知识点权重排行 & 学科分布 */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section
          className="space-y-3 rounded-2xl border p-5 lg:col-span-7"
          style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
        >
          <h2 className="text-sm font-semibold" style={{ color: "var(--ink-primary)" }}>
            高频薄弱知识点排行（组卷匹配核心依据）
          </h2>
          {profile.weaknesses.length === 0 ? (
            <div className="py-8 text-center text-xs" style={{ color: "var(--ink-muted)" }}>
              暂无薄弱点记录。先去「英语提分 Agent」批改作文或在「全科试卷分析」上传一份已批改试卷吧。
            </div>
          ) : (
            <div className="space-y-2.5">
              {profile.weaknesses.slice(0, 8).map((w, idx) => (
                <div
                  key={`${w.subject}-${w.topic}-${idx}`}
                  className="space-y-1.5 rounded-xl border p-3 text-xs"
                  style={{ background: "var(--bg-grouped-field)", borderColor: "var(--border)" }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold" style={{ color: "var(--ink-primary)" }}>
                      <span
                        className="rounded-md px-1.5 py-0.5 text-[11px]"
                        style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
                      >
                        {w.subject}
                      </span>
                      <span>{w.topic}</span>
                    </div>
                    <span className="font-mono font-bold" style={{ color: "var(--danger-ink)" }}>
                      薄弱指数 {w.weight}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: "var(--bg-subtle)" }}>
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, Math.max(10, w.weight))}%`,
                        background: w.weight >= 65 ? "var(--danger)" : "var(--warn)",
                      }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                    <span>错因：{w.errorType}</span>
                    <span>来源：{w.sources.join(" / ")}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 分学科薄弱概览 */}
        <section
          className="space-y-3 rounded-2xl border p-5 lg:col-span-5"
          style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
        >
          <h2 className="text-sm font-semibold" style={{ color: "var(--ink-primary)" }}>
            各学科分布概览
          </h2>
          {profile.subjectScores.length === 0 ? (
            <div className="py-8 text-center text-xs" style={{ color: "var(--ink-muted)" }}>
              等待数据汇入…
            </div>
          ) : (
            <div className="space-y-2.5">
              {profile.subjectScores.map((sc) => (
                <div
                  key={sc.subject}
                  className="rounded-xl border p-3 text-xs"
                  style={{ background: "var(--bg-grouped-field)", borderColor: "var(--border)" }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold" style={{ color: "var(--ink-primary)" }}>
                      {sc.subject}
                    </span>
                    <span style={{ color: "var(--ink-secondary)" }}>
                      薄弱项 {sc.weaknessCount} 个 · 掌握度 {sc.masteryRate}%
                    </span>
                  </div>
                  {sc.topTopics.length > 0 && (
                    <div className="mt-1.5 truncate text-[11px]" style={{ color: "var(--ink-muted)" }}>
                      焦点：{sc.topTopics.join("、")}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* ==================== 题库相似题组卷工作台 ==================== */}
      <section
        className="space-y-4 rounded-2xl border p-5"
        style={{ background: "var(--bg-surface)", borderColor: "var(--brand-border)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Layers size={16} style={{ color: "var(--brand)" }} />
              <h2 className="text-base font-bold" style={{ color: "var(--ink-primary)" }}>
                按学情画像从题库匹配相似题组卷
              </h2>
            </div>
            <p className="mt-1 text-xs" style={{ color: "var(--ink-secondary)" }}>
              基于上方薄弱知识点与错因标签，从标准题库中计算相似度自动抽题组卷。
            </p>
          </div>
          <div
            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium"
            style={{
              background: bankTotal === 0 ? "var(--warn-soft)" : "var(--ok-soft)",
              borderColor: bankTotal === 0 ? "var(--warn)" : "var(--ok)",
              color: bankTotal === 0 ? "var(--warn-ink)" : "var(--ok-ink)",
            }}
          >
            <Database size={13} />
            <span>
              当前题库容量：{bankTotal === null ? "查询中…" : `${bankTotal} 题`}
            </span>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-12">
          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-medium" style={{ color: "var(--ink-secondary)" }}>
              组卷学科
            </label>
            <select
              value={targetSubject}
              onChange={(e) => setTargetSubject(e.target.value as Subject | "全科")}
              className="w-full rounded-xl border px-3 py-2 text-sm outline-none"
              style={{
                background: "var(--bg-grouped-field)",
                borderColor: "var(--border)",
                color: "var(--ink-primary)",
              }}
            >
              <option value="全科">全科薄弱点混组</option>
              {SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium" style={{ color: "var(--ink-secondary)" }}>
              目标题量
            </label>
            <select
              value={questionCount}
              onChange={(e) => setQuestionCount(Number(e.target.value))}
              className="w-full rounded-xl border px-3 py-2 text-sm outline-none"
              style={{
                background: "var(--bg-grouped-field)",
                borderColor: "var(--border)",
                color: "var(--ink-primary)",
              }}
            >
              {[3, 5, 6, 8, 10].map((n) => (
                <option key={n} value={n}>
                  {n} 题
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-5">
            <label className="mb-1 block text-xs font-medium" style={{ color: "var(--ink-secondary)" }}>
              额外指定知识点（可选，逗号分隔）
            </label>
            <input
              value={customTopicsInput}
              onChange={(e) => setCustomTopicsInput(e.target.value)}
              placeholder="如：定语从句, 非谓语动词, 二次函数"
              className="w-full rounded-xl border px-3 py-2 text-sm outline-none"
              style={{
                background: "var(--bg-grouped-field)",
                borderColor: "var(--border)",
                color: "var(--ink-primary)",
              }}
            />
          </div>
          <div className="flex items-end md:col-span-2">
            <button
              type="button"
              disabled={assembling}
              onClick={() => void handleAssemblePaper()}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold text-white disabled:opacity-50"
              style={{ background: "var(--brand)" }}
            >
              {assembling ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              <span>{assembling ? "匹配中…" : "一键组卷"}</span>
            </button>
          </div>
        </div>

        {/* 组卷结果展示 */}
        {activePaper && (
          <div
            className="space-y-3 rounded-2xl border p-4"
            style={{ background: "var(--bg-grouped-field)", borderColor: "var(--border)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold" style={{ color: "var(--ink-primary)" }}>
                  {activePaper.title}
                </h3>
                <div className="mt-0.5 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                  命中薄弱考点：
                  {activePaper.targetWeakTopics.length > 0
                    ? activePaper.targetWeakTopics.join("、")
                    : "通用匹配"}
                </div>
              </div>
              {activePaper.questions.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAnswers((v) => !v)}
                    className="rounded-lg border px-2.5 py-1 text-xs font-medium"
                    style={{
                      background: "var(--bg-surface)",
                      borderColor: "var(--border)",
                      color: "var(--ink-primary)",
                    }}
                  >
                    {showAnswers ? "隐藏答案解析" : "显示答案解析"}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium"
                    style={{
                      background: "var(--bg-surface)",
                      borderColor: "var(--border)",
                      color: "var(--ink-primary)",
                    }}
                  >
                    <Printer size={13} />
                    <span>打印试卷</span>
                  </button>
                </div>
              )}
            </div>

            {activePaper.notice && (
              <div
                className="flex items-start gap-2 rounded-xl border p-3 text-xs"
                style={{
                  background: "var(--warn-soft)",
                  borderColor: "var(--warn)",
                  color: "var(--warn-ink)",
                }}
              >
                <AlertCircle size={15} className="mt-0.5 shrink-0" />
                <span>{activePaper.notice}</span>
              </div>
            )}

            {activePaper.questions.length > 0 && (
              <div className="space-y-3">
                {activePaper.questions.map((q, idx) => (
                  <div
                    key={q.questionId}
                    className="space-y-2 rounded-xl border p-3.5 text-sm"
                    style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 font-semibold" style={{ color: "var(--ink-primary)" }}>
                        <FileText size={13} style={{ color: "var(--brand)" }} />
                        <span>
                          第 {idx + 1} 题 · [{q.subject}] {q.questionType} · {q.difficulty}
                        </span>
                      </div>
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
                      >
                        相似度 {q.matchScore}% · 针对「{q.matchedWeakness}」
                      </span>
                    </div>

                    <div style={{ color: "var(--ink-primary)" }}>
                      <MathMarkdown content={q.stem} />
                    </div>

                    {q.options && q.options.length > 0 && (
                      <div className="grid gap-1 pl-2 text-xs sm:grid-cols-2" style={{ color: "var(--ink-secondary)" }}>
                        {q.options.map((opt, oi) => (
                          <div key={oi}>{opt}</div>
                        ))}
                      </div>
                    )}

                    {showAnswers && (
                      <div
                        className="space-y-1 rounded-lg border p-2.5 text-xs"
                        style={{
                          background: "var(--ok-soft)",
                          borderColor: "var(--ok)",
                          color: "var(--ok-ink)",
                        }}
                      >
                        <div className="font-semibold">参考答案：{q.referenceAnswer}</div>
                        <div>解析：{q.explanation}</div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
