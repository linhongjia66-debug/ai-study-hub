"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BarChart3,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Image as ImageIcon,
  LoaderCircle,
  Plus,
  Send,
  Settings,
  Sparkles,
  Upload,
  UserCheck,
} from "lucide-react";
import { buildAiRequestHeaders } from "@/lib/ai-headers";
import {
  exportWorkspaceJson,
  loadWorkspace,
  parseImportedWorkspace,
  resetWorkspace,
  saveWorkspace,
} from "@/lib/storage";
import { MathMarkdown } from "./MathMarkdown";
import { OverviewReport } from "./OverviewReport";
import { SettingsModal } from "./SettingsModal";
import {
  DEFAULT_SETTINGS,
  DIFFICULTIES,
  ERROR_TYPES,
  STATUS_LABEL,
  SUBJECTS,
  type Difficulty,
  type ErrorType,
  type GeneratedQuestion,
  type MistakeItem,
  type MistakeStatus,
  type StudyWorkspaceData,
  type Subject,
  type TeacherTab,
} from "@/types/study";

const TEACHER_NAV: { id: TeacherTab; label: string; shortLabel: string; icon: typeof BarChart3 }[] =
  [
    { id: "overview", label: "学情总览与简报", shortLabel: "学情", icon: BarChart3 },
    { id: "review", label: "错题复核与批注", shortLabel: "复核", icon: ClipboardCheck },
    { id: "assign", label: "靶向派发练习", shortLabel: "派题", icon: Send },
  ];

