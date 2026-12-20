"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  FileSpreadsheet,
  ImagePlus,
  Loader2,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { buildAiRequestHeaders } from "@/lib/ai-headers";
import { compressImageFile } from "@/lib/image-utils";
import {
  SUBJECTS,
  type AiSettings,
  type EnglishGradeTrack,
  type PaperAnalysisRecord,
  type Subject,
} from "@/types/study";

interface PaperAnalyzerProps {
  settings: AiSettings;
  gradeTrack: EnglishGradeTrack;
  records: PaperAnalysisRecord[];
  onAddRecord: (record: PaperAnalysisRecord) => void;
  onDeleteRecord: (id: string) => void;
  onJumpToProfile: () => void;
  onNotify: (msg: string) => void;
}

export function PaperAnalyzer({
  settings,
  gradeTrack,
  records,
  onAddRecord,
  onDeleteRecord,
  onJumpToProfile,
  onNotify,
}: PaperAnalyzerProps) {
  const [subjectHint, setSubjectHint] = useState<string>("自动识别");
  const [title, setTitle] = useState("");
  const [scoreNote, setScoreNote] = useState("");
  const [studentNote, setStudentNote] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(records[0]?.id || "");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const selectedRecord = records.find((r) => r.id === selectedId) || records[0] || null;

  async function handleFilesChange(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const remain = Math.max(0, 3 - images.length);
    if (remain === 0) {
      onNotify("单次最多上传 3 张作业/试卷照片，已达上限。");
      return;
    }
    const picked = Array.from(fileList).slice(0, remain);
    try {
      const compressed = await Promise.all(
        picked.map((f) => compressImageFile(f, 1500, 0.82))
      );
      setImages((prev) => [...prev, ...compressed.map((c) => c.dataUrl)].slice(0, 3));
    } catch {
      onNotify("图片读取失败，请更换清晰的 JPG/PNG 照片。");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function handleAnalyze() {
    if (images.length === 0 && !studentNote.trim()) {
      onNotify("请先上传已批改的作业/试卷照片，或填写错题题号与失分说明。");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/ai/analyze-paper", {
        method: "POST",
        headers: buildAiRequestHeaders(settings),
        body: JSON.stringify({
          images,
          subjectHint,
          title: title.trim() || undefined,
          scoreNote: scoreNote.trim() || undefined,
          studentNote: studentNote.trim() || undefined,
          gradeTrack,
        }),
      });
      const json = (await res.json()) as { error?: string; record?: PaperAnalysisRecord };
      if (!res.ok || !json.record) {
        throw new Error(json.error || "作业/试卷薄弱点分析失败");
      }
      onAddRecord(json.record);
      setSelectedId(json.record.id);
      setImages([]);
      setTitle("");
      setScoreNote("");
      setStudentNote("");
      onNotify(
        `已完成「${json.record.subject}」薄弱点汇总（提取 ${json.record.weakPoints.length} 个知识点），学情画像已自动更新！`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "作业/试卷分析失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 px-4 pb-16 pt-2">
      <section
        className="rounded-2xl border p-5"
        style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold" style={{ color: "var(--ink-primary)" }}>
              全科作业 / 试卷薄弱点分析
            </h1>
            <p className="mt-1 text-sm" style={{ color: "var(--ink-secondary)" }}>
              上传任意学科（数学、物理、化学、语文等）<strong>已批改带红笔错痕</strong>的作业或试卷照片，AI 宏观归纳丢分知识点并沉淀到你的全科学情画像。
            </p>
          </div>
          <button
            type="button"
            onClick={onJumpToProfile}
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white"
            style={{ background: "var(--brand)" }}
          >
            <span>去学情画像与组卷</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* 左侧上传表单 */}
        <div className="space-y-4 lg:col-span-5">
          <div
            className="space-y-3.5 rounded-2xl border p-4"
            style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
          >
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: "var(--ink-secondary)" }}>
                  学科
                </label>
                <select
                  value={subjectHint}
                  onChange={(e) => setSubjectHint(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-sm outline-none"
                  style={{
                    background: "var(--bg-grouped-field)",
                    borderColor: "var(--border)",
                    color: "var(--ink-primary)",
                  }}
                >
                  <option value="自动识别">自动识别</option>
                  {SUBJECTS.map((s: Subject) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: "var(--ink-secondary)" }}>
                  本次得分（可选）
                </label>
                <input
                  value={scoreNote}
                  onChange={(e) => setScoreNote(e.target.value)}
                  placeholder="如：88/120"
                  className="w-full rounded-xl border px-3 py-2 text-sm outline-none"
                  style={{
                    background: "var(--bg-grouped-field)",
                    borderColor: "var(--border)",
                    color: "var(--ink-primary)",
                  }}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: "var(--ink-secondary)" }}>
                试卷 / 作业名称（可选）
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="如：高一数学月考卷 / 初三物理电学周测"
                className="w-full rounded-xl border px-3 py-2 text-sm outline-none"
                style={{
                  background: "var(--bg-grouped-field)",
                  borderColor: "var(--border)",
                  color: "var(--ink-primary)",
                }}
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium" style={{ color: "var(--ink-secondary)" }}>
                  上传已批改作业/试卷照片（最多 3 张）
                </label>
                <span className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
                  {images.length}/3
                </span>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => void handleFilesChange(e.target.files)}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed py-4 text-xs font-medium transition hover:opacity-90"
                style={{
                  background: "var(--bg-grouped-field)",
                  borderColor: "var(--border-strong)",
                  color: "var(--ink-secondary)",
                }}
              >
                <ImagePlus size={18} />
                <span>点击选择作业/试卷照片（优先拍有红叉/扣分/订正的页面）</span>
              </button>

              {images.length > 0 && (
                <div className="mt-2.5 grid grid-cols-3 gap-2">
                  {images.map((src, idx) => (
                    <div key={idx} className="relative overflow-hidden rounded-xl border" style={{ borderColor: "var(--border)" }}>
                      <img src={src} alt={`试卷第 ${idx + 1} 张`} className="h-24 w-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute right-1 top-1 rounded-full bg-black/70 p-1 text-white"
                        aria-label="移除图片"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: "var(--ink-secondary)" }}>
                错题题号或失分备注（强烈建议填写，画像更准）
              </label>
              <textarea
                rows={3}
                value={studentNote}
                onChange={(e) => setStudentNote(e.target.value)}
                placeholder="例如：选择题第6、8题错了，压轴大题第二问没思路；或者直接粘贴本次错题的知识点记录…"
                className="w-full rounded-xl border p-2.5 text-xs outline-none"
                style={{
                  background: "var(--bg-grouped-field)",
                  borderColor: "var(--border)",
                  color: "var(--ink-primary)",
                }}
              />
            </div>

            <button
              type="button"
              disabled={loading || (images.length === 0 && !studentNote.trim())}
              onClick={() => void handleAnalyze()}
              className="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white transition disabled:opacity-50"
              style={{ background: "var(--brand)" }}
            >
              {loading ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>正在汇总薄弱知识点…</span>
                </>
              ) : (
                <>
                  <Sparkles size={16} />
                  <span>AI 汇总薄弱点并写入画像</span>
                </>
              )}
            </button>
          </div>

          {/* 历史分析记录 */}
          {records.length > 0 && (
            <div
              className="space-y-2 rounded-2xl border p-4"
              style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
            >
              <div className="text-xs font-semibold" style={{ color: "var(--ink-secondary)" }}>
                已分析试卷 / 作业（{records.length} 份）
              </div>
              <div className="max-h-60 space-y-1.5 overflow-y-auto">
                {records.map((rec) => {
                  const active = selectedRecord?.id === rec.id;
                  return (
                    <div
                      key={rec.id}
                      className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                      style={{
                        background: active ? "var(--brand-soft)" : "var(--bg-grouped-field)",
                        borderColor: active ? "var(--brand-border)" : "var(--border)",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(rec.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate font-medium" style={{ color: "var(--ink-primary)" }}>
                          [{rec.subject}] {rec.title}
                        </div>
                        <div className="mt-0.5 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                          {rec.createdAt.slice(0, 10)} · {rec.weakPoints.length} 个薄弱点
                          {rec.scoreNote ? ` · ${rec.scoreNote}` : ""}
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label="删除记录"
                        onClick={() => onDeleteRecord(rec.id)}
                        className="p-1 opacity-70 hover:opacity-100"
                        style={{ color: "var(--ink-muted)" }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* 右侧分析报告 */}
        <div className="lg:col-span-7">
          {!selectedRecord ? (
            <div
              className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border p-8 text-center"
              style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
            >
              <FileSpreadsheet size={36} style={{ color: "var(--brand)" }} />
              <h3 className="mt-3 text-base font-semibold" style={{ color: "var(--ink-primary)" }}>
                上传一份作业或试卷开始诊断
              </h3>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
                把每次测验和作业的失分规律集中沉淀下来，AI 会自动跨试卷统计高频薄弱点，再从题库里精准挑出相似题组卷。
              </p>
            </div>
          ) : (
            <div
              className="space-y-4 rounded-2xl border p-5"
              style={{ background: "var(--bg-surface)", borderColor: "var(--border)" }}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span
                    className="rounded-md px-2 py-0.5 text-xs font-semibold"
                    style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
                  >
                    {selectedRecord.subject}
                  </span>
                  <h2 className="mt-1.5 text-lg font-bold" style={{ color: "var(--ink-primary)" }}>
                    {selectedRecord.title}
                  </h2>
                </div>
                {selectedRecord.scoreNote && (
                  <div
                    className="rounded-xl px-3 py-1.5 text-sm font-bold"
                    style={{ background: "var(--bg-surface-elevated)", color: "var(--brand)" }}
                  >
                    得分：{selectedRecord.scoreNote}
                  </div>
                )}
              </div>

              {(!selectedRecord.hasCorrectionMarks || selectedRecord.warningNote) && (
                <div
                  className="flex items-start gap-2 rounded-xl border p-3 text-xs"
                  style={{
                    background: "var(--warn-soft)",
                    borderColor: "var(--warn)",
                    color: "var(--warn-ink)",
                  }}
                >
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                  <span>
                    {selectedRecord.warningNote ||
                      "未识别到明显红笔批改痕迹，建议补充错题题号备注后重新分析。"}
                  </span>
                </div>
              )}

              <div
                className="rounded-xl p-3.5 text-sm leading-relaxed"
                style={{ background: "var(--bg-grouped-field)", color: "var(--ink-primary)" }}
              >
                {selectedRecord.summary}
              </div>

              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold" style={{ color: "var(--ink-primary)" }}>
                  定位到的薄弱知识点（{selectedRecord.weakPoints.length} 项）
                </h3>
                {selectedRecord.weakPoints.map((wp, idx) => {
                  const sevStyle =
                    wp.severity === "high"
                      ? { bg: "var(--danger-soft)", color: "var(--danger-ink)", label: "高优先" }
                      : wp.severity === "medium"
                        ? { bg: "var(--warn-soft)", color: "var(--warn-ink)", label: "中优先" }
                        : { bg: "var(--bg-subtle)", color: "var(--ink-secondary)", label: "关注项" };
                  return (
                    <div
                      key={idx}
                      className="space-y-1.5 rounded-xl border p-3.5 text-xs"
                      style={{
                        background: "var(--bg-grouped-field)",
                        borderColor: "var(--border)",
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold" style={{ color: "var(--ink-primary)" }}>
                          {wp.topic}
                          {wp.questionNumbers ? `（${wp.questionNumbers}）` : ""}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className="rounded-md px-2 py-0.5 text-[11px] font-medium"
                            style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
                          >
                            {wp.errorType}
                          </span>
                          <span
                            className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                            style={{ background: sevStyle.bg, color: sevStyle.color }}
                          >
                            {sevStyle.label}
                          </span>
                        </div>
                      </div>
                      <div style={{ color: "var(--ink-secondary)" }}>依据：{wp.evidence}</div>
                      <div style={{ color: "var(--ok-ink)" }}>提分动作：{wp.suggestion}</div>
                    </div>
                  );
                })}
              </div>

              {selectedRecord.nextActions.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-xs font-semibold" style={{ color: "var(--ink-secondary)" }}>
                    下一步复盘建议
                  </div>
                  <ul className="list-disc space-y-1 pl-4 text-xs" style={{ color: "var(--ink-primary)" }}>
                    {selectedRecord.nextActions.map((act, idx) => (
                      <li key={idx}>{act}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
