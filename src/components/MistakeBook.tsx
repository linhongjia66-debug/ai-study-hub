"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUp,
  BookMarked,
  Camera,
  Check,
  CheckCircle2,
  CheckSquare,
  Compass,
  Image as ImageIcon,
  Pencil,
  Play,
  Plus,
  Printer,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  formatReviewScheduleLabel,
  hasUnreadTeacherNote,
  isMistakeDueForReview,
  REVIEW_INTERVAL_DAYS,
  withInitialReviewSchedule,
} from "@/lib/review-scheduler";
import { MathMarkdown } from "./MathMarkdown";
import { MistakePrintModal } from "./MistakePrintModal";
import {
  getOrderedErrorTypes,
  STATUS_LABEL,
  SUBJECTS,
  type ErrorType,
  type MistakeItem,
  type MistakeStatus,
  type ReviewSelfRating,
  type Subject,
  type TutorMode,
} from "@/types/study";

export function MistakeBook({
  mistakes,
  studentName,
  initialSelectedId,
  onClearInitialSelected,
  onRateMistake,
  onOpenScan,
  onAddManual,
  onUpdateMistake,
  onUpdateStatus,
  onMarkTeacherNoteRead,
  onOpenTodayReview,
  onDelete,
  onAskMistake,
  onGenerateFromMistake,
}: {
  mistakes: MistakeItem[];
  studentName?: string;
  initialSelectedId?: string;
  onClearInitialSelected?: () => void;
  onRateMistake?: (mistakeId: string, rating: ReviewSelfRating) => string;
  onOpenScan?: () => void;
  onAddManual: (item: MistakeItem) => void;
  onUpdateMistake?: (id: string, patch: Partial<MistakeItem>) => void;
  onUpdateStatus: (id: string, status: MistakeStatus) => void;
  onMarkTeacherNoteRead: (id: string) => void;
  onOpenTodayReview: () => void;
  onDelete: (id: string) => void;
  onAskMistake: (mistake: MistakeItem, mode: TutorMode) => void;
  onGenerateFromMistake: (mistake: MistakeItem) => void;
}) {
  const [subjectFilter, setSubjectFilter] = useState<string>("全部");
  const [statusFilter, setStatusFilter] = useState<string>("全部");
  const [query, setQuery] = useState("");
  const [showAdd, setShowAdd] = useState(false);

  // 单题详情（手机端点击进入详情页；平板横屏/桌面自动右侧实时展示）
  const [activeId, setActiveId] = useState<string>("");
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [answerRevealed, setAnswerRevealed] = useState(false);
  const [rateFeedback, setRateFeedback] = useState("");
  const [editingNoteId, setEditingNoteId] = useState("");
  const [editErrorType, setEditErrorType] = useState<ErrorType>("待确认");
  const [editStudentAnswer, setEditStudentAnswer] = useState("");
  const [editCorrectionNote, setEditCorrectionNote] = useState("");
  const [editErrorReason, setEditErrorReason] = useState("");

  useEffect(() => {
    if (initialSelectedId) {
      setActiveId(initialSelectedId);
      setMobileDetailOpen(true);
      setAnswerRevealed(false);
      setRateFeedback("");
      setEditingNoteId("");
      onClearInitialSelected?.();
    }
  }, [initialSelectedId, onClearInitialSelected]);

  // 多选与打印导出状态
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [printItems, setPrintItems] = useState<MistakeItem[] | null>(null);
  const [printDefaultTitle, setPrintDefaultTitle] = useState("");

  // 手动补录表单状态
  const [mSubject, setMSubject] = useState<Subject>("物理");
  const [mTopic, setMTopic] = useState("");
  const [mStem, setMStem] = useState("");
  const [mStudentAns, setMStudentAns] = useState("");
  const [mCorrectionNote, setMCorrectionNote] = useState("");
  const [mErrorType, setMErrorType] = useState<ErrorType>("概念原理误解");
  const [mReason, setMReason] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return mistakes.filter((m) => {
      if (subjectFilter !== "全部" && m.subject !== subjectFilter) return false;
      if (statusFilter === "due") {
        if (!isMistakeDueForReview(m)) return false;
      } else if (statusFilter !== "全部" && m.status !== statusFilter) {
        return false;
      }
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
      due: mistakes.filter((m) => isMistakeDueForReview(m)).length,
      unreviewed: mistakes.filter((m) => m.status === "unreviewed").length,
      practicing: mistakes.filter((m) => m.status === "practicing").length,
      mastered: mistakes.filter((m) => m.status === "mastered").length,
    }),
    [mistakes]
  );

  function toggleSelectId(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function openPrintModal(items: MistakeItem[], customTitle?: string) {
    if (items.length === 0) return;
    const prefix = subjectFilter !== "全部" ? `${subjectFilter}错题重做卷` : "高中错题重做专项卷";
    const todayStr = new Date().toISOString().slice(0, 10);
    setPrintDefaultTitle(customTitle || `${prefix} · ${todayStr}`);
    setPrintItems(items);
  }

  function submitManual(e: React.FormEvent) {
    e.preventDefault();
    if (!mStem.trim() || !mTopic.trim()) return;
    onAddManual(
      withInitialReviewSchedule({
        id: `m-manual-${Date.now()}`,
        subject: mSubject,
        topic: mTopic.trim(),
        stem: mStem.trim(),
        studentAnswer: mStudentAns.trim() || "未填写原答",
        correctionNote: mCorrectionNote.trim() || undefined,
        correctAnswer: "可在问答中由 AI 导师生成规范解答",
        analysis: "点击下方「一步一步教」或「一键解答」即可获取完整解析。",
        errorType: mErrorType,
        errorReason: mReason.trim() || "待复盘",
        sourceLabel: "手动录入",
        status: "unreviewed",
        practiceCount: 0,
        correctCount: 0,
        createdAt: new Date().toISOString(),
      })
    );
    setMTopic("");
    setMStem("");
    setMStudentAns("");
    setMCorrectionNote("");
    setMReason("");
    setShowAdd(false);
  }

  const activeMistake = useMemo(
    () => filtered.find((m) => m.id === activeId) || filtered[0] || null,
    [filtered, activeId]
  );

  function openMistakeItem(m: MistakeItem) {
    setActiveId(m.id);
    setMobileDetailOpen(true);
    setAnswerRevealed(false);
    setRateFeedback("");
    setEditingNoteId("");
  }

  function startEditNote(m: MistakeItem) {
    setEditingNoteId(m.id);
    setEditErrorType(m.errorType);
    setEditStudentAnswer(m.studentAnswer || "");
    setEditCorrectionNote(m.correctionNote || "");
    setEditErrorReason(m.errorReason || "");
  }

  function saveEditNote(m: MistakeItem) {
    if (!onUpdateMistake) return;
    onUpdateMistake(m.id, {
      errorType: editErrorType,
      studentAnswer: editStudentAnswer.trim() || "未作答",
      correctionNote: editCorrectionNote.trim() || undefined,
      errorReason: editErrorReason.trim() || "待复盘",
    });
    setEditingNoteId("");
  }

  return (
    <div className={`gpt-mistakes-shell ${mobileDetailOpen ? "mobile-detail-open" : ""}`}>
      {/* 左侧主列表（手机端默认全宽；平板横屏/桌面自动 380px 左栏） */}
      <section className="gpt-mistakes-list-col">
        {/* 顶部轻量搜索与打印/补录图标栏 */}
        <div className="gpt-mistakes-toolbar">
          <label className="gpt-inline-search">
            <Search size={15} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索知识点、题干或错因…"
            />
            {query && (
              <button type="button" aria-label="清空搜索" onClick={() => setQuery("")}>
                <X size={14} />
              </button>
            )}
          </label>
          <div className="gpt-mistakes-tool-icons">
            <button
              type="button"
              className={`gpt-glass-circle sm ${selectMode ? "active" : ""}`}
              title={selectMode ? "退出勾选打印" : "多选勾选打印"}
              aria-label="多选勾选打印"
              disabled={mistakes.length === 0}
              onClick={() => {
                setSelectMode((prev) => {
                  if (prev) setSelectedIds([]);
                  return !prev;
                });
              }}
            >
              <CheckSquare size={15} />
            </button>
            <button
              type="button"
              className="gpt-glass-circle sm"
              title="导出当前 A4 错题重做卷"
              aria-label="导出 A4 错题重做卷"
              disabled={filtered.length === 0}
              onClick={() => openPrintModal(filtered)}
            >
              <Printer size={15} />
            </button>
            <button
              type="button"
              className="gpt-glass-circle sm"
              title="手动补录错题"
              aria-label="手动补录错题"
              onClick={() => setShowAdd(true)}
            >
              <Plus size={16} />
            </button>
          </div>
        </div>

        {/* 横向反色极简筛选药丸（无外框底槽） */}
        <div className="gpt-filter-strip" role="tablist" aria-label="错题状态筛选">
          {(
            [
              { id: "全部", label: `全部 ${counts.total}` },
              { id: "due", label: `今日到期 ${counts.due}` },
              { id: "unreviewed", label: `待复习 ${counts.unreviewed}` },
              { id: "practicing", label: `巩固中 ${counts.practicing}` },
              { id: "mastered", label: `已攻克 ${counts.mastered}` },
            ] as const
          ).map((st) => (
            <button
              key={st.id}
              type="button"
              className={`gpt-filter-pill ${statusFilter === st.id ? "active" : ""}`}
              onClick={() => setStatusFilter(st.id)}
            >
              {st.label}
            </button>
          ))}
        </div>

        <div className="gpt-filter-strip subtle" role="tablist" aria-label="学科筛选">
          {["全部", ...SUBJECTS].map((s) => (
            <button
              key={s}
              type="button"
              className={`gpt-filter-pill subtle ${subjectFilter === s ? "active" : ""}`}
              onClick={() => setSubjectFilter(s)}
            >
              {s}
            </button>
          ))}
        </div>

        {selectMode && (
          <div className="gpt-select-print-bar">
            <div className="row-actions" style={{ flexWrap: "wrap" }}>
              <span className="meta-muted">已选 {selectedIds.length} 题</span>
              <button
                type="button"
                className="btn-ghost sm"
                onClick={() => setSelectedIds(filtered.map((m) => m.id))}
              >
                全选 ({filtered.length})
              </button>
              <button
                type="button"
                className="btn-ghost sm"
                onClick={() =>
                  setSelectedIds(mistakes.filter((m) => m.status !== "mastered").map((m) => m.id))
                }
              >
                未攻克
              </button>
              {selectedIds.length > 0 && (
                <button type="button" className="btn-ghost sm" onClick={() => setSelectedIds([])}>
                  清空
                </button>
              )}
            </div>
            <button
              type="button"
              className="btn-primary sm"
              disabled={selectedIds.length === 0}
              onClick={() => {
                const chosen = mistakes.filter((m) => selectedIds.includes(m.id));
                openPrintModal(chosen, `自选错题重做卷（${chosen.length} 题）`);
              }}
            >
              <Printer size={14} />
              打印 ({selectedIds.length})
            </button>
          </div>
        )}

        {/* 0.5px 极细发丝线无框错题列表 */}
        {filtered.length === 0 ? (
          <div className="gpt-empty-clean">
            <BookMarked size={26} />
            <h3>没有符合条件的错题</h3>
            <p>去「拍题搜题」收录不会的题目，或切换筛选查看。</p>
          </div>
        ) : (
          <div className="gpt-hairline-list">
            {filtered.map((m) => {
              const isSelected = selectedIds.includes(m.id);
              const isCurrent = activeMistake?.id === m.id;
              const dueNow = isMistakeDueForReview(m);
              const scheduleLabel = formatReviewScheduleLabel(m);
              const unreadNote = hasUnreadTeacherNote(m);

              return (
                <article
                  key={m.id}
                  className={`gpt-mistake-row ${isCurrent ? "current" : ""} ${
                    selectMode && isSelected ? "checked" : ""
                  }`}
                  onClick={() => {
                    if (selectMode) {
                      toggleSelectId(m.id);
                    } else {
                      openMistakeItem(m);
                    }
                  }}
                >
                  <div className="gpt-mistake-row-top">
                    <div className="gpt-mistake-row-title-wrap">
                      {selectMode && (
                        <span className="gpt-check-inline">
                          {isSelected ? <CheckSquare size={16} /> : <Square size={16} />}
                        </span>
                      )}
                      <span
                        className={`gpt-state-dot ${
                          dueNow ? "due" : m.status === "mastered" ? "mastered" : "normal"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="gpt-mistake-row-title">
                        {m.subject} · {m.topic}
                      </span>
                    </div>
                    <span className={`gpt-mistake-row-time ${dueNow ? "due" : ""}`}>
                      {m.status === "mastered" ? "已攻克" : scheduleLabel}
                    </span>
                  </div>

                  <div className="gpt-mistake-row-preview">
                    <MathMarkdown content={m.stem} className="inline-md" />
                  </div>

                  {m.teacherNote ? (
                    <div className="gpt-mistake-inline-quote">
                      <span>老师批注：{m.teacherNote}</span>
                      {unreadNote && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onMarkTeacherNoteRead(m.id);
                          }}
                        >
                          看懂了
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="gpt-mistake-row-meta">
                      <span>{m.errorType}</span>
                      <span>·</span>
                      <span>
                        对 {m.correctCount}/{m.practiceCount} 次
                      </span>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {/* 底部悬浮液态玻璃攻克胶囊（列表从背后透光滚过） */}
        <div className="gpt-mistakes-floating-bar">
          {counts.due > 0 ? (
            <button type="button" className="gpt-drawer-fab wide" onClick={onOpenTodayReview}>
              <Play size={15} />
              <span>攻克今日到期 ({counts.due})</span>
            </button>
          ) : (
            <button
              type="button"
              className="gpt-drawer-fab wide"
              disabled={filtered.length === 0}
              onClick={() => openPrintModal(filtered)}
            >
              <Printer size={15} />
              <span>打印 A4 重做卷 ({filtered.length})</span>
            </button>
          )}
          {onOpenScan && (
            <button
              type="button"
              className="gpt-glass-circle"
              title="拍照收录新错题"
              aria-label="拍照收录新错题"
              onClick={onOpenScan}
            >
              <Camera size={18} />
            </button>
          )}
        </div>
      </section>

      {/* 右侧单题详情 & 遮答案复盘面板（手机端滑入详情；平板横屏/桌面常驻右栏） */}
      <section className="gpt-mistakes-detail-col" aria-label="错题复盘详情">
        {activeMistake ? (
          (() => {
            const m = activeMistake;
            const dueNow = isMistakeDueForReview(m);
            const scheduleLabel = formatReviewScheduleLabel(m);
            const unreadNote = hasUnreadTeacherNote(m);
            const stageNum = Math.min(REVIEW_INTERVAL_DAYS.length, m.reviewStage ?? 0);

            return (
              <>
                <div className="gpt-detail-topbar">
                  <button
                    type="button"
                    className="gpt-glass-circle sm gpt-detail-back"
                    aria-label="返回错题列表"
                    onClick={() => setMobileDetailOpen(false)}
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <div className="gpt-detail-crumb">
                    <span>
                      {m.subject} · {STATUS_LABEL[m.status]}
                    </span>
                    <span className={dueNow ? "due" : ""}>
                      {m.status === "mastered"
                        ? "已掌握"
                        : `${scheduleLabel} · ${stageNum}/${REVIEW_INTERVAL_DAYS.length}轮`}
                    </span>
                  </div>
                  <div className="gpt-detail-top-actions">
                    <button
                      type="button"
                      className="gpt-glass-pill sm"
                      onClick={() => onGenerateFromMistake(m)}
                    >
                      <Sparkles size={13} />
                      <span>出变式题</span>
                    </button>
                    <button
                      type="button"
                      className="gpt-glass-circle sm danger"
                      title="删除错题"
                      aria-label="删除错题"
                      onClick={() => {
                        onDelete(m.id);
                        setMobileDetailOpen(false);
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="gpt-detail-scroll">
                  <h2 className="gpt-detail-title">{m.topic}</h2>

                  <div className="rendered-stem gpt-detail-stem">
                    <MathMarkdown content={m.stem} />
                  </div>

                  {m.teacherNote && (
                    <div className="gpt-detail-quote">
                      <div className="gpt-detail-quote-head">
                        <strong>老师批注</strong>
                        {unreadNote ? (
                          <button
                            type="button"
                            onClick={() => onMarkTeacherNoteRead(m.id)}
                          >
                            <Check size={13} />
                            标记看懂
                          </button>
                        ) : (
                          <span className="ok">已回执看懂</span>
                        )}
                      </div>
                      <MathMarkdown content={m.teacherNote} className="inline-md" />
                    </div>
                  )}

                  {!answerRevealed ? (
                    <button
                      type="button"
                      className="gpt-blind-gate"
                      onClick={() => setAnswerRevealed(true)}
                    >
                      <strong>先在草稿纸上独立想一遍</strong>
                      <span>轻点展开参考答案、原答错因与原图留痕</span>
                    </button>
                  ) : (
                    <div className="gpt-detail-answer-block">
                      <div className="gpt-detail-answer-head">
                        <span>参考答案与规范解析</span>
                        <button type="button" onClick={() => setAnswerRevealed(false)}>
                          重新遮住
                        </button>
                      </div>

                      <div className="gpt-detail-kv">
                        <span className="detail-label">参考答案</span>
                        <MathMarkdown content={m.correctAnswer} />
                      </div>

                      <div className="gpt-detail-kv">
                        <span className="detail-label">规范解析</span>
                        <MathMarkdown content={m.analysis} />
                      </div>

                      {editingNoteId === m.id && onUpdateMistake ? (
                        <div className="gpt-detail-kv gpt-note-editor">
                          <div className="gpt-detail-kv-head">
                            <span className="detail-label">编辑原答、红/蓝笔订正与错因</span>
                            <button
                              type="button"
                              className="btn-ghost tiny"
                              onClick={() => setEditingNoteId("")}
                            >
                              取消
                            </button>
                          </div>
                          <label className="field">
                            <span>9 大精细错因</span>
                            <select
                              value={editErrorType}
                              onChange={(e) => setEditErrorType(e.target.value as ErrorType)}
                            >
                              {getOrderedErrorTypes(m.subject).map((t) => (
                                <option key={t} value={t}>
                                  {t}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="field">
                            <span>黑笔原答（支持 $LaTeX$ 公式）</span>
                            <textarea
                              rows={2}
                              value={editStudentAnswer}
                              onChange={(e) => setEditStudentAnswer(e.target.value)}
                              placeholder="记录当时写的答案或算错步骤"
                            />
                          </label>
                          <label className="field">
                            <span>红/蓝笔订正痕迹（支持 $LaTeX$ 公式）</span>
                            <textarea
                              rows={2}
                              value={editCorrectionNote}
                              onChange={(e) => setEditCorrectionNote(e.target.value)}
                              placeholder="记录老师批改要点或自己红/蓝笔订正的关键步骤"
                            />
                          </label>
                          <label className="field">
                            <span>错因卡点说明</span>
                            <textarea
                              rows={2}
                              value={editErrorReason}
                              onChange={(e) => setEditErrorReason(e.target.value)}
                              placeholder="总结这道题为什么错、下次怎么避坑"
                            />
                          </label>
                          <div className="row-actions" style={{ justifyContent: "flex-end" }}>
                            <button
                              type="button"
                              className="btn-secondary sm"
                              onClick={() => setEditingNoteId("")}
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              className="btn-primary sm"
                              onClick={() => saveEditNote(m)}
                            >
                              <Check size={14} />
                              保存修改
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="gpt-detail-kv">
                            <div className="gpt-detail-kv-head">
                              <span className="detail-label">
                                上次原答 & 错因卡点（{m.errorType}）
                              </span>
                              {onUpdateMistake && (
                                <button
                                  type="button"
                                  className="btn-ghost tiny"
                                  onClick={() => startEditNote(m)}
                                >
                                  <Pencil size={12} />
                                  编辑原答/错因
                                </button>
                              )}
                            </div>
                            <div className="gpt-student-answer-line">
                              <span className="meta-muted">原答：</span>
                              <MathMarkdown content={m.studentAnswer} className="inline-md" />
                            </div>
                            <MathMarkdown content={m.errorReason} />
                          </div>

                          <div className="gpt-detail-kv">
                            <div className="gpt-detail-kv-head">
                              <span className="detail-label">红/蓝笔订正痕迹</span>
                              {onUpdateMistake && !m.correctionNote && (
                                <button
                                  type="button"
                                  className="btn-ghost tiny"
                                  onClick={() => startEditNote(m)}
                                >
                                  <Plus size={12} />
                                  补充订正记录
                                </button>
                              )}
                            </div>
                            {m.correctionNote ? (
                              <MathMarkdown content={m.correctionNote} />
                            ) : (
                              <p className="meta-muted">
                                尚未填写红/蓝笔订正痕迹，点右上角可随时补充复盘。
                              </p>
                            )}
                          </div>
                        </>
                      )}

                      {m.sourceImageDataUrl && (
                        <div className="gpt-detail-kv">
                          <span className="detail-label">
                            <ImageIcon size={13} /> 题目原图留痕
                          </span>
                          <img
                            src={m.sourceImageDataUrl}
                            alt="错题原图"
                            className="mistake-thumb"
                          />
                        </div>
                      )}

                      {/* 艾宾浩斯三态自评条 */}
                      {onRateMistake ? (
                        <div className="gpt-rate-strip">
                          <button
                            type="button"
                            className="gpt-rate-btn bad"
                            onClick={() => setRateFeedback(onRateMistake(m.id, "stuck"))}
                          >
                            没思路 · 1天
                          </button>
                          <button
                            type="button"
                            className="gpt-rate-btn mid"
                            onClick={() => setRateFeedback(onRateMistake(m.id, "hinted"))}
                          >
                            看提示会 · 3天
                          </button>
                          <button
                            type="button"
                            className="gpt-rate-btn ok"
                            onClick={() => setRateFeedback(onRateMistake(m.id, "independent"))}
                          >
                            独立做对 · 进阶
                          </button>
                        </div>
                      ) : null}

                      {rateFeedback && <div className="gpt-rate-feedback">{rateFeedback}</div>}

                      <div className="gpt-detail-secondary-actions">
                        <button
                          type="button"
                          className="btn-ghost sm"
                          onClick={() => onAskMistake(m, "direct_answer")}
                        >
                          <Zap size={14} />
                          一键看完整讲评
                        </button>
                        <button
                          type="button"
                          className="btn-ghost sm"
                          onClick={() =>
                            onUpdateStatus(m.id, m.status === "mastered" ? "practicing" : "mastered")
                          }
                        >
                          <CheckCircle2 size={14} />
                          {m.status === "mastered" ? "标回巩固中" : "标为已攻克"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* 底部同款悬浮液态玻璃追问胶囊：一键带题进 AI 导师 */}
                <div className="gpt-detail-composer-bar">
                  <button
                    type="button"
                    className="gpt-composer gpt-detail-ask-trigger"
                    onClick={() => onAskMistake(m, "step_by_step")}
                  >
                    <Compass size={17} />
                    <span>这道题哪一步还卡壳？点此一步步问 AI 导师…</span>
                    <span className="gpt-composer-primary mini">
                      <ArrowUp size={15} />
                    </span>
                  </button>
                </div>
              </>
            );
          })()
        ) : (
          <div className="gpt-empty-clean">
            <BookMarked size={28} />
            <h3>选择左侧任意一道错题开始复盘</h3>
            <p>支持默认遮答案独立回想、艾宾浩斯三态排程与追问 AI 导师。</p>
          </div>
        )}
      </section>

      {printItems && (
        <MistakePrintModal
          mistakes={printItems}
          studentName={studentName}
          defaultTitle={printDefaultTitle}
          onClose={() => setPrintItems(null)}
        />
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
              <span>红/蓝笔订正痕迹（选填）</span>
              <textarea
                rows={2}
                value={mCorrectionNote}
                onChange={(e) => setMCorrectionNote(e.target.value)}
                placeholder="记录红/蓝笔订正要点或老师批改提示"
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
