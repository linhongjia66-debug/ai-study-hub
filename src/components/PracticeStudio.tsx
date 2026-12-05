"use client";

import { useState } from "react";
import {
  BookPlus,
  CheckCircle2,
  Compass,
  Lightbulb,
  LoaderCircle,
  Send,
  Sparkles,
  Zap,
} from "lucide-react";
import { buildAiRequestHeaders } from "@/lib/ai-headers";
import { MathMarkdown } from "./MathMarkdown";
import {
  DIFFICULTIES,
  QUICK_SYMBOLS,
  SUBJECTS,
  type AiSettings,
  type Difficulty,
  type GeneratedQuestion,
  type MistakeItem,
  type Subject,
  type TutorMode,
} from "@/types/study";

export function PracticeStudio({
  mistakes,
  practices,
  preselectedMistakeId,
  settings,
  onClearPreselect,
  onAddPractices,
  onUpdatePractice,
  onRecordMistakePractice,
  onSaveAsMistake,
  onAskQuestion,
  onNotify,
}: {
  mistakes: MistakeItem[];
  practices: GeneratedQuestion[];
  preselectedMistakeId?: string;
  settings: AiSettings;
  onClearPreselect: () => void;
  onAddPractices: (items: GeneratedQuestion[]) => void;
  onUpdatePractice: (id: string, patch: Partial<GeneratedQuestion>) => void;
  onRecordMistakePractice: (mistakeId: string, isCorrect: boolean | null) => void;
  onSaveAsMistake: (q: GeneratedQuestion) => void;
  onAskQuestion: (q: GeneratedQuestion, mode: TutorMode) => void;
  onNotify: (msg: string) => void;
}) {
  const preselected = mistakes.find((m) => m.id === preselectedMistakeId);

  const [sourceMode, setSourceMode] = useState<"mistake" | "custom">(
    preselected || mistakes.length > 0 ? "mistake" : "custom"
  );
  const [selectedMistakeId, setSelectedMistakeId] = useState(
    preselected?.id || mistakes[0]?.id || ""
  );
  const [customSubject, setCustomSubject] = useState<Subject>("物理");
  const [customTopic, setCustomTopic] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("同类变式");
  const [count, setCount] = useState(2);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState("");
  const [genNotice, setGenNotice] = useState("");

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [gradingId, setGradingId] = useState("");

  // 同步来自错题本点击“AI 出变式题”的外部预选
  const effectiveMistakeId = preselected?.id || selectedMistakeId || mistakes[0]?.id || "";
  const chosenMistake = mistakes.find((m) => m.id === effectiveMistakeId);

  async function handleGenerate() {
    if (generating) return;
    setGenError("");
    setGenNotice("");

    let subject: Subject = customSubject;
    let topic = customTopic.trim();
    let sourceMistakeStems: string[] = [];
    let errorReasons: string[] = [];
    let fromMistakeId: string | undefined;

    if (sourceMode === "mistake") {
      if (!chosenMistake) {
        setGenError("错题本还是空的，请先拍照录入错题或切到“自定义知识点出题”。");
        return;
      }
      subject = chosenMistake.subject;
      topic = chosenMistake.topic;
      sourceMistakeStems = [chosenMistake.stem];
      errorReasons = [chosenMistake.errorReason];
      fromMistakeId = chosenMistake.id;
    } else if (!topic) {
      setGenError("请先填写想练习的知识点（例如：牛顿第二定律斜面问题）。");
      return;
    }

    setGenerating(true);
    try {
      const res = await fetch("/api/ai/generate", {
        method: "POST",
        headers: buildAiRequestHeaders(settings),
        body: JSON.stringify({
          subject,
          topic,
          sourceMistakeStems,
          errorReasons,
          fromMistakeId,
          difficulty,
          count,
        }),
      });
      const data = (await res.json()) as {
        questions?: GeneratedQuestion[];
        notice?: string;
        error?: string;
      };
      if (!res.ok || !data.questions) {
        throw new Error(data.error || "出题失败，请重试");
      }
      onAddPractices(data.questions);
      if (preselectedMistakeId) onClearPreselect();
      if (data.notice) setGenNotice(data.notice);
      onNotify(`已生成 ${data.questions.length} 道「${difficulty}」练习题，可以直接作答。`);
    } catch (e) {
      setGenError(e instanceof Error ? e.message : "AI 出题失败");
    } finally {
      setGenerating(false);
    }
  }

  async function handleGrade(q: GeneratedQuestion) {
    const answer = (drafts[q.id] ?? q.userAnswer ?? "").trim();
    if (!answer || gradingId) return;
    setGradingId(q.id);
    try {
      const res = await fetch("/api/ai/grade", {
        method: "POST",
        headers: buildAiRequestHeaders(settings),
        body: JSON.stringify({
          stem: q.stem,
          referenceAnswer: q.referenceAnswer,
          explanation: q.explanation,
          userAnswer: answer,
        }),
      });
      const data = (await res.json()) as {
        isCorrect?: boolean | null;
        feedback?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "批改失败");
      onUpdatePractice(q.id, {
        userAnswer: answer,
        isCorrect: data.isCorrect ?? null,
        aiFeedback: data.feedback || "已批改完成。",
        gradedAt: new Date().toISOString(),
      });
      if (q.fromMistakeId) {
        onRecordMistakePractice(q.fromMistakeId, data.isCorrect ?? null);
      }
      onNotify("AI 已完成批改，并同步更新复习记录。");
    } catch (e) {
      onNotify(e instanceof Error ? e.message : "批改请求失败");
    } finally {
      setGradingId("");
    }
  }

  return (
    <div className="stack-lg">
      <div className="ios-large-title-bar">
        <div>
          <h1 className="ios-large-title">AI 出题</h1>
          <p className="ios-large-subtitle">针对错题薄弱点换情境出变式题，配 3 级提示与在线批改</p>
        </div>
      </div>

      <section className="panel stack-md">
        <div className="ios-segmented">
          <button
            type="button"
            className={sourceMode === "mistake" ? "active" : ""}
            onClick={() => setSourceMode("mistake")}
          >
            基于错题本出题
          </button>
          <button
            type="button"
            className={sourceMode === "custom" ? "active" : ""}
            onClick={() => setSourceMode("custom")}
          >
            自定义知识点
          </button>
        </div>

        {sourceMode === "mistake" ? (
          <label className="field">
            <span>选择针对哪道错题举一反三</span>
            <select
              value={effectiveMistakeId}
              onChange={(e) => {
                onClearPreselect();
                setSelectedMistakeId(e.target.value);
              }}
            >
              {mistakes.length === 0 ? (
                <option value="">暂无错题，请先拍照识卷</option>
              ) : (
                mistakes.map((m) => (
                  <option key={m.id} value={m.id}>
                    [{m.subject}] {m.topic} — {m.errorType}
                  </option>
                ))
              )}
            </select>
          </label>
        ) : (
          <div className="grid-2">
            <label className="field">
              <span>学科</span>
              <select
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value as Subject)}
              >
                {SUBJECTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>知识点或题型</span>
              <input
                value={customTopic}
                onChange={(e) => setCustomTopic(e.target.value)}
                placeholder="例如：含参二次函数在闭区间上的最值"
              />
            </label>
          </div>
        )}

        <div className="stack-sm">
          <div className="field">
            <span>变式难度</span>
            <div className="ios-segmented">
              {DIFFICULTIES.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={difficulty === d ? "active" : ""}
                  onClick={() => setDifficulty(d)}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div className="practice-config-row">
            <div className="ios-segmented auto" style={{ minWidth: 180 }}>
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={count === n ? "active" : ""}
                  onClick={() => setCount(n)}
                >
                  {n} 题
                </button>
              ))}
            </div>

            <button
              type="button"
              className="btn-primary"
              style={{ flex: 1, minHeight: 48 }}
              disabled={generating}
              onClick={handleGenerate}
            >
              {generating ? <LoaderCircle size={17} className="spin" /> : <Sparkles size={17} />}
              {generating ? "DeepSeek 命题中…" : "立即 AI 出题"}
            </button>
          </div>
        </div>

        {genError && <div className="alert error">{genError}</div>}
        {genNotice && <div className="alert info">{genNotice}</div>}
      </section>

      <section className="stack-md">
        <div className="section-head">
          <h2>我的变式练习（共 {practices.length} 题）</h2>
        </div>

        {practices.length === 0 ? (
          <div className="panel empty-box">
            <Sparkles size={28} />
            <h3>还没有生成的练习题</h3>
            <p>在上方选一道错题点「立即 AI 出题」，马上开始巩固！</p>
          </div>
        ) : (
          practices.map((q, idx) => {
            const draft = drafts[q.id] ?? q.userAnswer ?? "";
            const revealedHints = q.hints.slice(0, q.hintsUsed);
            return (
              <article key={q.id} className="panel practice-card">
                <div className="mistake-head">
                  <div className="tag-group">
                    <span className="badge brand">
                      第 {idx + 1} 题 · {q.subject}
                    </span>
                    <span className="badge">{q.topic}</span>
                    <span className="badge info">{q.difficulty}</span>
                    {q.assignedByTeacher && <span className="badge warn">老师派发</span>}
                  </div>
                  {q.gradedAt && (
                    <span
                      className={`badge ${
                        q.isCorrect === true
                          ? "ok"
                          : q.isCorrect === false
                            ? "danger"
                            : "warn"
                      }`}
                    >
                      {q.isCorrect === true
                        ? "核对正确"
                        : q.isCorrect === false
                          ? "需订正"
                          : "部分正确/待完善"}
                    </span>
                  )}
                </div>

                <div className="rendered-stem">
                  <MathMarkdown content={q.stem} />
                </div>

                {revealedHints.length > 0 && (
                  <div className="hints-box">
                    {revealedHints.map((h, i) => (
                      <div key={i} className="hint-item">
                        <strong>提示 {i + 1}：</strong>
                        <MathMarkdown content={h} className="inline-md" />
                      </div>
                    ))}
                  </div>
                )}

                <div className="symbol-bar">
                  <span className="meta-muted">快捷符号：</span>
                  {QUICK_SYMBOLS.map((sym) => (
                    <button
                      key={sym.label}
                      type="button"
                      className="symbol-chip"
                      onClick={() =>
                        setDrafts((prev) => ({
                          ...prev,
                          [q.id]: (prev[q.id] ?? q.userAnswer ?? "") + sym.value,
                        }))
                      }
                    >
                      {sym.label}
                    </button>
                  ))}
                </div>

                <textarea
                  rows={3}
                  value={draft}
                  onChange={(e) => setDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  placeholder="写下你的解答过程和最终答案…"
                />

                <div className="practice-actions">
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn-secondary sm"
                      disabled={q.hintsUsed >= q.hints.length}
                      onClick={() =>
                        onUpdatePractice(q.id, {
                          hintsUsed: Math.min(q.hints.length, q.hintsUsed + 1),
                        })
                      }
                    >
                      <Lightbulb size={15} />
                      {q.hintsUsed >= q.hints.length
                        ? "提示已全看"
                        : `看第 ${q.hintsUsed + 1} 步提示`}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary sm"
                      onClick={() => onAskQuestion(q, "step_by_step")}
                    >
                      <Compass size={15} />
                      去一步一步教
                    </button>
                    <button
                      type="button"
                      className="btn-secondary sm"
                      onClick={() => onAskQuestion(q, "direct_answer")}
                    >
                      <Zap size={15} />
                      一键解答
                    </button>
                  </div>

                  <button
                    type="button"
                    className="btn-primary sm"
                    disabled={!draft.trim() || gradingId === q.id}
                    onClick={() => handleGrade(q)}
                  >
                    {gradingId === q.id ? (
                      <LoaderCircle size={15} className="spin" />
                    ) : (
                      <Send size={15} />
                    )}
                    {gradingId === q.id ? "AI 批改中…" : "提交批改"}
                  </button>
                </div>

                {q.aiFeedback && (
                  <div
                    className={`feedback-box ${
                      q.isCorrect === true ? "ok" : q.isCorrect === false ? "warn" : ""
                    }`}
                  >
                    <div className="feedback-head">
                      <strong>
                        <CheckCircle2 size={16} /> AI 批改反馈
                      </strong>
                      {q.isCorrect !== true && (
                        <button
                          type="button"
                          className="btn-ghost sm"
                          onClick={() => onSaveAsMistake(q)}
                        >
                          <BookPlus size={15} />
                          收进错题本
                        </button>
                      )}
                    </div>
                    <MathMarkdown content={q.aiFeedback} />
                  </div>
                )}

                <details className="mistake-details">
                  <summary>核对参考答案与完整解析</summary>
                  <div className="details-body">
                    <div>
                      <span className="detail-label">参考答案</span>
                      <MathMarkdown content={q.referenceAnswer} />
                    </div>
                    <div>
                      <span className="detail-label">完整解析</span>
                      <MathMarkdown content={q.explanation} />
                    </div>
                  </div>
                </details>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
