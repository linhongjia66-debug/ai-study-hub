"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  HeartHandshake,
  KeyRound,
  LoaderCircle,
  Lock,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  UserCheck,
} from "lucide-react";
import {
  applyTheme,
  readStoredTheme,
  subscribeThemeChange,
  type AppTheme,
} from "@/lib/theme";
import type { AuthUser, UserRole } from "@/types/study";

type ClientTarget = "student" | "teacher" | "parent";
type AuthMode = "login" | "register";

const PARENT_LAST_CODE_KEY = "ai_study_hub_parent_last_code_v1";

const CLIENT_OPTIONS: {
  id: ClientTarget;
  label: string;
  shortLabel: string;
  badge: string;
  subtitle: string;
  icon: typeof BookOpen;
}[] = [
  {
    id: "student",
    label: "学生端",
    shortLabel: "学生",
    badge: "邀请制",
    subtitle: "拍题识题 · 艾宾浩斯错题本 · AI 双模式导师",
    icon: BookOpen,
  },
  {
    id: "teacher",
    label: "教师端",
    shortLabel: "教师",
    badge: "邀请制",
    subtitle: "学情诊断简报 · 错题复核批注 · 靶向派发练习",
    icon: UserCheck,
  },
  {
    id: "parent",
    label: "家长端",
    shortLabel: "家长",
    badge: "查看码只读",
    subtitle: "本周学情报告 · 周末错题重做卷 · 轻鼓励",
    icon: HeartHandshake,
  },
];

function parseInitialClient(raw: string | null): ClientTarget {
  if (raw === "teacher" || raw === "parent" || raw === "student") return raw;
  return "student";
}

