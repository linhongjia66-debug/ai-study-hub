"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  Link2,
  LoaderCircle,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import type { AuthUser, BoundPeer, UserRole } from "@/types/study";

export function AuthGateModal({
  role,
  user,
  peers,
  storageDriver,
  allowGuestMode,
  onAuthSuccess,
  onPeersUpdated,
  onInviteCodeRefreshed,
  onLogout,
  onClose,
  onNotify,
}: {
  role: UserRole;
  user: AuthUser | null;
  peers: BoundPeer[];
  storageDriver: string;
  allowGuestMode: boolean;
  onAuthSuccess: (user: AuthUser, peers: BoundPeer[]) => void;
  onPeersUpdated: (peers: BoundPeer[]) => void;
  onInviteCodeRefreshed: (code: string) => void;
  onLogout: () => void;
  onClose?: () => void;
  onNotify: (msg: string) => void;
}) {
  const [authTab, setAuthTab] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [registerInviteCode, setRegisterInviteCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState("");

  const [inviteInput, setInviteInput] = useState("");
  const [binding, setBinding] = useState(false);
  const [copied, setCopied] = useState(false);

  const roleLabel = role === "teacher" ? "教师" : "学生";
  const peerLabel = role === "teacher" ? "学生" : "老师";

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setAuthError("");
    setSubmitting(true);
    try {
      const endpoint = authTab === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        authTab === "login"
          ? { username, password, expectedRole: role }
          : {
              username,
              displayName: displayName || username,
              password,
              role,
              inviteCode: registerInviteCode.trim().toUpperCase(),
            };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        user?: AuthUser;
        peers?: BoundPeer[];
        autoBoundTeacherName?: string;
        error?: string;
      };
      if (!res.ok || !json.user) {
        throw new Error(json.error || "认证失败，请重试");
      }
      onAuthSuccess(json.user, json.peers || []);
      onNotify(
        authTab === "login"
          ? `欢迎回来，${json.user.displayName}！已开启实时同步。`
          : json.autoBoundTeacherName
            ? `注册成功并已自动绑定 ${json.autoBoundTeacherName}！你的专属码为 ${json.user.inviteCode}。`
            : `注册成功！你的专属邀请码为 ${json.user.inviteCode}。`
      );
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "请求失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleBind(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteInput.trim() || binding) return;
    setAuthError("");
    setBinding(true);
    try {
      const res = await fetch("/api/bindings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteCode: inviteInput.trim() }),
      });
      const json = (await res.json()) as {
        peer?: BoundPeer;
        peers?: BoundPeer[];
        error?: string;
      };
      if (!res.ok || !json.peers) {
        throw new Error(json.error || "绑定失败");
      }
      onPeersUpdated(json.peers);
      setInviteInput("");
      onNotify(`已成功绑定${peerLabel}：${json.peer?.displayName || ""}！`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "绑定失败");
    } finally {
      setBinding(false);
    }
  }

  async function handleUnbind(peerId: string) {
    try {
      const res = await fetch("/api/bindings", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peerId }),
      });
      const json = (await res.json()) as { peers?: BoundPeer[]; error?: string };
      if (!res.ok || !json.peers) throw new Error(json.error || "解绑失败");
      onPeersUpdated(json.peers);
      onNotify(`已解除与该${peerLabel}的绑定。`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "解绑失败");
    }
  }

  async function handleRefreshCode() {
    try {
      const res = await fetch("/api/bindings", { method: "PATCH" });
      const json = (await res.json()) as { inviteCode?: string; error?: string };
      if (!res.ok || !json.inviteCode) throw new Error(json.error || "刷新失败");
      onInviteCodeRefreshed(json.inviteCode);
      onNotify(`新邀请码已生成：${json.inviteCode}`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "刷新失败");
    }
  }

  async function handleLogoutClick() {
    await fetch("/api/auth/logout", { method: "POST" });
    onLogout();
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify(`你的邀请码：${code}`);
    }
  }

  return (
    <div
      className="modal-mask"
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div className="modal-card">
        <div className="ios-sheet-handle" aria-hidden="true" />
        <div className="modal-head">
          <div>
            <h2>{user ? `${roleLabel}账号与师生绑定` : `${roleLabel}端登录 / 注册`}</h2>
            <p className="meta-muted">
              {storageDriver === "postgres"
                ? "云端 Postgres 同步模式（跨设备实时可见）"
                : "服务端同步模式（同服务下学生端与教师端实时互通）"}
            </p>
          </div>
          {onClose && (
            <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
              <X size={18} />
            </button>
          )}
        </div>

        {!user ? (
          <form className="stack-md" onSubmit={handleAuthSubmit}>
            <div className="ios-segmented">
              <button
                type="button"
                className={authTab === "login" ? "active" : ""}
                onClick={() => {
                  setAuthTab("login");
                  setAuthError("");
                }}
              >
                已有账号登录
              </button>
              <button
                type="button"
                className={authTab === "register" ? "active" : ""}
                onClick={() => {
                  setAuthTab("register");
                  setAuthError("");
                }}
              >
                凭邀请码注册{roleLabel}
              </button>
            </div>

            {authTab === "register" && (
              <label className="field">
                <span>
                  {role === "teacher" ? "教师邀请码（必填）" : "受邀注册码（学生码或老师码 T-开头）"}
                </span>
                <input
                  required
                  value={registerInviteCode}
                  onChange={(e) => setRegisterInviteCode(e.target.value.toUpperCase())}
                  placeholder={
                    role === "teacher"
                      ? "输入管理员发放的教师邀请码"
                      : "输入学生邀请码，或老师专属码（如 T-XXXXXX）"
                  }
                />
              </label>
            )}

            <label className="field">
              <span>登录账号（字母 / 数字 / 中文均可）</span>
              <input
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={role === "teacher" ? "例如：zhanglaoshi" : "例如：xiaoming2026"}
              />
            </label>

            {authTab === "register" && (
              <label className="field">
                <span>显示姓名 / 昵称</span>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={role === "teacher" ? "例如：张老师" : "例如：李明同学"}
                />
              </label>
            )}

            <label className="field">
              <span>密码（至少 4 位）</span>
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="输入登录密码"
              />
            </label>

            {authError && <div className="alert error">{authError}</div>}

            <div className="stack-sm">
              <button type="submit" className="btn-primary wide" disabled={submitting}>
                {submitting ? <LoaderCircle size={16} className="spin" /> : <ShieldCheck size={16} />}
                {authTab === "login" ? `登录${roleLabel}端` : `注册并进入${roleLabel}端`}
              </button>
              {allowGuestMode && onClose && (
                <button type="button" className="btn-secondary wide" onClick={onClose}>
                  暂不登录，先体验脱敏演示版
                </button>
              )}
            </div>
          </form>
        ) : (
          <div className="stack-md">
            <div className="ios-group">
              <div className="ios-row">
                <div className="ios-row-main">
                  <span className="ios-row-sub">
                    当前登录：{user.displayName}（@{user.username} · {roleLabel}）
                  </span>
                  <span className="invite-hero-code">{user.inviteCode}</span>
                  <span className="ios-row-sub">
                    把此 6 位邀请码发给{peerLabel}，对方输入后即可实时互通
                  </span>
                </div>
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn-secondary sm"
                    onClick={() => void copyCode(user.inviteCode)}
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? "已复制" : "复制"}
                  </button>
                  <button
                    type="button"
                    className="icon-btn tiny"
                    title="重置邀请码"
                    aria-label="重置邀请码"
                    onClick={() => void handleRefreshCode()}
                  >
                    <RefreshCw size={14} />
                  </button>
                </div>
              </div>
            </div>

            <form className="bind-form" onSubmit={handleBind}>
              <label className="field" style={{ flex: 1 }}>
                <span>输入{peerLabel}的邀请码完成绑定</span>
                <input
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
                  placeholder={role === "teacher" ? "输入学生码（如 S-XXXXXX）" : "输入老师码（如 T-XXXXXX）"}
                />
              </label>
              <button
                type="submit"
                className="btn-primary"
                disabled={binding || !inviteInput.trim()}
                style={{ alignSelf: "flex-end" }}
              >
                {binding ? <LoaderCircle size={16} className="spin" /> : <UserPlus size={16} />}
                绑定
              </button>
            </form>

            {authError && <div className="alert error">{authError}</div>}

            <div className="stack-sm">
              <div className="ios-section-header" style={{ marginBottom: 0, paddingLeft: 4 }}>
                <Link2 size={13} style={{ display: "inline", marginRight: 5 }} />
                已绑定的{peerLabel}（{peers.length}）
              </div>
              {peers.length === 0 ? (
                <div className="ios-group-padded">
                  <p className="meta-muted">
                    暂未绑定任何{peerLabel}。让{peerLabel}登录后把 6 位邀请码发给你即可快速绑定。
                  </p>
                </div>
              ) : (
                <div className="ios-group">
                  {peers.map((p) => (
                    <div key={p.id} className="ios-row">
                      <div className="ios-row-main">
                        <span className="ios-row-title">{p.displayName}</span>
                        <span className="ios-row-sub">
                          @{p.username}
                          {typeof p.mistakeCount === "number"
                            ? ` · 错题 ${p.mistakeCount} 道（待复核 ${p.pendingReviewCount ?? 0}）`
                            : ""}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn-ghost-danger sm"
                        onClick={() => void handleUnbind(p.id)}
                      >
                        <Trash2 size={14} />
                        解绑
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="modal-actions" style={{ justifyContent: "space-between" }}>
              <button type="button" className="btn-ghost-danger sm" onClick={() => void handleLogoutClick()}>
                <LogOut size={14} />
                退出登录
              </button>
              {onClose && (
                <button type="button" className="btn-primary sm" onClick={onClose}>
                  完成
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
