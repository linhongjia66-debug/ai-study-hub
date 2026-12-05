"use client";

import { useMemo, useState } from "react";
import {
  BookMarked,
  CheckCircle2,
  Clock,
  Compass,
  Image as ImageIcon,
  Layers,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { MathMarkdown } from "./MathMarkdown";
import {
  getOrderedErrorTypes,
  STATUS_LABEL,
  SUBJECTS,
  type ErrorType,
  type MistakeItem,
  type MistakeStatus,
  type Subject,
  type TutorMode,
} from "@/types/study";

export function MistakeBook({
  mistakes,
  onAddManual,
  onUpdateStatus,
  onDelete,
  onAskMistake,
  onGenerateFromMistake,
}: {
  mistakes: MistakeItem[];
  onAddManual: (item: MistakeItem) => void;
  onUpdateStatus: (id: string, status: MistakeStatus) => void;
  onDelete: (id: string) => void;
  onAskMistake: (mistake: MistakeItem, mode: TutorMode) => void;
  onGenerateFromMistake: (mistake: MistakeItem) => void;
}) {
  const [subjectFilter, setSubjectFilter] = useState<string>("全部");
  const [statusFilter, setStatusFilter] = useState<string>("全部");
  const [query, setQuery] = useState("");
  const [showAdd, setShowAdd] = useState(false);

  // 手动补录表单状态
  const [mSubject, setMSubject] = useState<Subject>("物理");
  const [mTopic, setMTopic] = useState("");
  const [mStem, setMStem] = useState("");
  const [mStudentAns, setMStudentAns] = useState("");
  const [mErrorType, setMErrorType] = useState<ErrorType>("概念原理误解");
  const [mReason, setMReason] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mistakes.filter((m) => {
      if (subjectFilter !== "全部" && m.subject !== subjectFilter) return false;
      if (statusFilter !== "全部" && m.status !== statusFilter) return false;
      if (!q) return true;
      return (
        m.topic.toLowerCase().includes(q) ||
        m.stem.toLowerCase().includes(q) ||
        m.errorReason.toLowerCase().includes(q) ||
        m.sourceLabel.toLowerCase().includes(q)
      );
    });
  }, [mistakes, subjectFilter, statusFilter, query]);

  const counts = useMemo(
    () => ({
      total: mistakes.length,
      unreviewed: mistakes.filter((m) => m.status === "unreviewed").length,
      practicing: mistakes.filter((m) => m.status === "practicing").length,
      mastered: mistakes.filter((m) => m.status === "mastered").length,
    }),
    [mistakes]
  );

  function submitManual(e: React.FormEvent) {
    e.preventDefault();
    if (!mStem.trim() || !mTopic.trim()) return;
    onAddManual({
      id: `m-manual-${Date.now()}`,
      subject: mSubject,
      topic: mTopic.trim(),
      stem: mStem.trim(),
      studentAnswer: mStudentAns.trim() || "未填写原答",
      correctAnswer: "可在问答中由 DeepSeek 生成规范解答",
      analysis: "点击下方「一步一步教」或「一键解答」即可获取完整解析。",
      errorType: mErrorType,
      errorReason: mReason.trim() || "待复盘",
      sourceLabel: "手动录入",
      status: "unreviewed",
      practiceCount: 0,
      correctCount: 0,
      createdAt: new Date().toISOString(),
    });
    setMTopic("");
    setMStem("");
    setMStudentAns("");
    setMReason("");
    setShowAdd(false);
  }

  return (
    <div className="stack-lg">
      <div className="ios-large-title-bar">
        <div>
          <h1 className="ios-large-title">错题本</h1>
        </div>
        <button type="button" className="btn-ghost sm" onClick={() => setShowAdd(true)}>
          <Plus size={16} />
          补录错题
        </button>
      </div>

      <div className="ios-reminders-grid">
        <div className="ios-reminder-tile">
          <div className="ios-reminder-top">
            <span className="ios-reminder-icon blue">
              <Layers size={16} />
            </span>
            <strong className="ios-reminder-num">{counts.total}</strong>
          </div>
          <span className="ios-reminder-label">错题总数</span>
        </div>
        <div className="ios-reminder-tile">
          <div className="ios-reminder-top">
            <span className="ios-reminder-icon orange">
              <Clock size={16} />
            </span>
            <strong className="ios-reminder-num">{counts.unreviewed}</strong>
          </div>
          <span className="ios-reminder-label">待复习</span>
        </div>
        <div className="ios-reminder-tile">
          <div className="ios-reminder-top">
            <span className="ios-reminder-icon indigo">
              <Sparkles size={16} />
            </span>
            <strong className="ios-reminder-num">{counts.practicing}</strong>
          </div>
          <span className="ios-reminder-label">巩固中</span>
        </div>
        <div className="ios-reminder-tile">
          <div className="ios-reminder-top">
            <span className="ios-reminder-icon green">
              <CheckCircle2 size={16} />
            </span>
            <strong className="ios-reminder-num">{counts.mastered}</strong>
          </div>
          <span className="ios-reminder-label">已攻克</span>
        </div>
      </div>

      <section className="panel stack-sm">
        <label className="ios-search-field">
          <Search size={16} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索知识点、题干或错因…"
          />
        </label>

        <div className="ios-segmented">
          {(
            [
              { id: "全部", label: "全部" },
              { id: "unreviewed", label: "待复习" },
              { id: "practicing", label: "巩固中" },
              { id: "mastered", label: "已攻克" },
            ] as const
          ).map((st) => (
            <button
              key={st.id}
              type="button"
              className={statusFilter === st.id ? "active" : ""}
              onClick={() => setStatusFilter(st.id)}
            >
              {st.label}
            </button>
          ))}
        </div>

        <div className="ios-hscroll-chips">
          {["全部", ...SUBJECTS].map((s) => (
            <button
              key={s}
              type="button"
              className={`chip soft ${subjectFilter === s ? "active" : ""}`}
              onClick={() => setSubjectFilter(s)}
            >
              {s}
            </button>
          ))}
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="panel empty-box">
          <BookMarked size={28} />
          <h3>没有符合条件的错题</h3>
          <p>去「拍题搜题」收录真正不会的题目，或切换筛选条件查看。</p>
        </div>
      ) : (
        <div className="stack-md">
          {filtered.map((m) => (
            <article key={m.id} className="panel mistake-card">
              <div className="mistake-head">
                <div className="mistake-topic-line">
                  <span className={`mistake-status-dot ${m.status}`} aria-hidden="true" />
                  <span>
                    {m.subject} · {m.topic}
                  </span>
                  <span className="badge warn">{m.errorType}</span>
                  {m.teacherReviewed && <span className="badge ok">已复核</span>}
                </div>
                <span className="meta-muted">
                  {STATUS_LABEL[m.status]} · 对 {m.correctCount}/{m.practiceCount} 次
                </span>
              </div>

              <div className="rendered-stem">
                <MathMarkdown content={m.stem} />
              </div>

              <div className="mistake-reason-strip">
                <strong>错因卡点：</strong>
                <MathMarkdown content={m.errorReason} className="inline-md" />
              </div>

              {m.correctionNote && (
                <div className="correction-note-strip">
                  <strong>红/蓝笔订正痕迹：</strong>
                  <MathMarkdown content={m.correctionNote} className="inline-md" />
                </div>
              )}

              {m.teacherNote && (
                <div className="teacher-note-strip">
                  <strong>老师批注：</strong>
                  <MathMarkdown content={m.teacherNote} className="inline-md" />
                </div>
              )}

              <details className="mistake-details">
                <summary>查看黑笔原答、参考解析{m.sourceImageDataUrl ? "与原图留痕" : ""}</summary>
                <div className="details-body">
                  <div>
                    <span className="detail-label">学生黑笔原答</span>
                    <MathMarkdown content={m.studentAnswer} />
                  </div>
                  <div>
                    <span className="detail-label">参考答案</span>
                    <MathMarkdown content={m.correctAnswer} />
                  </div>
                  <div>
                    <span className="detail-label">规范解析</span>
                    <MathMarkdown content={m.analysis} />
                  </div>
                  {m.sourceImageDataUrl && (
                    <div>
                      <span className="detail-label">
                        <ImageIcon size={14} /> 题目原图留痕
                      </span>
                      <img src={m.sourceImageDataUrl} alt="错题原图" className="mistake-thumb" />
                    </div>
                  )}
                </div>
              </details>

              <div className="mistake-actions">
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn-primary sm"
                    onClick={() => onAskMistake(m, "step_by_step")}
                  >
                    <Compass size={15} />
                    一步一步教
                  </button>
                  <button
                    type="button"
                    className="btn-secondary sm"
                    onClick={() => onAskMistake(m, "direct_answer")}
                  >
                    <Zap size={15} />
                    一键解答
                  </button>
                  <button
                    type="button"
                    className="btn-secondary sm"
                    onClick={() => onGenerateFromMistake(m)}
                  >
                    <Sparkles size={15} />
                    AI 出变式题
                  </button>
                </div>

                <div className="row-actions">
                  <button
                    type="button"
                    className="btn-ghost sm"
                    onClick={() =>
                      onUpdateStatus(m.id, m.status === "mastered" ? "practicing" : "mastered")
                    }
                  >
                    <CheckCircle2 size={15} />
                    {m.status === "mastered" ? "标回巩固中" : "标为已攻克"}
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    title="删除错题"
                    aria-label="删除错题"
                    onClick={() => onDelete(m.id)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {showAdd && (
        <div
          className="modal-mask"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAdd(false);
          }}
        >
          <form className="modal-card" onSubmit={submitManual}>
            <div className="ios-sheet-handle" aria-hidden="true" />
            <div className="modal-head">
              <h2>手动补录错题</h2>
              <button
                type="button"
                className="icon-btn"
                aria-label="关闭"
                onClick={() => setShowAdd(false)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="grid-2">
              <label className="field">
                <span>学科</span>
                <select
                  value={mSubject}
                  onChange={(e) => {
                    const nextSubj = e.target.value as Subject;
                    setMSubject(nextSubj);
                    setMErrorType(getOrderedErrorTypes(nextSubj)[0]);
                  }}
                >
                  {SUBJECTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>错因分类</span>
                <select
                  value={mErrorType}
                  onChange={(e) => setMErrorType(e.target.value as ErrorType)}
                >
                  {getOrderedErrorTypes(mSubject).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field">
              <span>知识点</span>
              <input
                required
                value={mTopic}
                onChange={(e) => setMTopic(e.target.value)}
                placeholder="例如：匀变速直线运动换向"
              />
            </label>
            <label className="field">
              <span>题干（支持 $LaTeX$ 公式）</span>
              <textarea
                required
                rows={4}
                value={mStem}
                onChange={(e) => setMStem(e.target.value)}
                placeholder="输入完整题目内容"
              />
            </label>
            <label className="field">
              <span>当时写的错误答案（选填）</span>
              <input
                value={mStudentAns}
                onChange={(e) => setMStudentAns(e.target.value)}
                placeholder="记录当时怎么算错的"
              />
            </label>
            <label className="field">
              <span>卡点 / 错因说明（选填）</span>
              <input
                value={mReason}
                onChange={(e) => setMReason(e.target.value)}
                placeholder="例如：没分段，直接用位移当路程"
              />
            </label>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setShowAdd(false)}>
                取消
              </button>
              <button type="submit" className="btn-primary">
                存入错题本
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
