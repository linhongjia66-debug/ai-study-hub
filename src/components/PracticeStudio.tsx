"use client";

import { useMemo, useRef, useState } from "react";
import {
  BookPlus,
  Camera,
  Check,
  CheckCircle2,
  Compass,
  Eye,
  Image as ImageIcon,
  Lightbulb,
  LoaderCircle,
  Send,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { buildAiRequestHeaders } from "@/lib/ai-headers";
import { compressImageFile } from "@/lib/image-utils";
import { MathMarkdown } from "./MathMarkdown";
import {
  DIFFICULTIES,
  getQuickSymbolsForSubject,
  insertTextAtCursor,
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
  onDeletePractice,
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
  onDeletePractice: (id: string) => void;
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

  const [listFilter, setListFilter] = useState<"pending" | "done">("pending");
  const [justGradedIds, setJustGradedIds] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [photoDrafts, setPhotoDrafts] = useState<Record<string, string>>({});
  const [selfCheckOpenIds, setSelfCheckOpenIds] = useState<Record<string, boolean>>({});
  const [gradingId, setGradingId] = useState("");
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  function handleInsertSymbol(q: GeneratedQuestion, symValue: string) {
    const el = textareaRefs.current[q.id];
    const currentText = drafts[q.id] ?? q.userAnswer ?? "";
    const { nextValue, nextCaret } = insertTextAtCursor(
      currentText,
      symValue,
      el?.selectionStart,
      el?.selectionEnd
    );
    setDrafts((prev) => ({ ...prev, [q.id]: nextValue }));
    if (el) {
      requestAnimationFrame(() => {
        el.focus();
        try {
          el.setSelectionRange(nextCaret, nextCaret);
        } catch {
          // ignore
        }
      });
    }
  }

  // 同步来自错题本点击“AI 出变式题”的外部预选
  const effectiveMistakeId = preselected?.id || selectedMistakeId || mistakes[0]?.id || "";
  const chosenMistake = mistakes.find((m) => m.id === effectiveMistakeId);

  const mistakeMap = useMemo(() => {
    const map = new Map<string, MistakeItem>();
    for (const m of mistakes) map.set(m.id, m);
    return map;
  }, [mistakes]);

  const pendingPractices = useMemo(() => {
    return practices
      .filter((p) => !p.gradedAt)
      .sort((a, b) => {
        // 老师派发题目永久置顶
        if (Boolean(a.assignedByTeacher) !== Boolean(b.assignedByTeacher)) {
          return a.assignedByTeacher ? -1 : 1;
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [practices]);

  const pendingWithJustGraded = useMemo(() => {
    return practices
      .filter((p) => !p.gradedAt || Boolean(justGradedIds[p.id]))
      .sort((a, b) => {
        // 刚批改完的题保留在顶部便于原地复盘
        if (Boolean(justGradedIds[a.id]) !== Boolean(justGradedIds[b.id])) {
          return justGradedIds[a.id] ? -1 : 1;
        }
        if (Boolean(a.assignedByTeacher) !== Boolean(b.assignedByTeacher)) {
          return a.assignedByTeacher ? -1 : 1;
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [practices, justGradedIds]);

  const donePractices = useMemo(() => {
    return practices
      .filter((p) => Boolean(p.gradedAt))
      .sort(
        (a, b) =>
          new Date(b.gradedAt || b.createdAt).getTime() -
          new Date(a.gradedAt || a.createdAt).getTime()
      );
  }, [practices]);

  const visiblePractices = listFilter === "pending" ? pendingWithJustGraded : donePractices;
  const teacherPendingCount = useMemo(
    () => pendingPractices.filter((p) => p.assignedByTeacher).length,
    [pendingPractices]
  );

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
      setListFilter("pending");
      if (preselectedMistakeId) onClearPreselect();
      if (data.notice) setGenNotice(data.notice);
      onNotify(`已生成 ${data.questions.length} 道「${difficulty}」练习题，可打字、拍草稿或免打字自评。`);
    } catch (e) {
      setGenError(e instanceof Error ? e.message : "AI 出题失败");
    } finally {
      setGenerating(false);
    }
  }

  async function attachDraftPhoto(qId: string, file: File) {
    try {
      // 压缩手写草稿照片（最大 960px），兼顾公式清晰度与云端 JSON 体积控制
      const compressed = await compressImageFile(file, 960, 0.72);
      setPhotoDrafts((prev) => ({ ...prev, [qId]: compressed.dataUrl }));
      onNotify("草稿照片已附带，点「提交 AI 批改」即可识别手写步骤。");
    } catch (e) {
      onNotify(e instanceof Error ? e.message : "读取草稿图片失败，请重试");
    }
  }

  async function handleGrade(q: GeneratedQuestion) {
    const answer = (drafts[q.id] ?? q.userAnswer ?? "").trim();
    const photo = photoDrafts[q.id] ?? q.userAnswerImageDataUrl;
    if ((!answer && !photo) || gradingId) return;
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
          answerImageDataUrl: photo || undefined,
        }),
      });
      const data = (await res.json()) as {
        isCorrect?: boolean | null;
        feedback?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "批改失败");
      onUpdatePractice(q.id, {
        userAnswer: answer || (photo ? "（已拍照提交手写草稿）" : ""),
        answerMode: photo ? "photo" : "text",
        userAnswerImageDataUrl: photo || undefined,
        isCorrect: data.isCorrect ?? null,
        aiFeedback: data.feedback || "已批改完成。",
        gradedAt: new Date().toISOString(),
      });
      setJustGradedIds((prev) => ({ ...prev, [q.id]: true }));
      if (q.fromMistakeId) {
        onRecordMistakePractice(q.fromMistakeId, data.isCorrect ?? null);
      }
      onNotify(photo ? "视觉 AI 已完成手写草稿批改，下方可直接核对结果。" : "AI 已完成批改，下方可直接查看对错与解析。");
    } catch (e) {
      onNotify(e instanceof Error ? e.message : "批改请求失败");
    } finally {
      setGradingId("");
    }
  }

  function handleSelfCheck(q: GeneratedQuestion, isCorrect: boolean) {
    onUpdatePractice(q.id, {
      userAnswer: drafts[q.id]?.trim() || q.userAnswer || "（纸上完成 · 对照答案自评）",
      answerMode: "self_check",
      isCorrect,
      aiFeedback: isCorrect
        ? "已自评「独立做对」，做得好！系统已同步记录本次巩固成果。"
        : "已自评「做错/卡住」，建议核对上方解析关键步，或一键收进错题本安排艾宾浩斯复盘。",
      gradedAt: new Date().toISOString(),
    });
    setJustGradedIds((prev) => ({ ...prev, [q.id]: true }));
    if (q.fromMistakeId) {
      onRecordMistakePractice(q.fromMistakeId, isCorrect);
    }
    setSelfCheckOpenIds((prev) => ({ ...prev, [q.id]: false }));
    onNotify(isCorrect ? "已标记为自评做对，可在原地核对解析后归档。" : "已标记需订正，可在原地核对并一键收进错题本。");
  }

  return (
    <div className="stack-lg">
      <div className="ios-large-title-bar">
        <div>
          <h1 className="ios-large-title">AI 出题</h1>
          <p className="ios-large-subtitle">
            针对错题薄弱点按需命制变式题，支持打字、拍草稿视觉批改或免打字自评
          </p>
        </div>
      </div>

      <section className="panel stack-md">
        <div className="ios-segmented" role="tablist" aria-label="出题来源切换">
          <button
            type="button"
            role="tab"
            aria-selected={sourceMode === "mistake"}
            className={sourceMode === "mistake" ? "active" : ""}
            onClick={() => setSourceMode("mistake")}
          >
            基于错题本出题
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sourceMode === "custom"}
            className={sourceMode === "custom" ? "active" : ""}
            onClick={() => {
              onClearPreselect();
              setSourceMode("custom");
            }}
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
              {generating ? "AI 命题中…" : "立即 AI 出题"}
            </button>
          </div>
        </div>

        {genError && <div className="alert error">{genError}</div>}
        {genNotice && <div className="alert info">{genNotice}</div>}
      </section>

      <section className="stack-md">
        <div className="practice-list-head">
          <div>
            <h2>我的练习清单</h2>
            {teacherPendingCount > 0 && (
              <span className="meta-muted">
                其中有 <strong>{teacherPendingCount}</strong> 道老师派发专项题已自动置顶
              </span>
            )}
          </div>
          <div className="ios-segmented auto" style={{ minWidth: 220 }} role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={listFilter === "pending"}
              className={listFilter === "pending" ? "active" : ""}
              onClick={() => setListFilter("pending")}
            >
              待完成 ({pendingPractices.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={listFilter === "done"}
              className={listFilter === "done" ? "active" : ""}
              onClick={() => {
                setJustGradedIds({});
                setListFilter("done");
              }}
            >
              已完成 ({donePractices.length})
            </button>
          </div>
        </div>

        {visiblePractices.length === 0 ? (
          <div className="panel empty-box">
            <Sparkles size={28} />
            <h3>{listFilter === "pending" ? "当前没有待完成的练习题" : "还没有已完成的练习记录"}</h3>
            <p>
              {listFilter === "pending"
                ? "在上方选一道错题点「立即 AI 出题」，或切到「已完成」查看历史批改反馈。"
                : "完成一道待做练习（打字、拍草稿或免打字自评）后就会归档到这里。"}
            </p>
          </div>
        ) : (
          visiblePractices.map((q, idx) => {
            const draft = drafts[q.id] ?? q.userAnswer ?? "";
            const photoUrl = photoDrafts[q.id] ?? q.userAnswerImageDataUrl ?? "";
            const revealedHints = q.hints.slice(0, q.hintsUsed);
            const linkedMistake = q.fromMistakeId ? mistakeMap.get(q.fromMistakeId) : undefined;
            const selfCheckOpen = Boolean(selfCheckOpenIds[q.id]);

            return (
              <article
                key={q.id}
                className={`panel practice-card ${
                  q.assignedByTeacher && !q.gradedAt ? "teacher-assigned-highlight" : ""
                }`}
              >
                <div className="mistake-head">
                  <div className="tag-group">
                    {q.assignedByTeacher && <span className="badge warn">老师派发 · 优先</span>}
                    <span className="badge brand">
                      第 {idx + 1} 题 · {q.subject}
                    </span>
                    <span className="badge">{q.topic}</span>
                    <span className="badge info">{q.difficulty}</span>
                    {q.answerMode === "photo" && <span className="badge">草稿图交卷</span>}
                    {q.answerMode === "self_check" && <span className="badge">对照自评</span>}
                  </div>
                  <div className="row-actions">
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
                    <button
                      type="button"
                      className="icon-btn danger"
                      title="删除此练习题"
                      aria-label="删除此练习题"
                      onClick={() => onDeletePractice(q.id)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                {linkedMistake && linkedMistake.status !== "mastered" && (
                  <div className="linked-mistake-progress">
                    关联错题进度：已独立做对 {linkedMistake.correctCount} 次（再攻克即可加速掌握）
                  </div>
                )}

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

                {/* 作答区：文字输入 + 拍草稿交卷 + 快捷免打字自评 */}
                <div className="practice-answer-box stack-sm">
                  <div className="practice-answer-tools">
                    <div className="row-actions" style={{ flexWrap: "wrap" }}>
                      <label className="btn-secondary sm photo-upload-btn">
                        <Camera size={15} />
                        拍草稿纸交卷
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          hidden
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void attachDraftPhoto(q.id, f);
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <label className="btn-ghost sm photo-upload-btn">
                        <ImageIcon size={15} />
                        从相册选图
                        <input
                          type="file"
                          accept="image/*"
                          hidden
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void attachDraftPhoto(q.id, f);
                            e.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      className="btn-ghost sm"
                      onClick={() =>
                        setSelfCheckOpenIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                      }
                    >
                      <Eye size={15} />
                      {selfCheckOpen ? "收起免打字自评" : "纸上做完，看答案自评"}
                    </button>
                  </div>

                  {photoUrl && (
                    <div className="draft-photo-preview">
                      <img src={photoUrl} alt="手写草稿作答图" />
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="移除草稿照片"
                        onClick={() => {
                          setPhotoDrafts((prev) => {
                            const next = { ...prev };
                            delete next[q.id];
                            return next;
                          });
                          if (q.userAnswerImageDataUrl) {
                            onUpdatePractice(q.id, { userAnswerImageDataUrl: undefined });
                          }
                        }}
                      >
                        <X size={15} />
                      </button>
                    </div>
                  )}

                  {selfCheckOpen && (
                    <div className="self-check-panel stack-sm">
                      <div className="review-answer-panel">
                        <div>
                          <span className="detail-label">参考答案</span>
                          <MathMarkdown content={q.referenceAnswer} />
                        </div>
                        <div>
                          <span className="detail-label">完整解析</span>
                          <MathMarkdown content={q.explanation} />
                        </div>
                      </div>
                      <div className="row-actions" style={{ justifyContent: "flex-end", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="btn-secondary sm"
                          onClick={() => handleSelfCheck(q, false)}
                        >
                          <X size={15} />
                          做错了 / 卡住了
                        </button>
                        <button
                          type="button"
                          className="btn-primary sm"
                          onClick={() => handleSelfCheck(q, true)}
                        >
                          <Check size={15} />
                          我做对了（免打字提交）
                        </button>
                      </div>
                    </div>
                  )}

                  {(() => {
                    const subjectSymbols = getQuickSymbolsForSubject(q.subject);
                    if (subjectSymbols.length === 0) return null;
                    return (
                      <div className="symbol-bar">
                        <span className="meta-muted">{q.subject}符号：</span>
                        {subjectSymbols.map((sym) => (
                          <button
                            key={sym.label}
                            type="button"
                            className="symbol-chip"
                            onMouseDown={(e) => {
                              // 阻止按钮抢走 textarea 焦点，保留当前光标选区
                              e.preventDefault();
                            }}
                            onClick={() => handleInsertSymbol(q, sym.value)}
                          >
                            {sym.label}
                          </button>
                        ))}
                      </div>
                    );
                  })()}

                  <textarea
                    ref={(node) => {
                      textareaRefs.current[q.id] = node;
                    }}
                    rows={3}
                    value={draft}
                    onChange={(e) => setDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    onPaste={(e) => {
                      const items = e.clipboardData?.items;
                      if (!items) return;
                      for (const item of items) {
                        if (item.type.startsWith("image/")) {
                          const file = item.getAsFile();
                          if (file) {
                            e.preventDefault();
                            void attachDraftPhoto(q.id, file);
                            break;
                          }
                        }
                      }
                    }}
                    placeholder="打字写下解答过程（理科大题推荐点上方「拍草稿纸交卷」，也支持 Ctrl+V 粘贴草稿图）…"
                  />
                </div>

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
                    disabled={(!draft.trim() && !photoUrl) || gradingId === q.id}
                    onClick={() => handleGrade(q)}
                  >
                    {gradingId === q.id ? (
                      <LoaderCircle size={15} className="spin" />
                    ) : (
                      <Send size={15} />
                    )}
                    {gradingId === q.id
                      ? photoUrl
                        ? "视觉 AI 批改草稿中…"
                        : "AI 批改中…"
                      : photoUrl
                        ? "提交草稿 AI 批改"
                        : "提交 AI 批改"}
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
                        <CheckCircle2 size={16} /> 批改反馈
                      </strong>
                      <div className="row-actions">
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
                        {listFilter === "pending" && justGradedIds[q.id] && (
                          <button
                            type="button"
                            className="btn-secondary sm"
                            onClick={() =>
                              setJustGradedIds((prev) => {
                                const next = { ...prev };
                                delete next[q.id];
                                return next;
                              })
                            }
                          >
                            <Check size={14} />
                            收进已完成
                          </button>
                        )}
                      </div>
                    </div>
                    <MathMarkdown content={q.aiFeedback} />
                  </div>
                )}

                <details
                  className="mistake-details"
                  open={Boolean(listFilter === "pending" && justGradedIds[q.id])}
                >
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
