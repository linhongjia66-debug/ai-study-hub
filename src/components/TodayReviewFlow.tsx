"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  Eye,
  Flame,
  Lightbulb,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { REVIEW_INTERVAL_DAYS, type TodayQueueSummary } from "@/lib/review-scheduler";
import { MathMarkdown } from "./MathMarkdown";
import type {
  GeneratedQuestion,
  MistakeItem,
  ReviewSelfRating,
  TutorMode,
} from "@/types/study";

type FlowStep =
  | { kind: "teacher_note"; mistake: MistakeItem }
  | { kind: "teacher_practice"; practice: GeneratedQuestion }
  | { kind: "due_mistake"; mistake: MistakeItem };

export function TodayReviewFlow({
  queue,
  onMarkNoteRead,
  onRateMistake,
  onSelfCheckPractice,
  onJumpToPractice,
  onAskMistake,
  onGenerateFromMistake,
  onClose,
}: {
  queue: TodayQueueSummary;
  onMarkNoteRead: (mistakeId: string) => void;
  onRateMistake: (mistakeId: string, rating: ReviewSelfRating) => string;
  onSelfCheckPractice: (practice: GeneratedQuestion, isCorrect: boolean) => void;
  onJumpToPractice: () => void;
  onAskMistake: (mistake: MistakeItem, mode: TutorMode) => void;
  onGenerateFromMistake: (mistake: MistakeItem) => void;
  onClose: () => void;
}) {
  // 打开时固定本次攻克流队列，避免实时状态变动引起卡片跳位
  const [steps] = useState<FlowStep[]>(() => [
    ...queue.unreadTeacherNotes.map((mistake) => ({ kind: "teacher_note" as const, mistake })),
    ...queue.pendingTeacherPractices.map((practice) => ({
      kind: "teacher_practice" as const,
      practice,
    })),
    ...queue.dueMistakes.map((mistake) => ({ kind: "due_mistake" as const, mistake })),
  ]);

  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [peekHint, setPeekHint] = useState(false);
  const [practiceHintCount, setPracticeHintCount] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [masteredInSession, setMasteredInSession] = useState(0);
  const [lastTip, setLastTip] = useState("");

  const current = steps[index];
  const isFinished = steps.length === 0 || index >= steps.length;
  const progressPct = useMemo(() => {
    if (steps.length === 0) return 100;
    return Math.min(100, Math.round((index / steps.length) * 100));
  }, [index, steps.length]);

  function advance(tip?: string, masteredBoost = false) {
    setCompletedCount((c) => c + 1);
    if (masteredBoost) setMasteredInSession((m) => m + 1);
    if (tip) setLastTip(tip);
    setRevealed(false);
    setPeekHint(false);
    setPracticeHintCount(0);
    setIndex((i) => i + 1);
  }

  return (
    <div
      className="modal-mask review-flow-mask"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card wide review-flow-shell" role="dialog" aria-modal="true" aria-label="今日攻克流">
        <div className="review-flow-top">
          <div className="review-flow-progress-meta">
            <span className="badge brand">今日攻克流</span>
            {!isFinished && (
              <span className="meta-muted">
                第 {index + 1} / {steps.length} 项
              </span>
            )}
            {queue.streakDays > 0 && (
              <span className="badge ok">
                <Flame size={13} /> 已连续 {queue.streakDays} 天
              </span>
            )}
          </div>
          <button type="button" className="icon-btn" aria-label="退出今日攻克流" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="review-progress-track" aria-hidden="true">
          <div className="review-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>

        {lastTip && !isFinished && <div className="review-flow-tip">{lastTip}</div>}

        {isFinished ? (
          <div className="review-done-box">
            <div className="review-done-icon">
              <CheckCircle2 size={38} />
            </div>
            <h2>今日攻克任务已清零！</h2>
            <p className="meta-muted">
              本次共完成 <strong>{completedCount}</strong> 项学习动作
              {masteredInSession > 0 ? `，其中 ${masteredInSession} 道错题成功独立通关` : ""}
              。坚持每天 5 分钟复盘，比考前熬夜刷题有效得多。
            </p>
            <div className="review-done-stats">
              <div className="review-done-stat">
                <strong>{Math.max(1, queue.studiedToday ? queue.streakDays : queue.streakDays + (completedCount > 0 ? 1 : 0))} 天</strong>
                <span>连续学习打卡</span>
              </div>
              <div className="review-done-stat">
                <strong>{completedCount} 项</strong>
                <span>本次已清空</span>
              </div>
            </div>
            <button type="button" className="btn-primary" onClick={onClose}>
              返回学习台
            </button>
          </div>
        ) : current.kind === "teacher_note" ? (
          <div className="review-card stack-md">
            <div className="mistake-head">
              <div className="tag-group">
                <span className="badge warn">老师新批注</span>
                <span className="badge">
                  {current.mistake.subject} · {current.mistake.topic}
                </span>
              </div>
              <span className="meta-muted">请先阅读老师提醒</span>
            </div>

            <div className="teacher-note-strip highlight-note">
              <strong>老师批注：</strong>
              <MathMarkdown content={current.mistake.teacherNote || ""} />
            </div>

            <div className="rendered-stem">
              <MathMarkdown content={current.mistake.stem} />
            </div>

            <div className="review-card-actions">
              <button
                type="button"
                className="btn-secondary sm"
                onClick={() => {
                  onAskMistake(current.mistake, "step_by_step");
                  onClose();
                }}
              >
                <Compass size={15} />
                还有疑问，找 AI 导师讲
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  onMarkNoteRead(current.mistake.id);
                  advance("已向老师发送「我看懂了」回执。");
                }}
              >
                <Check size={16} />
                我看懂了，下一项
              </button>
            </div>
          </div>
        ) : current.kind === "teacher_practice" ? (
          <div className="review-card stack-md">
            <div className="mistake-head">
              <div className="tag-group">
                <span className="badge warn">老师派发专项题</span>
                <span className="badge brand">{current.practice.subject}</span>
                <span className="badge">{current.practice.topic}</span>
                <span className="badge info">{current.practice.difficulty}</span>
              </div>
              <span className="meta-muted">优先完成</span>
            </div>

            <div className="rendered-stem">
              <MathMarkdown content={current.practice.stem} />
            </div>

            {practiceHintCount > 0 && current.practice.hints.length > 0 && (
              <div className="hints-box">
                {current.practice.hints.slice(0, practiceHintCount).map((h, i) => (
                  <div key={i} className="hint-item">
                    <strong>提示 {i + 1}：</strong>
                    <MathMarkdown content={h} className="inline-md" />
                  </div>
                ))}
              </div>
            )}

            {!revealed ? (
              <div className="review-card-actions">
                <div className="row-actions" style={{ flexWrap: "wrap" }}>
                  {current.practice.hints.length > 0 && (
                    <button
                      type="button"
                      className="btn-secondary sm"
                      disabled={practiceHintCount >= current.practice.hints.length}
                      onClick={() =>
                        setPracticeHintCount((c) => Math.min(current.practice.hints.length, c + 1))
                      }
                    >
                      <Lightbulb size={15} />
                      {practiceHintCount >= current.practice.hints.length ? "提示已全看" : "看一步提示"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-secondary sm"
                    onClick={() => {
                      onJumpToPractice();
                      onClose();
                    }}
                  >
                    去练习页拍草稿/打字交卷
                    <ArrowRight size={14} />
                  </button>
                </div>
                <button type="button" className="btn-primary" onClick={() => setRevealed(true)}>
                  <Eye size={16} />
                  纸上做完了，看答案自评
                </button>
              </div>
            ) : (
              <div className="stack-md">
                <div className="review-answer-panel">
                  <div>
                    <span className="detail-label">参考答案</span>
                    <MathMarkdown content={current.practice.referenceAnswer} />
                  </div>
                  <div>
                    <span className="detail-label">规范解析</span>
                    <MathMarkdown content={current.practice.explanation} />
                  </div>
                </div>
                <div className="review-rating-grid two-col">
                  <button
                    type="button"
                    className="rating-btn stuck"
                    onClick={() => {
                      onSelfCheckPractice(current.practice, false);
                      advance("已记录本次自评「需订正」，建议稍后在练习页巩固。");
                    }}
                  >
                    <strong>做错了 / 卡住了</strong>
                    <span>标记需订正，记录学习进度</span>
                  </button>
                  <button
                    type="button"
                    className="rating-btn independent"
                    onClick={() => {
                      onSelfCheckPractice(current.practice, true);
                      advance("太棒了！老师派题已完成并同步更新掌握进度。", true);
                    }}
                  >
                    <strong>独立做对了</strong>
                    <span>完成老师派题并累计正确次数</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* 到期错题轻量刷卡复习 */
          <div className="review-card stack-md">
            <div className="mistake-head">
              <div className="tag-group">
                <span className="badge brand">到期错题刷卡</span>
                <span className="badge">
                  {current.mistake.subject} · {current.mistake.topic}
                </span>
                <span className="badge info">
                  第 {Math.min(REVIEW_INTERVAL_DAYS.length, (current.mistake.reviewStage ?? 0) + 1)} /{" "}
                  {REVIEW_INTERVAL_DAYS.length} 轮复盘
                </span>
              </div>
              <span className="meta-muted">先遮答案独立思考</span>
            </div>

            <div className="rendered-stem">
              <MathMarkdown content={current.mistake.stem} />
            </div>

            {current.mistake.sourceImageDataUrl && (
              <div className="review-img-wrap">
                <img src={current.mistake.sourceImageDataUrl} alt="错题原图" className="mistake-thumb" />
              </div>
            )}

            {!revealed ? (
              <div className="stack-sm">
                {peekHint && (
                  <div className="mistake-reason-strip">
                    <strong>上次错因提示（{current.mistake.errorType}）：</strong>
                    <MathMarkdown content={current.mistake.errorReason} className="inline-md" />
                  </div>
                )}

                <div className="review-card-actions">
                  <button
                    type="button"
                    className="btn-ghost sm"
                    disabled={peekHint}
                    onClick={() => setPeekHint(true)}
                  >
                    <Lightbulb size={15} />
                    {peekHint ? "已显示上次错因" : "偷看我上次错在哪"}
                  </button>
                  <button type="button" className="btn-primary" onClick={() => setRevealed(true)}>
                    <Eye size={16} />
                    想好了，翻面看答案解析
                  </button>
                </div>
              </div>
            ) : (
              <div className="stack-md">
                <div className="review-answer-panel">
                  <div>
                    <span className="detail-label">参考答案</span>
                    <MathMarkdown content={current.mistake.correctAnswer} />
                  </div>
                  <div>
                    <span className="detail-label">规范解析</span>
                    <MathMarkdown content={current.mistake.analysis} />
                  </div>
                  <div className="review-origin-grid">
                    <div>
                      <span className="detail-label">上次黑笔原答</span>
                      <MathMarkdown content={current.mistake.studentAnswer} />
                    </div>
                    <div>
                      <span className="detail-label">上次错因（{current.mistake.errorType}）</span>
                      <MathMarkdown content={current.mistake.errorReason} />
                    </div>
                  </div>
                  {current.mistake.teacherNote && (
                    <div className="teacher-note-strip">
                      <strong>老师批注：</strong>
                      <MathMarkdown content={current.mistake.teacherNote} className="inline-md" />
                    </div>
                  )}
                </div>

                <div className="review-rating-grid">
                  <button
                    type="button"
                    className="rating-btn stuck"
                    onClick={() => {
                      const msg = onRateMistake(current.mistake.id, "stuck");
                      advance(msg);
                    }}
                  >
                    <strong>还是不会</strong>
                    <span>明天再提醒复盘</span>
                  </button>
                  <button
                    type="button"
                    className="rating-btn hinted"
                    onClick={() => {
                      const msg = onRateMistake(current.mistake.id, "hinted");
                      advance(msg);
                    }}
                  >
                    <strong>有点卡 / 看提示</strong>
                    <span>2 天后再次巩固</span>
                  </button>
                  <button
                    type="button"
                    className="rating-btn independent"
                    onClick={() => {
                      const willMaster =
                        (current.mistake.reviewStage ?? 0) + 1 >= REVIEW_INTERVAL_DAYS.length;
                      const msg = onRateMistake(current.mistake.id, "independent");
                      advance(msg, willMaster);
                    }}
                  >
                    <strong>独立会做</strong>
                    <span>
                      {(current.mistake.reviewStage ?? 0) + 1 >= REVIEW_INTERVAL_DAYS.length
                        ? "直接晋级「已攻克」"
                        : `推进至 ${
                            REVIEW_INTERVAL_DAYS[
                              Math.min(
                                REVIEW_INTERVAL_DAYS.length - 1,
                                (current.mistake.reviewStage ?? 0) + 1
                              )
                            ]
                          } 天后复盘`}
                    </span>
                  </button>
                </div>

                <div className="review-optional-links">
                  <span className="meta-muted">想趁热深究？（可选，不强制）</span>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn-ghost sm"
                      onClick={() => {
                        onAskMistake(current.mistake, "step_by_step");
                        onClose();
                      }}
                    >
                      <Compass size={14} />
                      一步一步教
                    </button>
                    <button
                      type="button"
                      className="btn-ghost sm"
                      onClick={() => {
                        onGenerateFromMistake(current.mistake);
                        onClose();
                      }}
                    >
                      <Sparkles size={14} />
                      去 AI 出题做变式
                    </button>
                    <button
                      type="button"
                      className="btn-ghost sm"
                      onClick={() => setRevealed(false)}
                    >
                      <RotateCcw size={14} />
                      翻回正面
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
