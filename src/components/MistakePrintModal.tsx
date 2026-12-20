"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, Printer, X } from "lucide-react";
import { MathMarkdown } from "./MathMarkdown";
import type { MistakeItem } from "@/types/study";

type AnswerSpaceSize = "compact" | "standard" | "large";

const SPACE_HEIGHT_PX: Record<AnswerSpaceSize, number> = {
  compact: 56,
  standard: 112,
  large: 184,
};

export function MistakePrintModal({
  mistakes,
  studentName,
  defaultTitle,
  onClose,
}: {
  mistakes: MistakeItem[];
  studentName?: string;
  defaultTitle?: string;
  onClose: () => void;
}) {
  const todayStr = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
  }, []);

  const [title, setTitle] = useState(defaultTitle || `错题重做专项卷 · ${todayStr}`);
  const [includeAnswers, setIncludeAnswers] = useState(true);
  const [includeImages, setIncludeImages] = useState(true);
  const [includeErrorNotes, setIncludeErrorNotes] = useState(true);
  const [spaceSize, setSpaceSize] = useState<AnswerSpaceSize>("standard");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    document.body.classList.add("is-printing-mistakes");
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.classList.remove("is-printing-mistakes");
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const subjectSummary = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of mistakes) {
      counts.set(m.subject, (counts.get(m.subject) || 0) + 1);
    }
    return [...counts.entries()].map(([s, n]) => `${s} ${n} 题`).join(" / ");
  }, [mistakes]);

  if (!mounted) return null;

  const content = (
    <div
      className="print-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="print-modal-shell" role="dialog" aria-modal="true" aria-label="错题重做卷打印预览">
        {/* 顶部工具栏（打印时隐藏） */}
        <div className="print-toolbar no-print">
          <div className="print-toolbar-top">
            <div className="print-toolbar-title">
              <FileText size={18} />
              <div>
                <strong>A4 错题重做卷预览（共 {mistakes.length} 题）</strong>
                <span>打印时可直连打印机，或在目标打印机中选择「另存为 PDF」</span>
              </div>
            </div>
            <div className="row-actions">
              <button
                type="button"
                className="btn-primary sm"
                disabled={mistakes.length === 0}
                onClick={() => window.print()}
              >
                <Printer size={16} />
                打印 / 另存 PDF
              </button>
              <button type="button" className="icon-btn" aria-label="关闭预览" onClick={onClose}>
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="print-options-grid">
            <label className="field print-title-input">
              <span>卷头标题</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="输入错题卷标题…"
              />
            </label>

            <div className="print-toggles">
              <label className="print-check-chip">
                <input
                  type="checkbox"
                  checked={includeAnswers}
                  onChange={(e) => setIncludeAnswers(e.target.checked)}
                />
                <span>末页附答案解析（自动换页）</span>
              </label>

              <label className="print-check-chip">
                <input
                  type="checkbox"
                  checked={includeImages}
                  onChange={(e) => setIncludeImages(e.target.checked)}
                />
                <span>保留题目原图</span>
              </label>

              {includeAnswers && (
                <label className="print-check-chip">
                  <input
                    type="checkbox"
                    checked={includeErrorNotes}
                    onChange={(e) => setIncludeErrorNotes(e.target.checked)}
                  />
                  <span>答案页附上次错因与老师批注</span>
                </label>
              )}
            </div>

            <div className="print-space-picker">
              <span className="meta-muted">答题留白：</span>
              <div className="ios-segmented auto">
                {(
                  [
                    { id: "compact", label: "紧凑" },
                    { id: "standard", label: "标准" },
                    { id: "large", label: "宽松" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={spaceSize === opt.id ? "active" : ""}
                    onClick={() => setSpaceSize(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* A4 纸面内容区域（打印时仅保留此区域，强制白底黑字） */}
        <div className="print-preview-scroll">
          <div className="print-paper-sheet">
            <header className="print-paper-header">
              <h1>{title.trim() || "错题重做专项卷"}</h1>
              <div className="print-paper-meta">
                <span>姓名：{studentName || "________________"}</span>
                <span>日期：{todayStr}</span>
                <span>题量：{mistakes.length} 题（{subjectSummary || "综合"}）</span>
                <span>用时：______ 分钟</span>
              </div>
              <p className="print-paper-tip">
                重做建议：遮盖原答案独立完成，完成后在每题右侧勾选自评结果，再翻至末页对照解析复盘。
              </p>
            </header>

            <section className="print-questions-section">
              {mistakes.map((m, idx) => (
                <article key={m.id} className="print-question-item">
                  <div className="print-question-head">
                    <div className="print-question-title">
                      <span className="print-q-num">{idx + 1}.</span>
                      <span className="print-q-tag">
                        {m.subject} · {m.topic}
                      </span>
                    </div>
                    <div className="print-q-checkboxes" aria-label="自评勾选栏">
                      <span>□ 独立做对</span>
                      <span>□ 仍有卡点</span>
                    </div>
                  </div>

                  <div className="print-q-stem">
                    <MathMarkdown content={m.stem} />
                  </div>

                  {includeImages && m.sourceImageDataUrl && (
                    <div className="print-q-img-wrap">
                      <img src={m.sourceImageDataUrl} alt={`第 ${idx + 1} 题原图`} />
                    </div>
                  )}

                  <div
                    className="print-answer-space"
                    style={{ minHeight: SPACE_HEIGHT_PX[spaceSize] }}
                  >
                    <span className="print-answer-watermark">作答区</span>
                  </div>
                </article>
              ))}
            </section>

            {includeAnswers && mistakes.length > 0 && (
              <section className="print-answers-section">
                <header className="print-answers-header">
                  <h2>参考答案与复盘解析（{title.trim() || "错题重做专项卷"}）</h2>
                  <p>本页已自动分页，打印后可单独撕下保管，待孩子独立重做完成后再逐题核对。</p>
                </header>

                <div className="print-answers-list">
                  {mistakes.map((m, idx) => (
                    <article key={`ans-${m.id}`} className="print-answer-item">
                      <div className="print-answer-item-head">
                        <strong>
                          第 {idx + 1} 题 · [{m.subject}] {m.topic}
                        </strong>
                        <span>原错因分类：{m.errorType}</span>
                      </div>

                      <div className="print-answer-block">
                        <strong>参考答案：</strong>
                        <MathMarkdown content={m.correctAnswer} />
                      </div>

                      <div className="print-answer-block">
                        <strong>规范解析：</strong>
                        <MathMarkdown content={m.analysis} />
                      </div>

                      {includeErrorNotes && (
                        <div className="print-answer-notes">
                          <div>
                            <strong>上次错因卡点：</strong>
                            <MathMarkdown content={m.errorReason} className="inline-md" />
                          </div>
                          {m.teacherNote && (
                            <div>
                              <strong>老师批注提醒：</strong>
                              <MathMarkdown content={m.teacherNote} className="inline-md" />
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}