export function TeacherApp() {
  const [data, setData] = useState<StudyWorkspaceData | null>(null);
  const [tab, setTab] = useState<TeacherTab>("overview");
  const [hasServerKey, setHasServerKey] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [toast, setToast] = useState("");

  // 错题复核状态
  const [reviewFilter, setReviewFilter] = useState<"all" | "pending" | "reviewed">("all");
  const [subjectFilter, setSubjectFilter] = useState<string>("全部");
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [errorTypeDrafts, setErrorTypeDrafts] = useState<Record<string, ErrorType>>({});

  // 派题状态
  const [assignMode, setAssignMode] = useState<"ai" | "manual">("ai");
  const [targetMistakeId, setTargetMistakeId] = useState("");
  const [aiDifficulty, setAiDifficulty] = useState<Difficulty>("同类变式");
  const [aiCount, setAiCount] = useState(1);
  const [assigning, setAssigning] = useState(false);
  const [assignError, setAssignError] = useState("");

  // 手动录题派发
  const [mSubject, setMSubject] = useState<Subject>("物理");
  const [mTopic, setMTopic] = useState("");
  const [mStem, setMStem] = useState("");
  const [mAnswer, setMAnswer] = useState("");
  const [mExplanation, setMExplanation] = useState("");
  const [mHint1, setMHint1] = useState("");
  const [mHint2, setMHint2] = useState("");

  const studentImportRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    loadWorkspace().then((ws) => {
      if (!active) return;
      setData(ws);
      setTargetMistakeId(ws.mistakes[0]?.id || "");
    });
    fetch("/api/ai/test")
      .then((r) => r.json())
      .then((info: { serverKeyConfigured?: boolean }) => {
        if (active && info.serverKeyConfigured) setHasServerKey(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  function updateData(updater: (prev: StudyWorkspaceData) => StudyWorkspaceData) {
    setData((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      void saveWorkspace(next);
      return next;
    });
  }

  const filteredMistakes = useMemo(() => {
    if (!data) return [];
    return data.mistakes.filter((m) => {
      if (subjectFilter !== "全部" && m.subject !== subjectFilter) return false;
      if (reviewFilter === "pending" && m.teacherReviewed) return false;
      if (reviewFilter === "reviewed" && !m.teacherReviewed) return false;
      return true;
    });
  }, [data, reviewFilter, subjectFilter]);

  if (!data) {
    return (
      <div className="loading-screen">
        <UserCheck size={32} />
        <p>正在加载教师工作台…</p>
      </div>
    );
  }

  const isLiveAi = !!data.settings.apiKey.trim() || hasServerKey;
  const pendingReviewCount = data.mistakes.filter((m) => !m.teacherReviewed).length;
  const teacherAssignedPractices = data.practices.filter((p) => p.assignedByTeacher);

  function saveTeacherReview(m: MistakeItem, nextStatus?: MistakeStatus) {
    const note = (noteDrafts[m.id] ?? m.teacherNote ?? "").trim();
    const errorType = errorTypeDrafts[m.id] ?? m.errorType;
    updateData((prev) => ({
      ...prev,
      mistakes: prev.mistakes.map((item) =>
        item.id === m.id
          ? {
              ...item,
              errorType,
              teacherNote: note || item.teacherNote,
              teacherReviewed: true,
              status: nextStatus || item.status,
              lastReviewedAt: new Date().toISOString(),
            }
          : item
      ),
    }));
    setToast("已保存教师批注与复核状态，学生端已同步可见。");
  }

  async function handleAiAssign() {
    if (!data || assigning) return;
    setAssignError("");
    const mistake =
      data.mistakes.find((m) => m.id === targetMistakeId) || data.mistakes[0];
    if (!mistake) {
      setAssignError("当前还没有学生错题，请先导入学生备份或切换到「手动录题派发」。");
      return;
    }

    setAssigning(true);
    try {
      const res = await fetch("/api/ai/generate", {
        method: "POST",
        headers: buildAiRequestHeaders(data.settings),
        body: JSON.stringify({
          subject: mistake.subject,
          topic: mistake.topic,
          sourceMistakeStems: [mistake.stem],
          errorReasons: [mistake.teacherNote || mistake.errorReason],
          fromMistakeId: mistake.id,
          difficulty: aiDifficulty,
          count: aiCount,
        }),
      });
      const json = (await res.json()) as {
        questions?: GeneratedQuestion[];
        error?: string;
      };
      if (!res.ok || !json.questions) {
        throw new Error(json.error || "AI 派题失败，请重试");
      }
      const tagged = json.questions.map((q) => ({ ...q, assignedByTeacher: true }));
      updateData((prev) => ({
        ...prev,
        practices: [...tagged, ...prev.practices],
      }));
      setToast(`已生成并派发 ${tagged.length} 道专项变式题至学生端！`);
    } catch (e) {
      setAssignError(e instanceof Error ? e.message : "派题失败");
    } finally {
      setAssigning(false);
    }
  }

  function handleManualAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!mTopic.trim() || !mStem.trim() || !mAnswer.trim()) return;
    const item: GeneratedQuestion = {
      id: `teacher-q-${Date.now()}`,
      subject: mSubject,
      topic: mTopic.trim(),
      difficulty: "同类变式",
      stem: mStem.trim(),
      hints: [
        mHint1.trim() || "先圈出题目中的已知条件和隐含约束，再确定使用哪条定理或公式。",
        mHint2.trim() || "尝试画出过程草图或分段列方程，注意符号与单位。",
        "结合老师课堂强调的易错点检查边界条件。",
      ],
      referenceAnswer: mAnswer.trim(),
      explanation: mExplanation.trim() || "由老师手动布置，提交后可结合解析核对步骤。",
      hintsUsed: 0,
      assignedByTeacher: true,
      createdAt: new Date().toISOString(),
    };
    updateData((prev) => ({
      ...prev,
      practices: [item, ...prev.practices],
    }));
    setMTopic("");
    setMStem("");
    setMAnswer("");
    setMExplanation("");
    setMHint1("");
    setMHint2("");
    setToast("已手动布置 1 道校内原题至学生端「AI 精准出题」列表！");
  }

  return (
    <div className="app-shell teacher-shell">
      <input
        ref={studentImportRef}
        type="file"
        accept="application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const reader = new FileReader();
          reader.onload = () => {
            try {
              const imported = parseImportedWorkspace(
                String(reader.result || ""),
                data.settings || DEFAULT_SETTINGS
              );
              setData(imported);
              void saveWorkspace(imported);
              setTargetMistakeId(imported.mistakes[0]?.id || "");
              setToast(`已导入学生数据包：共 ${imported.mistakes.length} 道错题。`);
            } catch (err) {
              setToast(err instanceof Error ? err.message : "导入失败");
            }
          };
          reader.readAsText(f);
          e.target.value = "";
        }}
      />

      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark teacher-brand-mark">
            <UserCheck size={22} />
          </div>
          <div>
            <strong>教师工作台</strong>
            <span>独立学情诊断与批注派题</span>
          </div>
        </div>

        <nav className="side-nav" aria-label="教师端导航">
          {TEACHER_NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-btn ${tab === item.id ? "active" : ""}`}
              onClick={() => setTab(item.id)}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
              {item.id === "review" && pendingReviewCount > 0 && (
                <span className="nav-badge">{pendingReviewCount}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <Link href="/" className="role-link-btn">
            <ArrowLeft size={16} />
            <span>返回学生端</span>
          </Link>
          <button
            type="button"
            className="key-status-btn"
            onClick={() => setShowSettings(true)}
          >
            <span className={`status-dot ${isLiveAi ? "live" : ""}`} />
            <div>
              <strong>{isLiveAi ? "DeepSeek 已接入" : "演示模式（未填 Key）"}</strong>
              <span>{isLiveAi ? data.settings.chatModel : "点击配置 API Key"}</span>
            </div>
            <Settings size={16} />
          </button>
        </div>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <div className="topbar-title-wrap">
            <h1>{TEACHER_NAV.find((n) => n.id === tab)?.label}</h1>
          </div>
          <div className="topbar-right row-actions">
            <button
              type="button"
              className="btn-secondary sm"
              onClick={() => studentImportRef.current?.click()}
            >
              <Upload size={15} />
              导入学生数据包
            </button>
            <Link href="/" className="btn-secondary sm mobile-role-link">
              <ArrowLeft size={15} />
              学生端
            </Link>
            <button
              type="button"
              className={`ai-pill ${isLiveAi ? "live" : ""}`}
              onClick={() => setShowSettings(true)}
            >
              <span className={`status-dot ${isLiveAi ? "live" : ""}`} />
              {isLiveAi ? `DeepSeek · ${data.settings.chatModel}` : "配置 Key"}
            </button>
          </div>
        </header>

        <main className="main-content">
          {tab === "overview" && (
            <OverviewReport
              mistakes={data.mistakes}
              practices={data.practices}
              onNotify={setToast}
            />
          )}

          {tab === "review" && (
            <div className="stack-lg">
              <section className="panel filter-panel">
                <div className="filter-row">
                  <div className="chip-group">
                    {(
                      [
                        { id: "all", label: `全部错题 (${data.mistakes.length})` },
                        { id: "pending", label: `待老师复核 (${pendingReviewCount})` },
                        {
                          id: "reviewed",
                          label: `已复核 (${data.mistakes.length - pendingReviewCount})`,
                        },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={`chip ${reviewFilter === f.id ? "active" : ""}`}
                        onClick={() => setReviewFilter(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="chip-group">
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
                </div>
              </section>

              {filteredMistakes.length === 0 ? (
                <div className="panel empty-box">
                  <ClipboardCheck size={28} />
                  <h3>没有待处理的错题</h3>
                  <p>可切换筛选条件，或点击右上角「导入学生数据包」载入学生发来的错题 JSON。</p>
                </div>
              ) : (
                <div className="stack-md">
                  {filteredMistakes.map((m) => {
                    const draftNote = noteDrafts[m.id] ?? m.teacherNote ?? "";
                    const draftErr = errorTypeDrafts[m.id] ?? m.errorType;

                    return (
                      <article key={m.id} className="panel mistake-card">
                        <div className="mistake-head">
                          <div className="tag-group">
                            <span className="badge brand">{m.subject}</span>
                            <span className="badge">{m.topic}</span>
                            <span className={`badge ${m.teacherReviewed ? "ok" : "warn"}`}>
                              {m.teacherReviewed ? "教师已复核" : "待老师复核"}
                            </span>
                            <span className="badge info">{STATUS_LABEL[m.status]}</span>
                          </div>
                          <span className="meta-muted">
                            {m.sourceLabel} · 练过 {m.practiceCount} 次（对 {m.correctCount} 次）
                          </span>
                        </div>

                        <div className="rendered-stem">
                          <MathMarkdown content={m.stem} />
                        </div>

                        <div className="candidate-details">
                          <div>
                            <span className="detail-label">学生原答</span>
                            <MathMarkdown content={m.studentAnswer} />
                          </div>
                          <div>
                            <span className="detail-label">AI 初判错因</span>
                            <MathMarkdown content={m.errorReason} />
                          </div>
                          <div>
                            <span className="detail-label">参考答案</span>
                            <MathMarkdown content={m.correctAnswer} />
                          </div>
                        </div>

                        {m.sourceImageDataUrl && (
                          <details className="mistake-details">
                            <summary>
                              <ImageIcon size={14} style={{ display: "inline", marginRight: 5 }} />
                              查看学生上传的原卷拍照
                            </summary>
                            <img
                              src={m.sourceImageDataUrl}
                              alt="学生拍照原图"
                              className="mistake-thumb"
                            />
                          </details>
                        )}

                        <div className="review-editor">
                          <div className="grid-2">
                            <label className="field">
                              <span>老师确认错因分类</span>
                              <select
                                value={draftErr}
                                onChange={(e) =>
                                  setErrorTypeDrafts((prev) => ({
                                    ...prev,
                                    [m.id]: e.target.value as ErrorType,
                                  }))
                                }
                              >
                                {ERROR_TYPES.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <label className="field">
                              <span>老师批注 / 讲解提醒（学生端可见）</span>
                              <input
                                value={draftNote}
                                onChange={(e) =>
                                  setNoteDrafts((prev) => ({ ...prev, [m.id]: e.target.value }))
                                }
                                placeholder="例如：这道题下次先画 v-t 草图再分段，别直接代公式。"
                              />
                            </label>
                          </div>

                          <div className="row-actions" style={{ justifyContent: "space-between" }}>
                            <button
                              type="button"
                              className="btn-secondary sm"
                              onClick={() => {
                                setTargetMistakeId(m.id);
                                setAssignMode("ai");
                                setTab("assign");
                              }}
                            >
                              <Sparkles size={15} />
                              针对此题派发变式练习
                            </button>

                            <div className="row-actions">
                              <button
                                type="button"
                                className="btn-secondary sm"
                                onClick={() => saveTeacherReview(m, "mastered")}
                              >
                                <CheckCircle2 size={15} />
                                确认已攻克
                              </button>
                              <button
                                type="button"
                                className="btn-primary sm"
                                onClick={() => saveTeacherReview(m)}
                              >
                                <Check size={15} />
                                保存批注并复核
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === "assign" && (
            <div className="stack-lg">
              <section className="panel stack-md">
                <div className="section-head">
                  <div>
                    <h2>靶向派发练习到学生端</h2>
                    <p className="meta-muted">
                      派发后的题目会带有「老师派发」徽章，立即出现在学生端的「AI 精准出题」列表顶部。
                    </p>
                  </div>
                  <div className="segmented">
                    <button
                      type="button"
                      className={assignMode === "ai" ? "active" : ""}
                      onClick={() => setAssignMode("ai")}
                    >
                      AI 变式派题
                    </button>
                    <button
                      type="button"
                      className={assignMode === "manual" ? "active" : ""}
                      onClick={() => setAssignMode("manual")}
                    >
                      手动录校内原题
                    </button>
                  </div>
                </div>

                {assignMode === "ai" ? (
                  <div className="stack-md">
                    <label className="field">
                      <span>选择学生错题作为命题靶点</span>
                      <select
                        value={targetMistakeId}
                        onChange={(e) => setTargetMistakeId(e.target.value)}
                      >
                        {data.mistakes.length === 0 ? (
                          <option value="">暂无学生错题</option>
                        ) : (
                          data.mistakes.map((m) => (
                            <option key={m.id} value={m.id}>
                              [{m.subject}] {m.topic}（{m.errorType} · {STATUS_LABEL[m.status]}）
                            </option>
                          ))
                        )}
                      </select>
                    </label>

                    <div className="practice-config-row">
                      <div className="chip-group">
                        <span className="meta-muted">难度：</span>
                        {DIFFICULTIES.map((d) => (
                          <button
                            key={d}
                            type="button"
                            className={`chip ${aiDifficulty === d ? "active" : ""}`}
                            onClick={() => setAiDifficulty(d)}
                          >
                            {d}
                          </button>
                        ))}
                      </div>

                      <div className="chip-group">
                        <span className="meta-muted">题数：</span>
                        {[1, 2, 3].map((n) => (
                          <button
                            key={n}
                            type="button"
                            className={`chip soft ${aiCount === n ? "active" : ""}`}
                            onClick={() => setAiCount(n)}
                          >
                            {n} 题
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        className="btn-primary"
                        disabled={assigning || data.mistakes.length === 0}
                        onClick={handleAiAssign}
                      >
                        {assigning ? (
                          <LoaderCircle size={16} className="spin" />
                        ) : (
                          <Send size={16} />
                        )}
                        {assigning ? "正在生成并派发…" : "生成并派发给学生"}
                      </button>
                    </div>

                    {assignError && <div className="alert error">{assignError}</div>}
                  </div>
                ) : (
                  <form className="stack-md" onSubmit={handleManualAssign}>
                    <div className="grid-2">
                      <label className="field">
                        <span>学科</span>
                        <select
                          value={mSubject}
                          onChange={(e) => setMSubject(e.target.value as Subject)}
                        >
                          {SUBJECTS.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        <span>核心知识点</span>
                        <input
                          required
                          value={mTopic}
                          onChange={(e) => setMTopic(e.target.value)}
                          placeholder="例如：斜面静摩擦力分类讨论"
                        />
                      </label>
                    </div>

                    <label className="field">
                      <span>完整题干（支持 $LaTeX$ 公式）</span>
                      <textarea
                        required
                        rows={4}
                        value={mStem}
                        onChange={(e) => setMStem(e.target.value)}
                        placeholder="输入校内原卷题干"
                      />
                    </label>

                    <div className="grid-2">
                      <label className="field">
                        <span>参考答案</span>
                        <input
                          required
                          value={mAnswer}
                          onChange={(e) => setMAnswer(e.target.value)}
                          placeholder="标准答案"
                        />
                      </label>
                      <label className="field">
                        <span>解析与得分点（选填）</span>
                        <input
                          value={mExplanation}
                          onChange={(e) => setMExplanation(e.target.value)}
                          placeholder="关键步骤说明"
                        />
                      </label>
                    </div>

                    <div className="grid-2">
                      <label className="field">
                        <span>第 1 步提示（选填）</span>
                        <input
                          value={mHint1}
                          onChange={(e) => setMHint1(e.target.value)}
                          placeholder="定向提示，不直接给答案"
                        />
                      </label>
                      <label className="field">
                        <span>第 2 步提示（选填）</span>
                        <input
                          value={mHint2}
                          onChange={(e) => setMHint2(e.target.value)}
                          placeholder="解题方法或核心公式"
                        />
                      </label>
                    </div>

                    <div>
                      <button type="submit" className="btn-primary">
                        <Plus size={16} />
                        布置到学生端
                      </button>
                    </div>
                  </form>
                )}
              </section>

              <section className="panel stack-md">
                <div className="section-head">
                  <h2>已派发专项练习追踪（共 {teacherAssignedPractices.length} 题）</h2>
                  <Link href="/" className="btn-ghost sm">
                    去学生端预览效果
                  </Link>
                </div>

                {teacherAssignedPractices.length === 0 ? (
                  <p className="meta-muted">
                    还没有老师派发的练习题。在上方点「生成并派发给学生」或手动录入一道校内题即可开始。
                  </p>
                ) : (
                  <div className="stack-md">
                    {teacherAssignedPractices.map((q) => (
                      <article key={q.id} className="candidate-card">
                        <div className="mistake-head">
                          <div className="tag-group">
                            <span className="badge brand">{q.subject}</span>
                            <span className="badge">{q.topic}</span>
                            <span className="badge warn">老师派发</span>
                          </div>
                          <span
                            className={`badge ${
                              q.isCorrect === true
                                ? "ok"
                                : q.isCorrect === false
                                  ? "danger"
                                  : "neutral"
                            }`}
                          >
                            {!q.gradedAt
                              ? "学生待作答"
                              : q.isCorrect === true
                                ? "已批改 · 正确"
                                : "已批改 · 需订正"}
                          </span>
                        </div>
                        <div className="rendered-stem">
                          <MathMarkdown content={q.stem} />
                        </div>
                        {q.userAnswer && (
                          <div className="mistake-reason-strip">
                            <strong>学生提交：</strong>
                            <span>{q.userAnswer}</span>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </main>

        <nav className="mobile-tabbar" aria-label="教师端移动导航">
          {TEACHER_NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              className={tab === item.id ? "active" : ""}
              onClick={() => setTab(item.id)}
            >
              <item.icon size={20} />
              <span>{item.shortLabel}</span>
            </button>
          ))}
        </nav>
      </div>

      {showSettings && (
        <SettingsModal
          settings={data.settings}
          hasServerKey={hasServerKey}
          onSave={(nextSettings) => {
            updateData((prev) => ({ ...prev, settings: nextSettings }));
            setToast("DeepSeek 配置已保存。");
          }}
          onExport={() => {
            const json = exportWorkspaceJson(data);
            const blob = new Blob([json], { type: "application/json;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `ai-study-teacher-export-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
            setToast("已导出学情数据 JSON（不含 API Key）。");
          }}
          onImport={(raw) => {
            try {
              const imported = parseImportedWorkspace(raw, data.settings || DEFAULT_SETTINGS);
              setData(imported);
              void saveWorkspace(imported);
              setTargetMistakeId(imported.mistakes[0]?.id || "");
              setShowSettings(false);
              setToast(`已导入 ${imported.mistakes.length} 道错题记录。`);
            } catch (e) {
              setToast(e instanceof Error ? e.message : "导入失败");
            }
          }}
          onReset={() => {
            void resetWorkspace().then((fresh) => {
              setData(fresh);
              setTargetMistakeId(fresh.mistakes[0]?.id || "");
              setShowSettings(false);
              setToast("已重置为初始脱敏示例数据。");
            });
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {toast && (
        <div role="status" className="toast">
          <Check size={16} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
