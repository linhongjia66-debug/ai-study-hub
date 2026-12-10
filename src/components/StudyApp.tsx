"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BookMarked,
  Camera,
  Check,
  GraduationCap,
  Link2,
  MessageCircle,
  Settings,
  Sparkles,
  UserCheck,
  UserCircle2,
} from "lucide-react";
import {
  exportWorkspaceJson,
  loadWorkspace,
  parseImportedWorkspace,
  resetWorkspace,
  saveWorkspace,
} from "@/lib/storage";
import { AuthGateModal } from "./AuthGateModal";
import { MistakeBook } from "./MistakeBook";
import { PracticeStudio } from "./PracticeStudio";
import { ScanWorkspace } from "./ScanWorkspace";
import { SettingsModal } from "./SettingsModal";
import { SystemMenuSheet } from "./SystemMenuSheet";
import { ThemeToggle } from "./ThemeToggle";
import { TutorChat } from "./TutorChat";
import { readStoredTheme } from "@/lib/theme";
import {
  DEFAULT_SETTINGS,
  type AuthUser,
  type BoundPeer,
  type ChatThread,
  type GeneratedQuestion,
  type MainTab,
  type MistakeItem,
  type MistakeStatus,
  type ScanHistoryItem,
  type ScannedCandidate,
  type StudyWorkspaceData,
  type TutorMode,
} from "@/types/study";

const MODULE_ONE_ITEMS: { id: MainTab; label: string; shortLabel: string; icon: typeof Camera }[] = [
  { id: "scan", label: "拍题搜题", shortLabel: "搜题", icon: Camera },
];

const MODULE_TWO_ITEMS: { id: MainTab; label: string; shortLabel: string; icon: typeof Camera }[] = [
  { id: "mistakes", label: "自动错题本", shortLabel: "错题本", icon: BookMarked },
  { id: "practice", label: "AI 精准出题", shortLabel: "AI出题", icon: Sparkles },
  { id: "chat", label: "DeepSeek 问答", shortLabel: "问答", icon: MessageCircle },
];

const ALL_NAV_ITEMS = [...MODULE_ONE_ITEMS, ...MODULE_TWO_ITEMS];

