"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  BookMarked,
  Bot,
  Camera,
  Check,
  FileSpreadsheet,
  Flame,
  GraduationCap,
  Heart,
  HeartHandshake,
  Home,
  MessageCircle,
  PanelLeft,
  Search,
  Sparkles,
  SquarePen,
  Target,
  UserCheck,
  X,
} from "lucide-react";
import { latexToReadablePreview } from "@/lib/math-markdown";
import { buildLocalStudentProfile } from "@/lib/paper-assembler";
import {
  applyReviewRating,
  buildTodayQueue,
  recordStudyActivityDate,
  withInitialReviewSchedule,
} from "@/lib/review-scheduler";
import {
  exportWorkspaceJson,
  loadWorkspace,
  parseImportedWorkspace,
  resetWorkspace,
  saveWorkspace,
} from "@/lib/storage";
import { AuthGateModal } from "./AuthGateModal";
import { EnglishAgentWorkspace } from "./EnglishAgentWorkspace";
import { HomeLaunchpad } from "./HomeLaunchpad";
import { MistakeBook } from "./MistakeBook";
import { PaperAnalyzer } from "./PaperAnalyzer";
import { PracticeStudio } from "./PracticeStudio";
import { ScanWorkspace } from "./ScanWorkspace";
import { SettingsModal } from "./SettingsModal";
import { StudentProfileHub } from "./StudentProfileHub";
import { SystemMenuSheet } from "./SystemMenuSheet";
import { ThemeToggle } from "./ThemeToggle";
import { TodayReviewFlow } from "./TodayReviewFlow";
import { TutorChat } from "./TutorChat";
import { readStoredTheme } from "@/lib/theme";
import {
  DEFAULT_SETTINGS,
  type AssembledPaper,
  type AuthUser,
  type BoundPeer,
  type ChatThread,
  type EnglishAgentMessage,
  type EnglishErrorMemoryItem,
  type EnglishGradeTrack,
  type EssayReviewRecord,
  type GeneratedQuestion,
  type MainTab,
  type MistakeItem,
  type MistakeStatus,
  type PaperAnalysisRecord,
  type PenConvention,
  type ReviewSelfRating,
  type ScanHistoryItem,
  type ScannedCandidate,
  type StudentProfile,
  type StudyWorkspaceData,
  type Subject,
  type TutorMode,
} from "@/types/study";

// 模块级单飞缓存，避免 React StrictMode 双挂载或短时重挂载导致 /api/ai/test 与 /api/auth/me 重复请求
let aiTestProbePromise: Promise<{ serverKeyConfigured?: boolean }> | null = null;
function probeServerAiStatus(): Promise<{ serverKeyConfigured?: boolean }> {
  if (!aiTestProbePromise) {
    aiTestProbePromise = fetch("/api/ai/test")
      .then((r) => r.json() as Promise<{ serverKeyConfigured?: boolean }>)
      .catch(() => {
        aiTestProbePromise = null;
        return {};
      });
  }
  return aiTestProbePromise;
}

let authMeInFlight: {
  ts: number;
  promise: Promise<{
    user?: AuthUser | null;
    peers?: BoundPeer[];
    storageDriver?: string;
  }>;
} | null = null;

function fetchAuthMeDeduped() {
  const now = Date.now();
  if (authMeInFlight && now - authMeInFlight.ts < 800) {
    return authMeInFlight.promise;
  }
  const promise = fetch("/api/auth/me")
    .then(
      (r) =>
        r.json() as Promise<{
          user?: AuthUser | null;
          peers?: BoundPeer[];
          storageDriver?: string;
        }>
    )
    .finally(() => {
      setTimeout(() => {
        if (authMeInFlight?.promise === promise) {
          authMeInFlight = null;
        }
      }, 400);
    });
  authMeInFlight = { ts: now, promise };
  return promise;
}

function formatAvatarText(displayName?: string): string {
  const name = (displayName || "").trim();
  if (!name) return "学";
  // 纯数字账号（如手机号或学号 123456）取后两位，避免只显示一个孤零零的 "1"
  if (/^\d+$/.test(name)) {
    return name.length <= 2 ? name : name.slice(-2);
  }
  // 含中文优先取第一个汉字
  const zhMatch = name.match(/[\u4e00-\u9fa5]/);
  if (zhMatch) return zhMatch[0];
  // 英文/字母账号取前两个字母大写
  const letters = name.replace(/[^a-zA-Z0-9]/g, "");
  return (letters.slice(0, 2) || name.slice(0, 1)).toUpperCase();
}

