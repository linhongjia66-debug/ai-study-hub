"use client";

import { useEffect, useState } from "react";
import {
  Database,
  Download,
  Loader2,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import {
  DIFFICULTIES,
  ENGLISH_GRADE_TRACK_LABEL,
  ERROR_TYPES,
  SUBJECTS,
  type Difficulty,
  type EnglishGradeTrack,
  type ErrorType,
  type QuestionBankItem,
  type Subject,
} from "@/types/study";

interface QuestionBankManagerProps {
  onNotify: (msg: string) => void;
}

const SAMPLE_JSON_TEMPLATE = {
  items: [
    {
      subject: "英语",
      gradeTrack: "high_school",
      topic: "定语从句 · 介词+关系代词",
      tags: ["语法填空", "定语从句", "高考3500词"],
      errorTypes: ["语法/固定搭配失误"],
      difficulty: "同类变式",
      questionType: "语法填空",
      stem: "The lab _____ the experiment was carried out last month has now been upgraded.",
      referenceAnswer: "where / in which",
      explanation: "从句主谓完整，先行词 lab 在从句中作地点状语，故用关系副词 where 或 in which。",
      source: "自定义讲义示例（请替换为你的真实题库）",
    },
  ],
};

export function QuestionBankManager({ onNotify }: QuestionBankManagerProps) {
  const [items, setItems] = useState<QuestionBankItem[]>([]);
  const [total, setTotal] = useState(0);
  const [subjectCounts, setSubjectCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  // 过滤态
  const [filterSubject, setFilterSubject] = useState<string>("全科");
  const [filterTrack, setFilterTrack] = useState<string>("all");
  const [keyword, setKeyword] = useState("");

  // 导入/录题态
  const [submitting, setSubmitting] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [subject, setSubject] = useState<Subject>("英语");
  const [gradeTrack, setGradeTrack] = useState<EnglishGradeTrack | "all">("high_school");
  const [topic, setTopic] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [errorType, setErrorType] = useState<ErrorType>("语法/固定搭配失误");
  const [difficulty, setDifficulty] = useState<Difficulty>("同类变式");
  const [questionType, setQuestionType] = useState("综合题");
  const [stem, setStem] = useState("");
  const [referenceAnswer, setReferenceAnswer] = useState("");
  const [explanation, setExplanation] = useState("");
  const [source, setSource] = useState("");

  async function fetchBank() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filterSubject !== "全科") qs.set("subject", filterSubject);
      if (filterTrack !== "all") qs.set("gradeTrack", filterTrack);
      if (keyword.trim()) qs.set("keyword", keyword.trim());
      const res = await fetch(`/api/question-bank?${qs.toString()}`);
      const json = (await res.json()) as {
        items?: QuestionBankItem[];
        total?: number;
        subjectCounts?: Record<string, number>;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "加载题库失败");
      setItems(json.items || []);
      setTotal(json.total || 0);
      setSubjectCounts(json.subjectCounts || {});
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "加载题库失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchBank();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterSubject, filterTrack]);

  function handleDownloadTemplate() {
    const blob = new Blob([JSON.stringify(SAMPLE_JSON_TEMPLATE, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "question-bank-template.json";
    a.click();
    URL.revokeObjectURL(url);
    onNotify("已下载标准题库 JSON 模板，按此格式整理后即可一键批量导入。");
  }

  async function handleJsonFileImport(file: File | null) {
    if (!file) return;
    setSubmitting(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { items?: unknown[] } | unknown[];
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
          ? parsed.items
          : [];
      if (list.length === 0) {
        throw new Error("JSON 文件中未找到有效的题目数组（需为数组或包含 items 字段）。");
      }
      const res = await fetch("/api/question-bank", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: list }),
      });
      const json = (await res.json()) as { addedCount?: number; error?: string };
      if (!res.ok) throw new Error(json.error || "批量导入失败");
      onNotify(`成功导入 ${json.addedCount || 0} 道题目到标准题库！`);
      await fetchBank();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "JSON 批量导入失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddSingle(e: React.FormEvent) {
    e.preventDefault();
    if (!topic.trim() || !stem.trim() || !referenceAnswer.trim()) {
      onNotify("请填写知识点、题干和参考答案。");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/question-bank", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: [
            {
              subject,
              gradeTrack,
              topic: topic.trim(),
              tags: tagsRaw
                .split(/[,，、\s]+/)
                .map((s) => s.trim())
                .filter(Boolean),
              errorTypes: [errorType],
              difficulty,
              questionType: questionType.trim() || "综合题",
              stem: stem.trim(),
              referenceAnswer: referenceAnswer.trim(),
              explanation: explanation.trim() || "参考标准解析。",
              source: source.trim() || undefined,
            },
          ],
        }),
      });
      const json = (await res.json()) as { addedCount?: number; error?: string };
      if (!res.ok) throw new Error(json.error || "录入题目失败");
      setTopic("");
      setTagsRaw("");
      setStem("");
      setReferenceAnswer("");
      setExplanation("");
      setSource("");
      setShowAddForm(false);
      onNotify("已成功录入 1 道标准题目到题库！");
      await fetchBank();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "录入题目失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      const res = await fetch(`/api/question-bank?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || "删除失败");
      setItems((prev) => prev.filter((q) => q.id !== id));
      setTotal((t) => Math.max(0, t - 1));
      onNotify("已从题库删除该题。");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "删除失败");
    }
  }

  return (
    <div className="space-y-4">
      {/* 顶栏说明与导入操作 */}
      <section className="panel space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Database size={18} style={{ color: "var(--brand)" }} />
              <h2 className="text-base font-bold" style={{ color: "var(--ink-primary)" }}>
                标准题库管理（当前共 {total} 题）
              </h2>
            </div>
            <p className="mt-1 text-xs" style={{ color: "var(--ink-secondary)" }}>
              题库初始为空。老师可随时按标准 JSON 模板批量导入自有讲义/真题，学生端与教师端即可基于学情画像自动匹配相似题组卷。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary sm" onClick={handleDownloadTemplate}>
              <Download size={14} />
              下载 JSON 模板
            </button>
            <label className="btn-secondary sm" style={{ cursor: "pointer" }}>
              <Upload size={14} />
              <span>{submitting ? "导入中…" : "批量导入 JSON"}</span>
              <input
                type="file"
                accept="application/json"
                hidden
                disabled={submitting}
                onChange={(e) => {
                  void handleJsonFileImport(e.target.files?.[0] || null);
                  e.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              className="btn-primary sm"
              onClick={() => setShowAddForm((v) => !v)}
            >
              <Plus size={14} />
              {showAddForm ? "收起单题录入" : "单题录入"}
            </button>
          </div>
        </div>

        {Object.keys(subjectCounts).length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1 text-xs">
            {Object.entries(subjectCounts).map(([subj, cnt]) => (
              <span
                key={subj}
                className="rounded-full px-2.5 py-0.5 font-medium"
                style={{ background: "var(--bg-grouped-field)", color: "var(--ink-secondary)" }}
              >
                {subj}：{cnt} 题
              </span>
            ))}
          </div>
        )}
      </section>

      {/* 单题录入表单 */}
      {showAddForm && (
        <form onSubmit={(e) => void handleAddSingle(e)} className="panel space-y-3">
          <h3 className="text-sm font-semibold" style={{ color: "var(--ink-primary)" }}>
            录入一道标准题库题目
          </h3>
          <div className="grid gap-3 md:grid-cols-4">
            <select
              value={subject}
              onChange={(e) => setSubject(e.target.value as Subject)}
              className="rounded-xl border px-3 py-2 text-xs"
              style={{
                background: "var(--bg-grouped-field)",
                borderColor: "var(--border)",
                color: "var(--ink-primary)",
              }}
            >
              {SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={gradeTrack}
              onChange={(e) => setGradeTrack(e.target.value as EnglishGradeTrack | "all")}
              className="rounded-xl border px-3 py-2 text-xs"
              style={{
                background: "var(--bg-grouped-field)",
                borderColor: "var(--border)",
                color: "var(--ink-primary)",
              }}
            >
              <option value="all">初高中通用</option>
              <option value="middle_school">{ENGLISH_GRADE_TRACK_LABEL.middle_school}</option>
              <option value="high_school">{ENGLISH_GRADE_TRACK_LABEL.high_school}</option>
            </select>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as Difficulty)}
              className="rounded-xl border px-3 py-2 text-xs"
              style={{
                background: "var(--bg-grouped-field)",
                borderColor: "var(--border)",
                color: "var(--ink-primary)",
              }}
            >
              {DIFFICULTIES.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              value={errorType}
              onChange={(e) => setErrorType(e.target.value as ErrorType)}
              className="rounded-xl border px-3 py-2 text-xs"
              style={{
                background: "var(--bg-grouped-field)",
                borderColor: "var(--border)",
                color: "var(--ink-primary)",
              }}
            >
              {ERROR_TYPES.map((et) => (
                <option key={et} value={et}>
                  针对错因：{et}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <input
              required
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="核心知识点（必填，如：定语从句关系副词）"
              className="rounded-xl border px-3 py-2 text-xs"
              style={{
                background: "var(--bg-grouped-field)",
                borderColor: "var(--border)",
                color: "var(--ink-primary)",
              }}
            />
            <input
              value={questionType}
              onChange={(e) => setQuestionType(e.target.value)}
              placeholder="题型（如：语法填空 / 选择题 / 解答题）"
              className="rounded-xl border px-3 py-2 text-xs"
              style={{
                background: "var(--bg-grouped-field)",
                borderColor: "var(--border)",
                color: "var(--ink-primary)",
              }}
            />
            <input
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              placeholder="检索标签（逗号分隔，如：从句, 真题）"
              className="rounded-xl border px-3 py-2 text-xs"
              style={{
                background: "var(--bg-grouped-field)",
                borderColor: "var(--border)",
                color: "var(--ink-primary)",
              }}
            />
          </div>

          <textarea
            required
            rows={3}
            value={stem}
            onChange={(e) => setStem(e.target.value)}
            placeholder="完整题干（支持 Markdown 与 LaTeX 公式）"
            className="w-full rounded-xl border p-3 text-xs"
            style={{
              background: "var(--bg-grouped-field)",
              borderColor: "var(--border)",
              color: "var(--ink-primary)",
            }}
          />

          <div className="grid gap-3 md:grid-cols-2">
            <input
              required
              value={referenceAnswer}
              onChange={(e) => setReferenceAnswer(e.target.value)}
              placeholder="标准参考答案（必填）"
              className="rounded-xl border px-3 py-2 text-xs"
              style={{
                background: "var(--bg-grouped-field)",
                borderColor: "var(--border)",
                color: "var(--ink-primary)",
              }}
            />
            <input
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="题目来源（可选，如：2025 全国新课标 I 卷）"
              className="rounded-xl border px-3 py-2 text-xs"
              style={{
                background: "var(--bg-grouped-field)",
                borderColor: "var(--border)",
                color: "var(--ink-primary)",
              }}
            />
          </div>

          <textarea
            rows={2}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="标准解析（可选）"
            className="w-full rounded-xl border p-3 text-xs"
            style={{
              background: "var(--bg-grouped-field)",
              borderColor: "var(--border)",
              color: "var(--ink-primary)",
            }}
          />

          <div className="flex justify-end">
            <button type="submit" disabled={submitting} className="btn-primary sm">
              {submitting ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              保存到题库
            </button>
          </div>
        </form>
      )}

      {/* 检索与题库列表 */}
      <section className="panel space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterSubject}
            onChange={(e) => setFilterSubject(e.target.value)}
            className="rounded-xl border px-3 py-1.5 text-xs"
            style={{
              background: "var(--bg-grouped-field)",
              borderColor: "var(--border)",
              color: "var(--ink-primary)",
            }}
          >
            <option value="全科">全部学科</option>
            {SUBJECTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={filterTrack}
            onChange={(e) => setFilterTrack(e.target.value)}
            className="rounded-xl border px-3 py-1.5 text-xs"
            style={{
              background: "var(--bg-grouped-field)",
              borderColor: "var(--border)",
              color: "var(--ink-primary)",
            }}
          >
            <option value="all">全部学段</option>
            <option value="middle_school">初中</option>
            <option value="high_school">高中</option>
          </select>
          <div className="flex flex-1 items-center gap-1.5 rounded-xl border px-3 py-1.5" style={{ background: "var(--bg-grouped-field)", borderColor: "var(--border)" }}>
            <Search size={14} style={{ color: "var(--ink-muted)" }} />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void fetchBank();
              }}
              placeholder="按知识点、标签或题干关键词搜索…"
              className="w-full bg-transparent text-xs outline-none"
              style={{ color: "var(--ink-primary)" }}
            />
          </div>
          <button type="button" className="btn-secondary sm" onClick={() => void fetchBank()}>
            搜索
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-10 text-xs" style={{ color: "var(--ink-muted)" }}>
            <Loader2 size={16} className="mr-2 animate-spin" />
            加载题库中…
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed p-10 text-center" style={{ borderColor: "var(--border-strong)" }}>
            <Database size={30} className="mx-auto" style={{ color: "var(--ink-muted)" }} />
            <h3 className="mt-2.5 text-sm font-semibold" style={{ color: "var(--ink-primary)" }}>
              {total === 0 ? "题库当前为空（0 题）" : "当前筛选条件下暂无题目"}
            </h3>
            <p className="mt-1 text-xs" style={{ color: "var(--ink-secondary)" }}>
              {total === 0
                ? "已按要求保持题库初始为空。你可以随时点击上方「下载 JSON 模板」或「单题录入」开始积累专属题库。"
                : "请尝试清空关键词或切换学科筛选。"}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {items.map((q) => (
              <div
                key={q.id}
                className="space-y-1.5 rounded-xl border p-3.5 text-xs"
                style={{ background: "var(--bg-grouped-field)", borderColor: "var(--border)" }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="rounded-md px-2 py-0.5 font-semibold"
                      style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
                    >
                      {q.subject}
                    </span>
                    <span className="font-semibold" style={{ color: "var(--ink-primary)" }}>
                      {q.topic}
                    </span>
                    <span style={{ color: "var(--ink-muted)" }}>
                      · {q.questionType} · {q.difficulty}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(q.id)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] hover:opacity-80"
                    style={{ color: "var(--danger-ink)" }}
                  >
                    <Trash2 size={12} />
                    删除
                  </button>
                </div>
                <div className="whitespace-pre-wrap leading-relaxed" style={{ color: "var(--ink-primary)" }}>
                  {q.stem}
                </div>
                <div style={{ color: "var(--ok-ink)" }}>参考答案：{q.referenceAnswer}</div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