export function StudyApp() {
  const [data, setData] = useState<StudyWorkspaceData | null>(null);
  const [tab, setTab] = useState<MainTab>("scan");
  const [activeThreadId, setActiveThreadId] = useState("");
  const [preselectMistakeId, setPreselectMistakeId] = useState<string | undefined>();
  const [showSettings, setShowSettings] = useState(false);
  const [hasServerKey, setHasServerKey] = useState(false);
  const [toast, setToast] = useState("");

  // 学生端账号认证与师生绑定态
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [peers, setPeers] = useState<BoundPeer[]>([]);
  const [storageDriver, setStorageDriver] = useState("local-file");
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showSystemMenu, setShowSystemMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [syncState, setSyncState] = useState<"local" | "syncing" | "synced">("local");
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = readStoredTheme();
    let active = true;
    async function bootstrap() {
      const localWs = await loadWorkspace();
      if (!active) return;

      try {
        const meRes = await fetch("/api/auth/me");
        const meJson = (await meRes.json()) as {
          user?: AuthUser | null;
          peers?: BoundPeer[];
          storageDriver?: string;
        };
        if (active && meJson.storageDriver) setStorageDriver(meJson.storageDriver);
        if (active && meJson.user && meJson.user.role === "student") {
          setAuthUser(meJson.user);
          setPeers(meJson.peers || []);
          const wsRes = await fetch("/api/workspace");
          if (wsRes.ok) {
            const wsJson = (await wsRes.json()) as { workspace?: StudyWorkspaceData };
            if (active && wsJson.workspace) {
              const merged: StudyWorkspaceData = {
                ...wsJson.workspace,
                settings: localWs.settings,
              };
              setData(merged);
              setActiveThreadId(merged.threads[0]?.id || "");
              setSyncState("synced");
              return;
            }
          }
        }
      } catch {
        // 探测登录态失败时平滑回退本地模式
      }

      if (active) {
        setData(localWs);
        setActiveThreadId(localWs.threads[0]?.id || "");
      }
    }

    void bootstrap();

    fetch("/api/ai/test")
      .then((r) => r.json() as Promise<{ serverKeyConfigured?: boolean }>)
      .then((info) => {
        if (active && info.serverKeyConfigured) setHasServerKey(true);
      })
      .catch(() => {});

    return () => {
      active = false;
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  function scheduleCloudSync(nextData: StudyWorkspaceData, currentUser: AuthUser | null) {
    if (!currentUser || currentUser.role !== "student") return;
    setSyncState("syncing");
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch("/api/workspace", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mistakes: nextData.mistakes,
            practices: nextData.practices,
            threads: nextData.threads,
            scanHistory: nextData.scanHistory || [],
            settings: { ...nextData.settings, apiKey: "" },
          }),
        });
        setSyncState(res.ok ? "synced" : "local");
      } catch {
        setSyncState("local");
      }
    }, 350);
  }

  function updateData(updater: (prev: StudyWorkspaceData) => StudyWorkspaceData) {
    setData((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      void saveWorkspace(next);
      scheduleCloudSync(next, authUser);
      return next;
    });
  }

  async function handleStudentAuthSuccess(user: AuthUser, nextPeers: BoundPeer[]) {
    setAuthUser(user);
    setPeers(nextPeers);
    setShowAuthModal(false);
    try {
      const wsRes = await fetch("/api/workspace");
      if (wsRes.ok && data) {
        const wsJson = (await wsRes.json()) as { workspace?: StudyWorkspaceData };
        if (wsJson.workspace) {
          const merged: StudyWorkspaceData = {
            ...wsJson.workspace,
            settings: data.settings,
          };
          setData(merged);
          setActiveThreadId(merged.threads[0]?.id || "");
          void saveWorkspace(merged);
          setSyncState("synced");
        }
      }
    } catch {
      // ignore
    }
  }

  function openTutorWithContext({
    title,
    mode,
    linkedMistakeId,
    openingUserContent,
    openingImage,
    introText,
  }: {
    title: string;
    mode: TutorMode;
    linkedMistakeId?: string;
    openingUserContent?: string;
    openingImage?: string;
    introText: string;
  }) {
    const newId = `thread-${Date.now()}`;
    const nowIso = new Date().toISOString();
    const newThread: ChatThread = {
      id: newId,
      title: title.slice(0, 26),
      mode,
      linkedMistakeId,
      updatedAt: nowIso,
      messages: [
        ...(openingUserContent
          ? [
              {
                id: `u-init-${Date.now()}`,
                role: "user" as const,
                content: openingUserContent,
                mode,
                imageDataUrl: openingImage,
                createdAt: nowIso,
              },
            ]
          : []),
        {
          id: `a-init-${Date.now() + 1}`,
          role: "assistant" as const,
          mode,
          content: introText,
          createdAt: nowIso,
        },
      ],
    };

    updateData((prev) => ({
      ...prev,
      threads: [newThread, ...prev.threads],
    }));
    setActiveThreadId(newId);
    setTab("chat");
  }

  if (!data) {
    return (
      <div className="loading-screen">
        <GraduationCap size={32} />
        <p>正在加载学习工作台…</p>
      </div>
    );
  }

  const isLiveAi = !!data.settings.apiKey.trim() || hasServerKey;
  const unmasteredCount = data.mistakes.filter((m) => m.status !== "mastered").length;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <GraduationCap size={22} />
          </div>
          <div>
            <strong>高中 AI 错题学习台</strong>
            <span>拍搜解疑 · 个性化深度学习</span>
          </div>
        </div>

        <nav className="side-nav" aria-label="主导航">
          <div className="nav-group-label">模块一 · 日常拍搜</div>
          {MODULE_ONE_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-btn ${tab === item.id ? "active" : ""}`}
              onClick={() => setTab(item.id)}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
            </button>
          ))}

          <div className="nav-group-label" style={{ marginTop: 10 }}>
            模块二 · 个性化攻克
          </div>
          {MODULE_TWO_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-btn ${tab === item.id ? "active" : ""}`}
              onClick={() => setTab(item.id)}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
              {item.id === "mistakes" && unmasteredCount > 0 && (
                <span className="nav-badge">{unmasteredCount}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="role-link-btn"
            onClick={() => setShowAuthModal(true)}
          >
            <UserCircle2 size={16} />
            <span>
              {authUser
                ? `${authUser.displayName}（${peers.length} 位老师）`
                : "学生登录 / 绑定老师"}
            </span>
            <Link2 size={15} />
          </button>

          <Link href="/teacher" className="role-link-btn">
            <UserCheck size={16} />
            <span>教师工作台</span>
            <ArrowUpRight size={15} />
          </Link>

          <button
            type="button"
            className="key-status-btn"
            onClick={() => setShowSettings(true)}
          >
            <span className={`status-dot ${isLiveAi ? "live" : ""}`} />
            <div>
              <strong>{isLiveAi ? "DeepSeek 已接入" : "演示模式（未填 Key）"}</strong>
              <span>{isLiveAi ? data.settings.chatModel : "点击填入 API Key"}</span>
            </div>
            <Settings size={16} />
          </button>
        </div>
      </aside>

      <div className="main-col">
        <header className={`topbar ${scrolled || tab === "chat" ? "scrolled" : ""}`}>
          <div className="topbar-title-wrap">
            <span className="topbar-nav-title">
              {ALL_NAV_ITEMS.find((n) => n.id === tab)?.label}
            </span>
          </div>
          <div className="topbar-right">
            <div className="hide-xs">
              <ThemeToggle />
            </div>
            <button
              type="button"
              className="ios-circle-btn"
              title="账户、6 位邀请码与系统选单"
              aria-label="打开账户与系统选单"
              onClick={() => setShowSystemMenu(true)}
            >
              {authUser ? (
                <span style={{ fontSize: 14, fontWeight: 700 }}>
                  {authUser.displayName.slice(0, 1).toUpperCase()}
                </span>
              ) : (
                <UserCircle2 size={19} />
              )}
              {(authUser || isLiveAi) && <span className="ios-circle-dot" aria-hidden="true" />}
            </button>
          </div>
        </header>

        <main className="main-content">
          {/* 拍题搜题页采用隐藏保活，切去错题本或问答页再切回来时不会丢失当前照片与解析 */}
          <div style={{ display: tab === "scan" ? "block" : "none" }}>
            <ScanWorkspace
              settings={data.settings}
              hasServerKey={hasServerKey}
              scanHistory={data.scanHistory || []}
              onRecordScanHistory={(entries: ScanHistoryItem[]) => {
                if (entries.length === 0) return;
                updateData((prev) => {
                  const existing = prev.scanHistory || [];
                  const incomingStems = new Set(entries.map((e) => e.stem.trim()));
                  const dedupedOld = existing.filter((e) => !incomingStems.has(e.stem.trim()));
                  return {
                    ...prev,
                    scanHistory: [...entries, ...dedupedOld].slice(0, 60),
                  };
                });
              }}
              onDeleteScanHistory={(id: string) => {
                updateData((prev) => ({
                  ...prev,
                  scanHistory: (prev.scanHistory || []).filter((h) => h.id !== id),
                }));
              }}
              onMarkScanHistorySaved={(id: string) => {
                updateData((prev) => ({
                  ...prev,
                  scanHistory: (prev.scanHistory || []).map((h) =>
                    h.id === id ? { ...h, savedToMistake: true } : h
                  ),
                }));
              }}
              onSaveMistakes={(items) => {
                updateData((prev) => ({
                  ...prev,
                  mistakes: [...items, ...prev.mistakes],
                }));
                setToast(
                  `已将 ${items.length} 道错题收录进错题本${
                    authUser ? "并实时同步给绑定老师" : ""
                  }！`
                );
              }}
              onAskCandidate={(candidate: ScannedCandidate, mode: TutorMode, img?: string) => {
                openTutorWithContext({
                  title: `${candidate.subject} · ${candidate.topic}`,
                  mode,
                  openingUserContent: `题目：${candidate.stem}\n我的原答：${candidate.studentAnswer}`,
                  openingImage: img,
                  introText:
                    mode === "step_by_step"
                      ? `已载入这道「${candidate.subject} · ${candidate.topic}」题目，现在处于 **一步一步教** 模式。\n\n先说说看，你当时写「${candidate.studentAnswer}」是怎么想的？或者直接点下方「给个起点提示」。`
                      : `已载入这道「${candidate.subject} · ${candidate.topic}」题目，当前处于 **一键解答** 模式。\n\n**参考答案**：${candidate.correctAnswer}\n\n**规范解析**：${candidate.analysis}\n\n如果某一步还不明白，直接继续追问我！`,
                });
              }}
              onNotify={setToast}
            />
          </div>

          {tab === "mistakes" && (
            <MistakeBook
              mistakes={data.mistakes}
              onAddManual={(item: MistakeItem) => {
                updateData((prev) => ({ ...prev, mistakes: [item, ...prev.mistakes] }));
                setToast("错题已保存到错题本。");
              }}
              onUpdateStatus={(id: string, status: MistakeStatus) => {
                updateData((prev) => ({
                  ...prev,
                  mistakes: prev.mistakes.map((m) =>
                    m.id === id ? { ...m, status, lastReviewedAt: new Date().toISOString() } : m
                  ),
                }));
              }}
              onDelete={(id: string) => {
                updateData((prev) => ({
                  ...prev,
                  mistakes: prev.mistakes.filter((m) => m.id !== id),
                }));
                setToast("已删除该错题。");
              }}
              onAskMistake={(m: MistakeItem, mode: TutorMode) => {
                openTutorWithContext({
                  title: `${m.subject} · ${m.topic}`,
                  mode,
                  linkedMistakeId: m.id,
                  introText:
                    mode === "step_by_step"
                      ? `已关联错题 **「${m.subject} · ${m.topic}」**（一步一步教模式）。\n\n你上次在这道题上的卡点是：${m.errorReason}\n\n现在我们重新来一遍：你觉得解这道题的第一步应该先抓哪个关键条件？`
                      : `已关联错题 **「${m.subject} · ${m.topic}」**（一键解答模式）。\n\n**参考答案**：${m.correctAnswer}\n\n**完整解析**：${m.analysis}\n\n**上次错因**：${m.errorReason}\n\n如果有不懂的步骤，直接发消息追问，或点右上角随时切回「一步一步教」。`,
                });
              }}
              onGenerateFromMistake={(m: MistakeItem) => {
                setPreselectMistakeId(m.id);
                setTab("practice");
                setToast(`已选中「${m.topic}」，可直接点「立即 AI 出题」。`);
              }}
            />
          )}

          {tab === "practice" && (
            <PracticeStudio
              mistakes={data.mistakes}
              practices={data.practices}
              preselectedMistakeId={preselectMistakeId}
              settings={data.settings}
              onClearPreselect={() => setPreselectMistakeId(undefined)}
              onAddPractices={(items: GeneratedQuestion[]) => {
                updateData((prev) => ({
                  ...prev,
                  practices: [...items, ...prev.practices],
                }));
              }}
              onUpdatePractice={(id, patch) => {
                updateData((prev) => ({
                  ...prev,
                  practices: prev.practices.map((p) => (p.id === id ? { ...p, ...patch } : p)),
                }));
              }}
              onRecordMistakePractice={(mistakeId, isCorrect) => {
                updateData((prev) => ({
                  ...prev,
                  mistakes: prev.mistakes.map((m) => {
                    if (m.id !== mistakeId) return m;
                    const practiceCount = m.practiceCount + 1;
                    const correctCount = m.correctCount + (isCorrect === true ? 1 : 0);
                    const nextStatus: MistakeStatus =
                      isCorrect === true && correctCount >= 2
                        ? "mastered"
                        : m.status === "unreviewed"
                          ? "practicing"
                          : m.status;
                    return {
                      ...m,
                      practiceCount,
                      correctCount,
                      status: nextStatus,
                      lastReviewedAt: new Date().toISOString(),
                    };
                  }),
                }));
              }}
              onSaveAsMistake={(q: GeneratedQuestion) => {
                const newMistake: MistakeItem = {
                  id: `m-from-p-${Date.now()}`,
                  subject: q.subject,
                  topic: q.topic,
                  stem: q.stem,
                  studentAnswer: q.userAnswer || "变式练习作答有误",
                  correctAnswer: q.referenceAnswer,
                  analysis: q.explanation,
                  errorType: "思路方法缺失",
                  errorReason: q.aiFeedback || "变式练习未独立做对",
                  sourceLabel: `AI 变式练习（${q.difficulty}）`,
                  status: "unreviewed",
                  practiceCount: 1,
                  correctCount: 0,
                  createdAt: new Date().toISOString(),
                };
                updateData((prev) => ({
                  ...prev,
                  mistakes: [newMistake, ...prev.mistakes],
                }));
                setToast("已将该变式题收录进错题本！");
              }}
              onAskQuestion={(q, mode) => {
                openTutorWithContext({
                  title: `变式题 · ${q.topic}`,
                  mode,
                  linkedMistakeId: q.fromMistakeId,
                  openingUserContent: `题目：${q.stem}${q.userAnswer ? `\n我的解答：${q.userAnswer}` : ""}`,
                  introText:
                    mode === "step_by_step"
                      ? `我们一起把这道变式题拆开来做！现在处于 **一步一步教** 模式。你可以告诉我你算到了哪一步，或直接点下方「给个起点提示」。`
                      : `已切到 **一键解答** 模式：\n\n**参考答案**：${q.referenceAnswer}\n\n**完整解析**：${q.explanation}`,
                });
              }}
              onNotify={setToast}
            />
          )}

          {tab === "chat" && (
            <TutorChat
              threads={data.threads}
              activeThreadId={activeThreadId}
              mistakes={data.mistakes}
              settings={data.settings}
              hasServerKey={hasServerKey}
              onSelectThread={setActiveThreadId}
              onCreateThread={(mode) => {
                const id = `thread-${Date.now()}`;
                const fresh: ChatThread = {
                  id,
                  title: "新对话",
                  mode,
                  updatedAt: new Date().toISOString(),
                  messages: [
                    {
                      id: `a-new-${Date.now()}`,
                      role: "assistant",
                      mode,
                      content:
                        mode === "step_by_step"
                          ? "新会话已就绪（当前为 **一步一步教** 模式）。发文字题目或直接粘贴题目截图，我会一步步带你把思路理顺！"
                          : "新会话已就绪（当前为 **一键解答** 模式）。发文字题目或粘贴截图，我直接给你规范分步解析、公式推导与理科原理示意图。",
                      createdAt: new Date().toISOString(),
                    },
                  ],
                };
                updateData((prev) => ({ ...prev, threads: [fresh, ...prev.threads] }));
                setActiveThreadId(id);
              }}
              onDeleteThread={(id) => {
                updateData((prev) => {
                  const rest = prev.threads.filter((t) => t.id !== id);
                  if (activeThreadId === id) setActiveThreadId(rest[0]?.id || "");
                  return { ...prev, threads: rest };
                });
              }}
              onUpdateThread={(id, updater) => {
                updateData((prev) => ({
                  ...prev,
                  threads: prev.threads.map((t) => (t.id === id ? updater(t) : t)),
                }));
              }}
              onSaveMsgToMistake={(questionText, answerText, img) => {
                const item: MistakeItem = {
                  id: `m-chat-${Date.now()}`,
                  subject: "物理",
                  topic: "问答收录错题",
                  stem: questionText,
                  studentAnswer: "来自 DeepSeek 问答讨论",
                  correctAnswer: "见下方解析摘要",
                  analysis: answerText,
                  errorType: "思路方法缺失",
                  errorReason: "问答中主动收藏待巩固",
                  sourceLabel: "DeepSeek 问答收录",
                  sourceImageDataUrl: img,
                  status: "unreviewed",
                  practiceCount: 0,
                  correctCount: 0,
                  createdAt: new Date().toISOString(),
                };
                updateData((prev) => ({ ...prev, mistakes: [item, ...prev.mistakes] }));
              }}
              onGenerateFromChat={(topicHint, stemText) => {
                const tempItem: MistakeItem = {
                  id: `m-tmp-${Date.now()}`,
                  subject: "物理",
                  topic: topicHint,
                  stem: stemText,
                  studentAnswer: "问答关联题目",
                  correctAnswer: "待核对",
                  analysis: "",
                  errorType: "思路方法缺失",
                  errorReason: "问答巩固练习",
                  sourceLabel: "DeepSeek 问答",
                  status: "practicing",
                  practiceCount: 0,
                  correctCount: 0,
                  createdAt: new Date().toISOString(),
                };
                updateData((prev) => ({ ...prev, mistakes: [tempItem, ...prev.mistakes] }));
                setPreselectMistakeId(tempItem.id);
                setTab("practice");
                setToast("已带入 AI 出题工作台，点击「立即 AI 出题」即可生成变式题！");
              }}
              onNotify={setToast}
            />
          )}
        </main>

        <nav className="mobile-tabbar" aria-label="移动底部导航">
          {ALL_NAV_ITEMS.map((item) => (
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

      {showSystemMenu && (
        <SystemMenuSheet
          role="student"
          user={authUser}
          peers={peers}
          storageDriver={storageDriver}
          isLiveAi={isLiveAi}
          modelName={data.settings.chatModel}
          syncState={syncState}
          onOpenAuth={() => setShowAuthModal(true)}
          onOpenSettings={() => setShowSettings(true)}
          onClose={() => setShowSystemMenu(false)}
          onNotify={setToast}
        />
      )}

      {showAuthModal && (
        <AuthGateModal
          role="student"
          user={authUser}
          peers={peers}
          storageDriver={storageDriver}
          allowGuestMode
          onAuthSuccess={(u, p) => void handleStudentAuthSuccess(u, p)}
          onPeersUpdated={setPeers}
          onInviteCodeRefreshed={(code) =>
            setAuthUser((prev) => (prev ? { ...prev, inviteCode: code } : prev))
          }
          onLogout={() => {
            setAuthUser(null);
            setPeers([]);
            setSyncState("local");
            setShowAuthModal(false);
            setToast("已退出账号，切换回本地体验模式。");
          }}
          onClose={() => setShowAuthModal(false)}
          onNotify={setToast}
        />
      )}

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
            a.download = `ai-study-backup-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
            setToast("已导出学习数据备份 JSON（不含 API Key）。");
          }}
          onImport={(raw) => {
            try {
              const imported = parseImportedWorkspace(raw, data.settings || DEFAULT_SETTINGS);
              setData(imported);
              void saveWorkspace(imported);
              scheduleCloudSync(imported, authUser);
              setActiveThreadId(imported.threads[0]?.id || "");
              setShowSettings(false);
              setToast(`备份已恢复，共载入 ${imported.mistakes.length} 道错题。`);
            } catch (e) {
              setToast(e instanceof Error ? e.message : "导入失败");
            }
          }}
          onReset={() => {
            void resetWorkspace().then((fresh) => {
              setData(fresh);
              scheduleCloudSync(fresh, authUser);
              setActiveThreadId(fresh.threads[0]?.id || "");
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