export function PortalGate() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const clientParam = searchParams.get("client");
  const isSwitchMode = searchParams.get("switch") === "1" || Boolean(clientParam);
  const forceSplash = searchParams.get("splash") === "1";

  const [theme, setTheme] = useState<AppTheme>("dark");
  const [checkingSession, setCheckingSession] = useState(true);
  const [activeUser, setActiveUser] = useState<AuthUser | null>(null);

  const [client, setClient] = useState<ClientTarget>(() => parseInitialClient(clientParam));
  const [authMode, setAuthMode] = useState<AuthMode>("login");

  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [parentCode, setParentCode] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const initial = readStoredTheme();
    setTheme(initial);
    document.documentElement.dataset.theme = initial;
    return subscribeThemeChange(setTheme);
  }, []);

  useEffect(() => {
    if (clientParam) {
      setClient(parseInitialClient(clientParam));
      setError("");
    }
  }, [clientParam]);

  useEffect(() => {
    let active = true;
    async function probeSession() {
      try {
        const res = await fetch("/api/auth/me");
        const json = (await res.json()) as { user?: AuthUser | null };
        if (!active) return;
        if (json.user) {
          setActiveUser(json.user);
          if (!isSwitchMode && !forceSplash) {
            router.replace(json.user.role === "teacher" ? "/teacher" : "/student");
            return;
          }
        }
      } catch {
        // 探测失败留在门户页等待验证
      } finally {
        if (active) setCheckingSession(false);
      }
    }
    void probeSession();
    return () => {
      active = false;
    };
  }, [isSwitchMode, forceSplash, router]);

  function handleSelectClient(next: ClientTarget) {
    setClient(next);
    setError("");
    setNotice("");
  }

  async function handleAccountSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || client === "parent") return;
    const role: UserRole = client;
    setError("");
    setNotice("");
    setSubmitting(true);

    try {
      const endpoint = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        authMode === "login"
          ? { username: username.trim(), password, expectedRole: role }
          : {
              username: username.trim(),
              displayName: displayName.trim() || username.trim(),
              password,
              role,
              inviteCode: inviteCode.trim().toUpperCase(),
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        user?: AuthUser;
        autoBoundTeacherName?: string;
        pendingApproval?: boolean;
        pendingTeacherName?: string;
        error?: string;
      };
      if (!res.ok || !json.user) {
        throw new Error(json.error || "验证失败，请检查输入后重试");
      }

      if (json.pendingApproval) {
        setAuthMode("login");
        setPassword("");
        setInviteCode("");
        setNotice(
          `入班申请已提交！请等待 ${json.pendingTeacherName || "任课老师"} 在教师端确认通过后，再用此账号密码登录。`
        );
        return;
      }

      if (authMode === "register" && json.autoBoundTeacherName) {
        setNotice(`已通过邀请验证并自动绑定 ${json.autoBoundTeacherName}，正在进入…`);
      } else {
        setNotice(`验证通过，正在进入${role === "teacher" ? "教师工作台" : "学生学习台"}…`);
      }

      router.replace(role === "teacher" ? "/teacher" : "/student");
    } catch (err) {
      setError(err instanceof Error ? err.message : "验证失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleParentSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = parentCode.trim().toUpperCase();
    if (!clean || submitting) return;
    setError("");
    setNotice("");
    setSubmitting(true);

    try {
      const res = await fetch(`/api/parent/view?code=${encodeURIComponent(clean)}`);
      const json = (await res.json()) as { code?: string; error?: string };
      if (!res.ok || !json.code) {
        throw new Error(json.error || "家长查看码无效，请核对后重试");
      }
      try {
        localStorage.setItem(PARENT_LAST_CODE_KEY, json.code);
      } catch {
        // ignore storage errors
      }
      setNotice("查看码已核验，正在打开学情周报…");
      router.push(`/parent?code=${encodeURIComponent(json.code)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "校验失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  const currentMeta =
    CLIENT_OPTIONS.find((item) => item.id === client) || CLIENT_OPTIONS[0];

  if (checkingSession) {
    return (
      <div className="portal-root">
        <div className="portal-loading">
          <LoaderCircle size={22} className="spin" />
          <span>正在核验访问会话…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="portal-root">
      {/* 顶部极简液态玻璃工具栏 */}
      <header className="portal-topbar">
        <div className="portal-brand">
          <span className="portal-brand-badge" aria-hidden="true">
            <Sparkles size={14} />
          </span>
          <span className="portal-brand-name">析点 · Dot</span>
        </div>

        <button
          type="button"
          className="gpt-glass-circle portal-theme-btn"
          aria-label={theme === "dark" ? "切换至浅色模式" : "切换至深色模式"}
          title={theme === "dark" ? "切换浅色模式" : "切换深色模式"}
          onClick={() => applyTheme(theme === "dark" ? "light" : "dark")}
        >
          {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </header>

      <main className="portal-stage">
        <div className="portal-container">
          {/* 标题区：极简克制 */}
          <div className="portal-hero">
            <div className="portal-kicker">
              <Lock size={12} />
              <span>受邀访问 · 客户端验证入口</span>
            </div>
            <h1>选择要进入的客户端</h1>
            <p>{currentMeta.subtitle}</p>
          </div>

          {/* 已有活跃会话时的快捷续入胶囊（仅 switch 模式可见） */}
          {activeUser && (
            <button
              type="button"
              className="portal-resume-pill"
              onClick={() =>
                router.push(activeUser.role === "teacher" ? "/teacher" : "/student")
              }
            >
              <span className="portal-resume-dot" aria-hidden="true" />
              <span className="portal-resume-text">
                已登录 <strong>{activeUser.displayName}</strong>（
                {activeUser.role === "teacher" ? "教师端" : "学生端"}）· 直接继续进入
              </span>
              <ArrowRight size={15} />
            </button>
          )}

          {/* 三端液态玻璃切换胶囊 */}
          <div
            className="portal-client-switch"
            role="tablist"
            aria-label="选择客户端身份"
          >
            {CLIENT_OPTIONS.map((item) => {
              const Icon = item.icon;
              const isActive = client === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`portal-client-tab ${isActive ? "active" : ""}`}
                  onClick={() => handleSelectClient(item.id)}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* 液态玻璃验证主卡片 */}
          <section className="portal-glass-card" aria-live="polite">
            <div className="portal-card-head">
              <div>
                <h2>{currentMeta.label}验证</h2>
                <span className="portal-card-sub">
                  {client === "parent"
                    ? "免注册 · 输入 8 位只读查看码"
                    : client === "teacher"
                      ? "教师端实行邀请制 · 注册需填写教师邀请码"
                      : "账号由任课老师开通发放 · 也可凭老师专属码提交申请"}
                </span>
              </div>
              <span className="portal-role-pill">{currentMeta.badge}</span>
            </div>

            {client !== "parent" ? (
              <form className="portal-form" onSubmit={handleAccountSubmit}>
                <div className="portal-mode-switch" role="tablist" aria-label="登录或邀请注册">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authMode === "login"}
                    className={authMode === "login" ? "active" : ""}
                    onClick={() => {
                      setAuthMode("login");
                      setError("");
                      setNotice("");
                    }}
                  >
                    已有账号登录
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authMode === "register"}
                    className={authMode === "register" ? "active" : ""}
                    onClick={() => {
                      setAuthMode("register");
                      setError("");
                      setNotice("");
                    }}
                  >
                    {client === "student" ? "凭老师码申请" : "凭邀请码注册"}
                  </button>
                </div>

                {authMode === "register" && (
                  <label className="portal-field">
                    <span className="portal-field-label">
                      {client === "teacher" ? "教师邀请码（必填）" : "受邀注册码（必填）"}
                    </span>
                    <div className="portal-input-wrap code">
                      <KeyRound size={15} />
                      <input
                        required
                        value={inviteCode}
                        onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                        placeholder={
                          client === "teacher"
                            ? "输入管理员发放的教师邀请码"
                            : "学生邀请码，或老师码（T-XXXXXX）"
                        }
                        autoComplete="off"
                      />
                    </div>
                    {client === "student" && (
                      <span className="portal-field-hint">
                        提交后需任课老师在教师端确认通过，确认后即可使用此账号密码登录。
                      </span>
                    )}
                  </label>
                )}

                <label className="portal-field">
                  <span className="portal-field-label">登录账号</span>
                  <div className="portal-input-wrap">
                    <input
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={
                        client === "teacher"
                          ? "例如：zhanglaoshi"
                          : "例如：xiaoming2026"
                      }
                      autoComplete="username"
                    />
                  </div>
                </label>

                {authMode === "register" && (
                  <label className="portal-field">
                    <span className="portal-field-label">显示姓名 / 昵称</span>
                    <div className="portal-input-wrap">
                      <input
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder={
                          client === "teacher" ? "例如：张老师" : "例如：李明同学"
                        }
                        autoComplete="name"
                      />
                    </div>
                  </label>
                )}

                <label className="portal-field">
                  <span className="portal-field-label">登录密码</span>
                  <div className="portal-input-wrap">
                    <input
                      required
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        authMode === "register" ? "设置至少 4 位登录密码" : "输入登录密码"
                      }
                      autoComplete={
                        authMode === "register" ? "new-password" : "current-password"
                      }
                    />
                  </div>
                </label>

                {error && <div className="portal-alert error">{error}</div>}
                {notice && <div className="portal-alert ok">{notice}</div>}

                <button
                  type="submit"
                  className="portal-submit-btn"
                  disabled={submitting}
                >
                  {submitting ? (
                    <LoaderCircle size={17} className="spin" />
                  ) : (
                    <ShieldCheck size={17} />
                  )}
                  <span>
                    {authMode === "login"
                      ? `验证并进入${currentMeta.label}`
                      : client === "student"
                        ? "提交入班申请（待老师确认）"
                        : `校验邀请码并进入${currentMeta.label}`}
                  </span>
                  {!submitting && <ArrowRight size={16} />}
                </button>
              </form>
            ) : (
              <form className="portal-form" onSubmit={handleParentSubmit}>
                <label className="portal-field">
                  <span className="portal-field-label">8 位家长查看码</span>
                  <div className="portal-input-wrap code">
                    <KeyRound size={15} />
                    <input
                      required
                      value={parentCode}
                      onChange={(e) => setParentCode(e.target.value.toUpperCase())}
                      placeholder="例如：K7M9-P3QX"
                      maxLength={14}
                      autoComplete="off"
                    />
                  </div>
                  <span className="portal-field-hint">
                    查看码由孩子在学生端「账户与系统选单」或任课老师转发提供，严格只读。
                  </span>
                </label>

                {error && <div className="portal-alert error">{error}</div>}
                {notice && <div className="portal-alert ok">{notice}</div>}

                <button
                  type="submit"
                  className="portal-submit-btn"
                  disabled={submitting || !parentCode.trim()}
                >
                  {submitting ? (
                    <LoaderCircle size={17} className="spin" />
                  ) : (
                    <HeartHandshake size={17} />
                  )}
                  <span>验证并打开家长学情周报</span>
                  {!submitting && <ArrowRight size={16} />}
                </button>
              </form>
            )}
          </section>

          <footer className="portal-footnote">
            <span>当前为内部邀请试用阶段 · 凭受邀账号或专属查看码访问</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