export function StudyApp() {
  const router = useRouter();
  const [data, setData] = useState<StudyWorkspaceData | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [tab, setTab] = useState<MainTab>("home");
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
  const [showTodayFlow, setShowTodayFlow] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [desktopRailCollapsed, setDesktopRailCollapsed] = useState(false);
  const [showDrawerSearch, setShowDrawerSearch] = useState(false);
  const [drawerQuery, setDrawerQuery] = useState("");
  const [selectedMistakeIdFromDrawer, setSelectedMistakeIdFromDrawer] = useState<string | undefined>();
  const [pendingAutoPrompt, setPendingAutoPrompt] = useState<{
    id: number;
    text: string;
    mode: TutorMode;
    imageDataUrl?: string;
  } | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [syncState, setSyncState] = useState<"local" | "syncing" | "synced">("local");
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lockViewport = mobileDrawerOpen;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const html = document.documentElement;
    const body = document.body;
    const vv = window.visualViewport;
    const timers: number[] = [];

    const syncViewport = () => {
      if (vv) {
        const h = Math.round(vv.height);
        const top = Math.max(0, Math.round(vv.offsetTop));
        html.style.setProperty("--app-vvh", `${h}px`);
        html.style.setProperty("--app-vvt", `${top}px`);
        const isKb = window.innerHeight - vv.height > 110;
        setKeyboardOpen(isKb);
        if (lockViewport && window.scrollY !== 0) {
          window.scrollTo(0, 0);
        }
      } else {
        html.style.setProperty("--app-vvh", `${window.innerHeight}px`);
        html.style.setProperty("--app-vvt", "0px");
        setKeyboardOpen(false);
      }
    };

    const scheduleBurstSync = () => {
      syncViewport();
      [60, 180, 360].forEach((ms) => {
        const id = window.setTimeout(syncViewport, ms);
        timers.push(id);
      });
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!lockViewport) return;
      // 仅允许侧边抽屉内部列表滚动，其余空态区域完全锁死防 Safari 橡皮筋晃动
      const target = e.target as HTMLElement | null;
      if (target?.closest(".gpt-sidebar-scroll")) return;
      e.preventDefault();
    };

    if (lockViewport) {
      html.classList.add("gpt-body-locked");
      body.classList.add("gpt-body-locked");
      window.scrollTo(0, 0);
      setScrolled(false);
    } else {
      html.classList.remove("gpt-body-locked");
      body.classList.remove("gpt-body-locked");
    }

    syncViewport();
    vv?.addEventListener("resize", syncViewport);
    vv?.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", syncViewport);
    window.addEventListener("studyhub-viewport-sync", scheduleBurstSync);
    document.addEventListener("touchmove", onTouchMove, { passive: false });

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      vv?.removeEventListener("resize", syncViewport);
      vv?.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", syncViewport);
      window.removeEventListener("studyhub-viewport-sync", scheduleBurstSync);
      document.removeEventListener("touchmove", onTouchMove);
      html.classList.remove("gpt-body-locked");
      body.classList.remove("gpt-body-locked");
    };
  }, [lockViewport]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // 跨模块切换时自动将页面滚回顶部，避免切进错题本/出题页时顶部搜索栏被滚出视口
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    setScrolled(false);
  }, [tab]);

  // 支持通过 /student?tab=... 直达指定模块（默认进入拍题/问 AI 启动台）
  useEffect(() => {
    if (typeof window === "undefined") return;
    const raw = new URLSearchParams(window.location.search).get("tab");
    const allowed: MainTab[] = [
      "home",
      "mistakes",
      "scan",
      "paper",
      "practice",
      "profile",
      "chat",
      "english",
    ];
    if (raw && allowed.includes(raw as MainTab)) {
      setTab(raw as MainTab);
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = readStoredTheme();
    let active = true;
    async function bootstrap() {
      const localWs = await loadWorkspace();
      if (!active) return;

      try {
        const meJson = await fetchAuthMeDeduped();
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
              setAuthChecked(true);
              return;
            }
          }
          if (active) {
            setData(localWs);
            setActiveThreadId(localWs.threads[0]?.id || "");
            setAuthChecked(true);
          }
          return;
        }
      } catch {
        // 探测失败按未验证处理，统一回到门户验证页
      }

      if (active) {
        setAuthChecked(true);
        router.replace("/?client=student");
      }
    }

    void bootstrap();

    void probeServerAiStatus().then((info) => {
      if (active && info.serverKeyConfigured) setHasServerKey(true);
    });

    return () => {
      active = false;
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [router]);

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
            studyActivityDates: nextData.studyActivityDates || [],
            parentMessages: nextData.parentMessages || [],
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

  function handleQuickAskFromLaunchpad({
    text,
    mode,
    imageDataUrl,
  }: {
    text: string;
    mode: TutorMode;
    imageDataUrl?: string;
  }) {
    const newId = `thread-${Date.now()}`;
    const nowIso = new Date().toISOString();
    const fresh: ChatThread = {
      id: newId,
      title: (latexToReadablePreview(text) || "拍照提问").slice(0, 26) || "新对话",
      mode,
      updatedAt: nowIso,
      messages: [
        {
          id: `a-launch-${Date.now()}`,
          role: "assistant",
          mode,
          content:
            mode === "step_by_step"
              ? "已进入 **一步一步教** 模式，正在为你拆解这道题…"
              : "已进入 **一键解答** 模式，正在为你生成规范解析…",
          createdAt: nowIso,
        },
      ],
    };
    updateData((prev) => ({
      ...prev,
      threads: [fresh, ...prev.threads],
    }));
    setActiveThreadId(newId);
    setPendingAutoPrompt({
      id: Date.now(),
      text: text || "请帮我解析这张题目图片，并指出易错点。",
      mode,
      imageDataUrl,
    });
    setTab("chat");
  }

  const todayQueue = useMemo(() => {
    if (!data) return null;
    return buildTodayQueue(data);
  }, [data]);

  function handleMarkTeacherNoteRead(mistakeId: string) {
    const nowIso = new Date().toISOString();
    updateData((prev) => ({
      ...prev,
      mistakes: prev.mistakes.map((m) =>
        m.id === mistakeId ? { ...m, teacherNoteReadAt: nowIso } : m
      ),
      studyActivityDates: recordStudyActivityDate(prev.studyActivityDates),
    }));
    setToast("已向老师发送「我看懂了」回执。");
  }

  function handleRateMistake(mistakeId: string, rating: ReviewSelfRating): string {
    let summary = "已更新复习排程。";
    const now = new Date();
    updateData((prev) => ({
      ...prev,
      mistakes: prev.mistakes.map((m) => {
        if (m.id !== mistakeId) return m;
        const res = applyReviewRating(m, rating, now);
        summary = res.nextSummary;
        return res.updated;
      }),
      studyActivityDates: recordStudyActivityDate(prev.studyActivityDates, now),
    }));
    return summary;
  }

  function handleSelfCheckPractice(q: GeneratedQuestion, isCorrect: boolean) {
    const now = new Date();
    const nowIso = now.toISOString();
    updateData((prev) => ({
      ...prev,
      practices: prev.practices.map((p) =>
        p.id === q.id
          ? {
              ...p,
              userAnswer: p.userAnswer || "（纸上完成 · 对照答案自评）",
              answerMode: "self_check",
              isCorrect,
              aiFeedback: isCorrect
                ? "已在今日攻克流中自评「独立做对」，同步累计掌握进度。"
                : "已自评「需订正」，建议稍后结合解析巩固或收进错题本。",
              gradedAt: nowIso,
            }
          : p
      ),
      mistakes: q.fromMistakeId
        ? prev.mistakes.map((m) => {
            if (m.id !== q.fromMistakeId) return m;
            const practiceCount = m.practiceCount + 1;
            const correctCount = m.correctCount + (isCorrect ? 1 : 0);
            const nextStatus: MistakeStatus =
              isCorrect && correctCount >= 2
                ? "mastered"
                : m.status === "unreviewed"
                  ? "practicing"
                  : m.status;
            return {
              ...m,
              practiceCount,
              correctCount,
              status: nextStatus,
              lastReviewedAt: nowIso,
            };
          })
        : prev.mistakes,
      studyActivityDates: recordStudyActivityDate(prev.studyActivityDates, now),
    }));
  }

  function handleMarkParentMessageRead(msgId: string) {
    const nowIso = new Date().toISOString();
    updateData((prev) => ({
      ...prev,
      parentMessages: (prev.parentMessages || []).map((m) =>
        m.id === msgId ? { ...m, readAt: nowIso } : m
      ),
    }));
  }

  if (!authChecked || !authUser || !data || !todayQueue) {
    return (
      <div className="loading-screen">
        <GraduationCap size={32} />
        <p>{authChecked && !authUser ? "正在前往受邀验证入口…" : "正在验证学生身份…"}</p>
      </div>
    );
  }

  const isLiveAi = !!data.settings.apiKey.trim() || hasServerKey;
  const dueMistakeCount = todayQueue.totalDueMistakes;

  const qLower = drawerQuery.trim().toLowerCase();
  const pinnedMistakes = data.mistakes
    .filter((m) => {
      const isHighlight =
        (Boolean(m.teacherNote) && !m.teacherNoteReadAt) ||
        todayQueue.dueMistakes.some((d) => d.id === m.id);
      if (!isHighlight) return false;
      if (!qLower) return true;
      return (
        m.topic.toLowerCase().includes(qLower) ||
        m.subject.toLowerCase().includes(qLower) ||
        m.stem.toLowerCase().includes(qLower)
      );
    })
    .slice(0, 4);

  const recentThreads = data.threads
    .filter((t) => {
      if (!qLower) return true;
      return t.title.toLowerCase().includes(qLower);
    })
    .slice(0, 6);

  function closeMobileDrawer() {
    setMobileDrawerOpen(false);
  }

  function goLaunchpadHome() {
    setTab("home");
    closeMobileDrawer();
  }

  const currentTabTitle =
    tab === "home"
      ? "拍题 / 问 AI"
      : tab === "mistakes"
        ? "综合错题本"
        : tab === "scan"
          ? "拍照录错"
          : tab === "paper"
            ? "全科试卷分析"
            : tab === "practice"
              ? "AI 精准出题"
              : tab === "profile"
                ? "学情画像与组卷"
                : tab === "english"
                  ? "英语提分 Agent"
                  : "AI 导师问答";

  return (
    <div
      className={`app-shell gpt-shell ${mobileDrawerOpen ? "gpt-drawer-open" : ""} ${
        desktopRailCollapsed ? "gpt-rail-collapsed" : ""
      } ${lockViewport ? "gpt-viewport-lock" : ""} ${keyboardOpen ? "gpt-keyboard-open" : ""}`}
    >
      {/* 左侧推开式抽屉（手机/平板竖屏） & 可折叠常驻侧栏（平板横屏/桌面） */}
      <aside className="sidebar gpt-sidebar" aria-label="主导航侧边栏">
        <div className="gpt-sidebar-scroll">
          <div className="gpt-sidebar-head">
            <button type="button" className="gpt-brand-title" onClick={goLaunchpadHome}>
              综合错题台
            </button>
            <div className="gpt-sidebar-head-actions">
              <button
                type="button"
                className="gpt-glass-circle sm"
                title="搜索错题与记录"
                aria-label="搜索错题与记录"
                onClick={() => setShowDrawerSearch((v) => !v)}
              >
                <Search size={16} />
              </button>
              <button
                type="button"
                className="gpt-glass-circle sm gpt-desktop-only"
                title="收起侧边栏"
                aria-label="收起侧边栏"
                onClick={() => setDesktopRailCollapsed(true)}
              >
                <PanelLeft size={16} />
              </button>
            </div>
          </div>

          {showDrawerSearch && (
            <div className="gpt-drawer-search">
              <Search size={14} />
              <input
                value={drawerQuery}
                onChange={(e) => setDrawerQuery(e.target.value)}
                placeholder="搜索错题、知识点或对话…"
                autoFocus
              />
              {drawerQuery && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => setDrawerQuery("")}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          )}

          {/* 核心导航：方案 B 拍题/问 AI 启动台为首页，紧接综合错题本与今日攻克 */}
          <nav className="gpt-nav-list" aria-label="核心学习功能">
            <button
              type="button"
              className={`gpt-nav-row ${tab === "home" ? "active" : ""}`}
              onClick={goLaunchpadHome}
            >
              <Home size={19} />
              <span>拍题 / 问 AI</span>
            </button>

            <button
              type="button"
              className={`gpt-nav-row ${tab === "mistakes" ? "active" : ""}`}
              onClick={() => {
                setTab("mistakes");
                closeMobileDrawer();
              }}
            >
              <BookMarked size={19} />
              <span>综合错题本</span>
              {data.mistakes.length > 0 && (
                <span className="gpt-nav-meta">
                  {dueMistakeCount > 0 ? `${dueMistakeCount}/${data.mistakes.length}` : data.mistakes.length}
                </span>
              )}
            </button>

            <button
              type="button"
              className="gpt-nav-row"
              onClick={() => {
                closeMobileDrawer();
                if (todayQueue.totalPendingCount > 0) {
                  setShowTodayFlow(true);
                } else {
                  setToast("今日到期任务已全部清零！");
                }
              }}
            >
              <Flame size={19} />
              <span>今日攻克</span>
              {todayQueue.totalPendingCount > 0 && (
                <span className="gpt-nav-meta warn">{todayQueue.totalPendingCount} 到期</span>
              )}
            </button>

            <button
              type="button"
              className={`gpt-nav-row ${tab === "scan" ? "active" : ""}`}
              onClick={() => {
                setTab("scan");
                closeMobileDrawer();
              }}
            >
              <Camera size={19} />
              <span>拍照录错</span>
            </button>

            <button
              type="button"
              className={`gpt-nav-row ${tab === "paper" ? "active" : ""}`}
              onClick={() => {
                setTab("paper");
                closeMobileDrawer();
              }}
            >
              <FileSpreadsheet size={19} />
              <span>全科试卷分析</span>
              {(data.paperAnalyses?.length || 0) > 0 && (
                <span className="gpt-nav-meta">{data.paperAnalyses!.length}</span>
              )}
            </button>

            <button
              type="button"
              className={`gpt-nav-row ${tab === "practice" ? "active" : ""}`}
              onClick={() => {
                setTab("practice");
                closeMobileDrawer();
              }}
            >
              <Sparkles size={19} />
              <span>AI 精准出题</span>
              {data.practices.length > 0 && (
                <span className="gpt-nav-meta">{data.practices.length}</span>
              )}
            </button>

            <button
              type="button"
              className={`gpt-nav-row ${tab === "profile" ? "active" : ""}`}
              onClick={() => {
                setTab("profile");
                closeMobileDrawer();
              }}
            >
              <Target size={19} />
              <span>学情画像与组卷</span>
              {(data.studentProfile?.weaknesses.length || 0) > 0 && (
                <span className="gpt-nav-meta warn">{data.studentProfile!.weaknesses.length}</span>
              )}
            </button>

            <button
              type="button"
              className={`gpt-nav-row ${tab === "chat" ? "active" : ""}`}
              onClick={() => {
                setTab("chat");
                closeMobileDrawer();
              }}
            >
              <MessageCircle size={19} />
              <span>AI 导师问答</span>
            </button>

            <button
              type="button"
              className={`gpt-nav-row ${tab === "english" ? "active" : ""}`}
              onClick={() => {
                setTab("english");
                closeMobileDrawer();
              }}
            >
              <Bot size={19} />
              <span>英语提分 Agent</span>
              {(data.englishErrorMemory?.filter((e) => e.status !== "resolved").length || 0) > 0 && (
                <span className="gpt-nav-meta">
                  {data.englishErrorMemory!.filter((e) => e.status !== "resolved").length} 项
                </span>
              )}
            </button>
          </nav>

          {/* 置顶 / 重点错题分组 */}
          {pinnedMistakes.length > 0 && (
            <div className="gpt-drawer-section">
              <div className="gpt-drawer-section-label">重点 / 置顶错题</div>
              {pinnedMistakes.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="gpt-drawer-thread-row"
                  onClick={() => {
                    setSelectedMistakeIdFromDrawer(m.id);
                    setTab("mistakes");
                    closeMobileDrawer();
                  }}
                >
                  <MessageCircle size={15} />
                  <span>
                    {m.subject} · {m.topic}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* 最近导师对话分组 */}
          <div className="gpt-drawer-section">
            <div className="gpt-drawer-section-label">最近</div>
            {recentThreads.length === 0 ? (
              <div className="gpt-drawer-empty">暂无最近对话记录</div>
            ) : (
              recentThreads.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`gpt-drawer-thread-row ${
                    tab === "chat" && activeThreadId === t.id ? "active" : ""
                  }`}
                  onClick={() => {
                    setActiveThreadId(t.id);
                    setTab("chat");
                    closeMobileDrawer();
                  }}
                >
                  <span>{latexToReadablePreview(t.title)}</span>
                </button>
              ))
            )}
          </div>

          {/* 教师端 / 家长端轻量跳转 */}
          <div className="gpt-drawer-section gpt-drawer-roles">
            <div className="gpt-drawer-section-label">客户端切换</div>
            <Link href="/?switch=1" className="gpt-drawer-role-link" onClick={closeMobileDrawer}>
              <Sparkles size={15} />
              <span>切换客户端入口</span>
              <ArrowUpRight size={14} />
            </Link>
            <Link href="/?client=teacher" className="gpt-drawer-role-link" onClick={closeMobileDrawer}>
              <UserCheck size={15} />
              <span>教师工作台</span>
              <ArrowUpRight size={14} />
            </Link>
            <Link href="/?client=parent" className="gpt-drawer-role-link" onClick={closeMobileDrawer}>
              <HeartHandshake size={15} />
              <span>家长陪伴端</span>
              <ArrowUpRight size={14} />
            </Link>
          </div>
        </div>

        {/* 抽屉底部悬空双控件：左下蓝胶囊「新拍题」 + 右下液态玻璃头像圆环 */}
        <div className="gpt-sidebar-floating-footer">
          <button
            type="button"
            className="gpt-drawer-fab"
            onClick={() => {
              setTab("scan");
              closeMobileDrawer();
            }}
          >
            <SquarePen size={16} />
            <span>新拍题</span>
          </button>
          <button
            type="button"
            className="gpt-glass-circle gpt-avatar-ring"
            title="账户、设置、笔迹约定与外观"
            aria-label="打开账户与设置选单"
            onClick={() => {
              closeMobileDrawer();
              setShowSystemMenu(true);
            }}
          >
            <span className="gpt-avatar-dot">
              {formatAvatarText(authUser?.displayName || authUser?.username)}
            </span>
          </button>
        </div>
      </aside>

      {/* 主视图（手机端展开抽屉时整体向右圆角推开） */}
      <div className="main-col gpt-main-col">
        {mobileDrawerOpen && (
          <div
            className="gpt-peek-close"
            aria-label="关闭侧边抽屉"
            onClick={closeMobileDrawer}
          />
        )}

        {/* 顶部极简悬浮液态玻璃三控件（1:1 像素级对齐原版：左钮 + 紧贴胶囊，右侧独立圆钮） */}
        <header className={`topbar gpt-topbar ${scrolled || tab === "chat" ? "scrolled" : ""}`}>
          <div className="gpt-topbar-left">
            <button
              type="button"
              className="gpt-glass-circle gpt-mobile-only"
              aria-label="展开侧边抽屉"
              onClick={() => setMobileDrawerOpen((v) => !v)}
            >
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <line x1="4.5" y1="9" x2="19.5" y2="9" />
                <line x1="4.5" y1="15" x2="12.5" y2="15" />
              </svg>
            </button>

            {desktopRailCollapsed && (
              <button
                type="button"
                className="gpt-glass-circle gpt-desktop-only"
                title="展开侧边栏"
                aria-label="展开侧边栏"
                onClick={() => setDesktopRailCollapsed(false)}
              >
                <PanelLeft size={18} />
              </button>
            )}

            {tab === "home" ? (
              <button
                type="button"
                className="gpt-glass-pill"
                onClick={() => {
                  if (todayQueue.totalPendingCount > 0) {
                    setShowTodayFlow(true);
                  } else {
                    setTab("mistakes");
                  }
                }}
              >
                {todayQueue.totalPendingCount > 0 ? <Flame size={15} /> : <BookMarked size={15} />}
                <span>
                  {todayQueue.totalPendingCount > 0
                    ? `今日攻克 · ${todayQueue.totalPendingCount} 题`
                    : "综合错题学习台"}
                </span>
              </button>
            ) : (
              <span className="gpt-page-title">{currentTabTitle}</span>
            )}
          </div>

          <div className="gpt-topbar-right">
            <div className="gpt-desktop-only">
              <ThemeToggle />
            </div>
            <button
              type="button"
              className="gpt-glass-circle"
              title={tab === "home" ? "打开综合错题本" : "返回拍题 / 问 AI 首页"}
              aria-label={tab === "home" ? "打开综合错题本" : "返回拍题 / 问 AI 首页"}
              onClick={() => {
                if (tab === "home") {
                  setTab("mistakes");
                } else {
                  goLaunchpadHome();
                }
              }}
            >
              {tab === "home" ? <BookMarked size={18} /> : <Home size={18} />}
            </button>
          </div>
        </header>

        <main className={`main-content gpt-main-content ${tab === "scan" ? "is-scan-tab" : ""}`}>
          {/* 家长暖心鼓励轻浮条（仅当有未读鼓励时克制展示） */}
          {tab === "home" && todayQueue.unreadParentMessages.length > 0 && (
            <div className="parent-encourage-pill gpt-encourage-float">
              <div className="parent-encourage-main">
                <Heart size={15} />
                <span>
                  <strong>
                    {todayQueue.unreadParentMessages[0].authorLabel}
                    {todayQueue.unreadParentMessages[0].badge
                      ? ` · ${todayQueue.unreadParentMessages[0].badge}`
                      : ""}
                    ：
                  </strong>
                  {todayQueue.unreadParentMessages[0].content}
                </span>
              </div>
              <button
                type="button"
                className="btn-ghost sm"
                onClick={() =>
                  handleMarkParentMessageRead(todayQueue.unreadParentMessages[0].id)
                }
              >
                收到
              </button>
            </div>
          )}

          {tab === "home" && (
            <HomeLaunchpad
              studentName={authUser?.displayName}
              isLiveAi={isLiveAi}
              onQuickAsk={handleQuickAskFromLaunchpad}
              onOpenScan={() => setTab("scan")}
              onOpenPaper={() => setTab("paper")}
              onNotify={setToast}
            />
          )}

          {tab === "scan" && (
            <ScanWorkspace
              settings={data.settings}
              hasServerKey={hasServerKey}
              mistakes={data.mistakes}
              scanHistory={data.scanHistory || []}
              dueCount={todayQueue.totalPendingCount}
              onOpenTodayReview={() => {
                if (todayQueue.totalPendingCount > 0) {
                  setShowTodayFlow(true);
                } else {
                  setToast("今日到期任务已全部清零！");
                }
              }}
              onOpenMistakes={() => setTab("mistakes")}
              onQuickAskText={(text, mode) =>
                handleQuickAskFromLaunchpad({ text, mode })
              }
              onUpdatePenConvention={(next: PenConvention) => {
                updateData((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, penConvention: next },
                }));
              }}
              onRecordScanHistory={(entries: ScanHistoryItem[]) => {
                updateData((prev) => ({
                  ...prev,
                  scanHistory: [...entries, ...(prev.scanHistory || [])].slice(0, 60),
                }));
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
              onSaveMistakes={(items: MistakeItem[]) => {
                const scheduled = items.map((item) => withInitialReviewSchedule(item));
                updateData((prev) => {
                  const next = {
                    ...prev,
                    mistakes: [...scheduled, ...prev.mistakes],
                    studyActivityDates: recordStudyActivityDate(prev.studyActivityDates),
                  };
                  return { ...next, studentProfile: buildLocalStudentProfile(next) };
                });
              }}
              onSyncMistakeByStem={(stem, patch) => {
                const target = stem.trim();
                const exists = data.mistakes.some((m) => m.stem.trim() === target);
                if (!exists) return false;
                let updated = false;
                updateData((prev) => ({
                  ...prev,
                  mistakes: prev.mistakes.map((m) => {
                    if (!updated && m.stem.trim() === target) {
                      updated = true;
                      return { ...m, ...patch };
                    }
                    return m;
                  }),
                }));
                return true;
              }}
              onAskCandidate={(cand: ScannedCandidate, mode: TutorMode, img?: string) => {
                openTutorWithContext({
                  title: `${cand.subject} · ${cand.topic}`,
                  mode,
                  openingUserContent: `题目：${cand.stem}\n我的作答：${cand.studentAnswer}`,
                  openingImage: img || cand.croppedImageDataUrl,
                  introText:
                    mode === "step_by_step"
                      ? `已带入这道 **「${cand.subject} · ${cand.topic}」**（一步一步教模式）。\n\n我们先抓核心卡点：${cand.errorReason}\n\n你觉得第一步应该先列出什么条件或公式？`
                      : `已带入这道 **「${cand.subject} · ${cand.topic}」**（一键解答模式）：\n\n**参考答案**：${cand.correctAnswer}\n\n**规范解析**：${cand.analysis}`,
                });
              }}
              onNotify={setToast}
            />
          )}

          {tab === "english" && (
            <EnglishAgentWorkspace
              settings={data.settings}
              hasServerKey={hasServerKey}
              gradeTrack={data.englishGradeTrack || "high_school"}
              errorMemory={data.englishErrorMemory || []}
              essayReviews={data.essayReviews || []}
              agentMessages={data.englishAgentMessages || []}
              studentProfile={data.studentProfile}
              onChangeGradeTrack={(track: EnglishGradeTrack) => {
                updateData((prev) => {
                  const next = { ...prev, englishGradeTrack: track };
                  return { ...next, studentProfile: buildLocalStudentProfile(next) };
                });
              }}
              onUpdateErrorMemory={(nextMemory: EnglishErrorMemoryItem[]) => {
                updateData((prev) => {
                  const next = {
                    ...prev,
                    englishErrorMemory: nextMemory,
                    studyActivityDates: recordStudyActivityDate(prev.studyActivityDates),
                  };
                  return { ...next, studentProfile: buildLocalStudentProfile(next) };
                });
              }}
              onSaveEssayReview={(review: EssayReviewRecord, updatedMemory: EnglishErrorMemoryItem[]) => {
                updateData((prev) => {
                  const next = {
                    ...prev,
                    englishErrorMemory: updatedMemory,
                    essayReviews: [review, ...(prev.essayReviews || [])].slice(0, 40),
                    studyActivityDates: recordStudyActivityDate(prev.studyActivityDates),
                  };
                  return { ...next, studentProfile: buildLocalStudentProfile(next) };
                });
              }}
              onUpdateEssayReview={(id: string, patch: Partial<EssayReviewRecord>) => {
                updateData((prev) => {
                  const next = {
                    ...prev,
                    essayReviews: (prev.essayReviews || []).map((r) =>
                      r.id === id ? { ...r, ...patch } : r
                    ),
                    studyActivityDates: recordStudyActivityDate(prev.studyActivityDates),
                  };
                  return { ...next, studentProfile: buildLocalStudentProfile(next) };
                });
              }}
              onUpdateAgentMessages={(messages: EnglishAgentMessage[]) => {
                updateData((prev) => ({
                  ...prev,
                  englishAgentMessages: messages.slice(-40),
                }));
              }}
              onJumpToProfile={() => setTab("profile")}
              onNotify={setToast}
            />
          )}

          {tab === "paper" && (
            <PaperAnalyzer
              settings={data.settings}
              gradeTrack={data.englishGradeTrack || "high_school"}
              records={data.paperAnalyses || []}
              onAddRecord={(record: PaperAnalysisRecord) => {
                updateData((prev) => {
                  const next = {
                    ...prev,
                    paperAnalyses: [record, ...(prev.paperAnalyses || [])].slice(0, 40),
                    studyActivityDates: recordStudyActivityDate(prev.studyActivityDates),
                  };
                  return { ...next, studentProfile: buildLocalStudentProfile(next) };
                });
              }}
              onDeleteRecord={(id: string) => {
                updateData((prev) => {
                  const next = {
                    ...prev,
                    paperAnalyses: (prev.paperAnalyses || []).filter((r) => r.id !== id),
                  };
                  return { ...next, studentProfile: buildLocalStudentProfile(next) };
                });
                setToast("已删除该试卷分析记录。");
              }}
              onJumpToProfile={() => setTab("profile")}
              onNotify={setToast}
            />
          )}

          {tab === "profile" && (
            <StudentProfileHub
              workspace={data}
              settings={data.settings}
              onUpdateProfile={(profile: StudentProfile) => {
                updateData((prev) => ({
                  ...prev,
                  studentProfile: profile,
                }));
              }}
              onSaveAssembledPaper={(paper: AssembledPaper) => {
                updateData((prev) => ({
                  ...prev,
                  assembledPapers: [paper, ...(prev.assembledPapers || [])].slice(0, 20),
                }));
              }}
              onNotify={setToast}
            />
          )}

          {tab === "mistakes" && (
            <MistakeBook
              mistakes={data.mistakes}
              studentName={authUser?.displayName}
              initialSelectedId={selectedMistakeIdFromDrawer}
              onClearInitialSelected={() => setSelectedMistakeIdFromDrawer(undefined)}
              onRateMistake={handleRateMistake}
              onOpenScan={() => setTab("scan")}
              onAddManual={(item: MistakeItem) => {
                updateData((prev) => ({
                  ...prev,
                  mistakes: [withInitialReviewSchedule(item), ...prev.mistakes],
                  studyActivityDates: recordStudyActivityDate(prev.studyActivityDates),
                }));
                setToast("错题已保存，明天将提醒首次复盘。");
              }}
              onUpdateMistake={(id: string, patch: Partial<MistakeItem>) => {
                updateData((prev) => ({
                  ...prev,
                  mistakes: prev.mistakes.map((m) => (m.id === id ? { ...m, ...patch } : m)),
                }));
                setToast("已保存原答、订正痕迹与错因修改。");
              }}
              onUpdateStatus={(id: string, status: MistakeStatus) => {
                const now = new Date();
                updateData((prev) => ({
                  ...prev,
                  mistakes: prev.mistakes.map((m) =>
                    m.id === id
                      ? {
                          ...m,
                          status,
                          nextReviewAt:
                            status === "mastered"
                              ? undefined
                              : m.nextReviewAt || withInitialReviewSchedule(m, now).nextReviewAt,
                          lastReviewedAt: now.toISOString(),
                        }
                      : m
                  ),
                  studyActivityDates: recordStudyActivityDate(prev.studyActivityDates, now),
                }));
              }}
              onMarkTeacherNoteRead={handleMarkTeacherNoteRead}
              onOpenTodayReview={() => setShowTodayFlow(true)}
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
                  studyActivityDates: patch.gradedAt
                    ? recordStudyActivityDate(prev.studyActivityDates)
                    : prev.studyActivityDates,
                }));
              }}
              onDeletePractice={(id) => {
                updateData((prev) => ({
                  ...prev,
                  practices: prev.practices.filter((p) => p.id !== id),
                }));
                setToast("已清理该练习题。");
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
                const newMistake: MistakeItem = withInitialReviewSchedule({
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
                });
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
              pendingAutoPrompt={pendingAutoPrompt}
              onAutoPromptConsumed={() => setPendingAutoPrompt(null)}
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
                const currentThread = data.threads.find((t) => t.id === activeThreadId);
                const linkedMistake = currentThread?.linkedMistakeId
                  ? data.mistakes.find((m) => m.id === currentThread.linkedMistakeId)
                  : undefined;
                const inferredSubject: Subject =
                  linkedMistake?.subject || currentThread?.subject || "英语";
                const item: MistakeItem = withInitialReviewSchedule({
                  id: `m-chat-${Date.now()}`,
                  subject: inferredSubject,
                  topic: linkedMistake?.topic || "问答收录错题",
                  stem: questionText,
                  studentAnswer: "来自 AI 导师问答讨论",
                  correctAnswer: "见下方解析摘要",
                  analysis: answerText,
                  errorType: inferredSubject === "英语" ? "语法/固定搭配失误" : "思路方法缺失",
                  errorReason: "问答中主动收藏待巩固",
                  sourceLabel: "AI 导师问答收录",
                  sourceImageDataUrl: img,
                  status: "unreviewed",
                  practiceCount: 0,
                  correctCount: 0,
                  createdAt: new Date().toISOString(),
                });
                updateData((prev) => ({
                  ...prev,
                  mistakes: [item, ...prev.mistakes],
                  studyActivityDates: recordStudyActivityDate(prev.studyActivityDates),
                }));
              }}
              onGenerateFromChat={(topicHint, stemText) => {
                const currentThread = data.threads.find((t) => t.id === activeThreadId);
                const linkedMistake = currentThread?.linkedMistakeId
                  ? data.mistakes.find((m) => m.id === currentThread.linkedMistakeId)
                  : undefined;
                const inferredSubject: Subject =
                  linkedMistake?.subject || currentThread?.subject || "英语";
                const tempItem: MistakeItem = withInitialReviewSchedule({
                  id: `m-tmp-${Date.now()}`,
                  subject: inferredSubject,
                  topic: topicHint,
                  stem: stemText,
                  studentAnswer: "问答关联题目",
                  correctAnswer: "待核对",
                  analysis: "",
                  errorType: inferredSubject === "英语" ? "语法/固定搭配失误" : "思路方法缺失",
                  errorReason: "问答巩固练习",
                  sourceLabel: "AI 导师问答",
                  status: "practicing",
                  practiceCount: 0,
                  correctCount: 0,
                  createdAt: new Date().toISOString(),
                });
                updateData((prev) => ({ ...prev, mistakes: [tempItem, ...prev.mistakes] }));
                setPreselectMistakeId(tempItem.id);
                setTab("practice");
                setToast("已带入 AI 出题工作台，点击「立即 AI 出题」即可生成变式题！");
              }}
              onNotify={setToast}
            />
          )}
        </main>
      </div>

      {showTodayFlow && (
        <TodayReviewFlow
          queue={todayQueue}
          onMarkNoteRead={handleMarkTeacherNoteRead}
          onRateMistake={handleRateMistake}
          onSelfCheckPractice={handleSelfCheckPractice}
          onJumpToPractice={() => setTab("practice")}
          onAskMistake={(m, mode) => {
            openTutorWithContext({
              title: `${m.subject} · ${m.topic}`,
              mode,
              linkedMistakeId: m.id,
              introText:
                mode === "step_by_step"
                  ? `已关联错题 **「${m.subject} · ${m.topic}」**（一步一步教模式）。\n\n你上次在这道题上的卡点是：${m.errorReason}\n\n现在我们重新来一遍：你觉得解这道题的第一步应该先抓哪个关键条件？`
                  : `已关联错题 **「${m.subject} · ${m.topic}」**（一键解答模式）。\n\n**参考答案**：${m.correctAnswer}\n\n**完整解析**：${m.analysis}`,
            });
          }}
          onGenerateFromMistake={(m) => {
            setPreselectMistakeId(m.id);
            setTab("practice");
            setToast(`已选中「${m.topic}」，可直接点「立即 AI 出题」。`);
          }}
          onClose={() => setShowTodayFlow(false)}
        />
      )}

      {showSystemMenu && (
        <SystemMenuSheet
          role="student"
          user={authUser}
          peers={peers}
          storageDriver={storageDriver}
          isLiveAi={isLiveAi}
          hasServerKey={hasServerKey}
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
          allowGuestMode={false}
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
            router.replace("/?client=student");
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
            setToast("设置已保存。");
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
