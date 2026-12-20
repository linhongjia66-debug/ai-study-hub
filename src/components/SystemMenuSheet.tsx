"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  Check,
  ChevronRight,
  Copy,
  HeartHandshake,
  KeyRound,
  Link2,
  LoaderCircle,
  Moon,
  RefreshCw,
  ShieldOff,
  Sun,
  UserCheck,
  UserCircle2,
  X,
} from "lucide-react";
import {
  applyTheme,
  readStoredTheme,
  subscribeThemeChange,
  type AppTheme,
} from "@/lib/theme";
import type { AuthUser, BoundPeer, UserRole } from "@/types/study";

export function SystemMenuSheet({
  role,
  user,
  peers,
  storageDriver,
  isLiveAi,
  hasServerKey = false,
  modelName,
  syncState,
  onOpenAuth,
  onOpenSettings,
  onClose,
  onNotify,
}: {
  role: UserRole;
  user: AuthUser | null;
  peers: BoundPeer[];
  storageDriver: string;
  isLiveAi: boolean;
  hasServerKey?: boolean;
  modelName: string;
  syncState?: "local" | "syncing" | "synced";
  onOpenAuth: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}) {
  const [theme, setTheme] = useState<AppTheme>("dark");
  const [copied, setCopied] = useState(false);
  const [parentCode, setParentCode] = useState<string | null>(null);
  const [parentLoading, setParentLoading] = useState(false);

  useEffect(() => {
    setTheme(readStoredTheme());
    return subscribeThemeChange(setTheme);
  }, []);

  useEffect(() => {
    if (role !== "student" || !user) return;
    let active = true;
    fetch("/api/parent/code")
      .then((r) => (r.ok ? (r.json() as Promise<{ shareCode?: string | null }>) : null))
      .then((j) => {
        if (active && j) setParentCode(j.shareCode || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [role, user]);

  async function mutateParentCode(action: "generate" | "rotate" | "revoke") {
    if (parentLoading) return;
    setParentLoading(true);
    try {
      const res =
        action === "revoke"
          ? await fetch("/api/parent/code", { method: "DELETE" })
          : await fetch("/api/parent/code", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ rotate: action === "rotate" }),
            });
      const j = (await res.json()) as { shareCode?: string | null; error?: string };
      if (!res.ok) throw new Error(j.error || "操作失败");
      setParentCode(j.shareCode || null);
      if (action === "revoke") {
        onNotify("已关闭家长查看码，旧链接已失效。");
      } else if (action === "rotate") {
        onNotify(`已刷新家长查看码：${j.shareCode}，旧链接已失效。`);
      } else {
        onNotify(`已生成 8 位家长只读查看码：${j.shareCode}`);
      }
    } catch (e) {
      onNotify(e instanceof Error ? e.message : "操作失败");
    } finally {
      setParentLoading(false);
    }
  }

  async function copyParentLink(code: string) {
    const url = `${window.location.origin}/parent?code=${encodeURIComponent(code)}`;
    const text = `这是我的高中 AI 错题周报与打印重做卷入口（只读）：\n${url}\n家长查看码：${code}`;
    try {
      await navigator.clipboard.writeText(text);
      onNotify("已复制家长端专属链接与查看码，可直接发微信给爸妈！");
    } catch {
      onNotify(`家长查看码：${code}`);
    }
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      onNotify(`已复制邀请码 ${code}`);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify(`你的邀请码：${code}`);
    }
  }

  const peerLabel = role === "teacher" ? "学生" : "老师";
  const roleLabel = role === "teacher" ? "教师账号" : "学生账号";

  return (
    <div
      className="modal-mask"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" role="dialog" aria-label="个人与系统选单">
        <div className="ios-sheet-handle" aria-hidden="true" />

        <div className="modal-head">
          <h2>账户与系统选单</h2>
          <button type="button" className="icon-btn" aria-label="关闭选单" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {/* 账户与 6 位邀请码卡片 */}
        <div className="ios-group">
          {user ? (
            <>
              <div className="ios-row has-icon">
                <div className="ios-row-icon blue">
                  <UserCircle2 size={18} />
                </div>
                <div className="ios-row-main">
                  <span className="ios-row-title">
                    {user.displayName}（@{user.username}）
                  </span>
                  <span className="ios-row-sub">
                    {roleLabel} ·{" "}
                    {storageDriver === "postgres"
                      ? "云端 Postgres 同步"
                      : syncState === "syncing"
                        ? "正在同步…"
                        : "同服务实时互通"}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn-text"
                  onClick={() => {
                    onClose();
                    onOpenAuth();
                  }}
                >
                  管理
                </button>
              </div>

              <div className="ios-row">
                <div className="ios-row-main">
                  <span className="ios-row-sub">我的 6 位专属邀请码（发给{peerLabel}绑定）</span>
                  <span className="invite-hero-code">{user.inviteCode}</span>
                </div>
                <button
                  type="button"
                  className="btn-secondary sm"
                  onClick={() => void copyCode(user.inviteCode)}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? "已复制" : "复制"}
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              className="ios-row ios-row-btn has-icon"
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
            >
              <div className="ios-row-icon blue">
                <UserCircle2 size={18} />
              </div>
              <div className="ios-row-main">
                <span className="ios-row-title">登录 / 注册获取 6 位邀请码</span>
                <span className="ios-row-sub">
                  {role === "student"
                    ? "当前为本地体验模式，登录后可与老师实时同步错题"
                    : "登录后输入学生邀请码，实时查看并批改学生错题"}
                </span>
              </div>
              <span className="ios-row-trailing">
                <ChevronRight size={16} />
              </span>
            </button>
          )}
        </div>

        {/* 分组 1：师生绑定与角色切换 */}
        <div className="ios-section-header">身份与工作台</div>
        <div className="ios-group">
          <button
            type="button"
            className="ios-row ios-row-btn has-icon"
            onClick={() => {
              onClose();
              onOpenAuth();
            }}
          >
            <div className="ios-row-icon green">
              <Link2 size={17} />
            </div>
            <div className="ios-row-main">
              <span className="ios-row-title">师生绑定与邀请码</span>
              <span className="ios-row-sub">输入对方邀请码或查看绑定名单</span>
            </div>
            <span className="ios-row-trailing">
              {user ? `已绑 ${peers.length} 位${peerLabel}` : "未登录"}
              <ChevronRight size={16} />
            </span>
          </button>

          <Link
            href="/?switch=1"
            className="ios-row ios-row-btn has-icon"
            style={{ textDecoration: "none" }}
            onClick={onClose}
          >
            <div className="ios-row-icon indigo">
              <ArrowLeftRight size={17} />
            </div>
            <div className="ios-row-main">
              <span className="ios-row-title">返回客户端验证入口</span>
              <span className="ios-row-sub">切换学生端、教师端或家长端身份</span>
            </div>
            <span className="ios-row-trailing">
              <ChevronRight size={16} />
            </span>
          </Link>

          <Link
            href={role === "student" ? "/?client=teacher" : "/?client=student"}
            className="ios-row ios-row-btn has-icon"
            style={{ textDecoration: "none" }}
            onClick={onClose}
          >
            <div className="ios-row-icon blue">
              {role === "student" ? <UserCheck size={17} /> : <ArrowLeftRight size={17} />}
            </div>
            <div className="ios-row-main">
              <span className="ios-row-title">
                {role === "student" ? "前往教师工作台" : "前往学生学习台"}
              </span>
              <span className="ios-row-sub">
                {role === "student"
                  ? "使用受邀教师账号登录与批注派题"
                  : "使用受邀学生账号进入学习台"}
              </span>
            </div>
            <span className="ios-row-trailing">
              <ChevronRight size={16} />
            </span>
          </Link>

          <Link
            href="/?client=parent"
            className="ios-row ios-row-btn has-icon"
            style={{ textDecoration: "none" }}
            onClick={onClose}
          >
            <div className="ios-row-icon orange">
              <HeartHandshake size={17} />
            </div>
            <div className="ios-row-main">
              <span className="ios-row-title">前往家长陪伴端</span>
              <span className="ios-row-sub">凭 8 位查看码查阅学情周报（只读）</span>
            </div>
            <span className="ios-row-trailing">
              <ChevronRight size={16} />
            </span>
          </Link>
        </div>

        {/* 家长只读查看码管理（学生登录后专属） */}
        {role === "student" && user && (
          <>
            <div className="ios-section-header">家长陪伴只读码（与教师码隔离）</div>
            <div className="ios-group">
              {parentCode ? (
                <>
                  <div className="ios-row">
                    <div className="ios-row-main">
                      <span className="ios-row-sub">8 位家长只读查看码（不可改题/派题）</span>
                      <span className="invite-hero-code">{parentCode}</span>
                    </div>
                    <button
                      type="button"
                      className="btn-primary sm"
                      onClick={() => void copyParentLink(parentCode)}
                    >
                      <Copy size={14} />
                      复制链接
                    </button>
                  </div>
                  <div className="ios-row" style={{ justifyContent: "space-between", gap: 8 }}>
                    <button
                      type="button"
                      className="btn-secondary sm"
                      disabled={parentLoading}
                      onClick={() => void mutateParentCode("rotate")}
                    >
                      {parentLoading ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
                      刷新换码
                    </button>
                    <button
                      type="button"
                      className="btn-ghost-danger sm"
                      disabled={parentLoading}
                      onClick={() => void mutateParentCode("revoke")}
                    >
                      <ShieldOff size={14} />
                      关闭访问
                    </button>
                  </div>
                </>
              ) : (
                <div className="ios-row">
                  <div className="ios-row-main">
                    <span className="ios-row-title">生成家长只读查看码</span>
                    <span className="ios-row-sub">爸妈免注册看周报、帮打印本周错题重做卷</span>
                  </div>
                  <button
                    type="button"
                    className="btn-primary sm"
                    disabled={parentLoading}
                    onClick={() => void mutateParentCode("generate")}
                  >
                    {parentLoading ? <LoaderCircle size={14} className="spin" /> : "一键开启"}
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {/* 分组 2：AI 与外观 */}
        <div className="ios-section-header">外观与数据管理</div>
        <div className="ios-group">
          <div className="ios-row has-icon">
            <div className="ios-row-icon slate">
              {theme === "dark" ? <Moon size={16} /> : <Sun size={16} />}
            </div>
            <div className="ios-row-main">
              <span className="ios-row-title">外观模式</span>
            </div>
            <div className="ios-segmented auto" style={{ width: 132 }}>
              <button
                type="button"
                className={theme === "dark" ? "active" : ""}
                onClick={() => applyTheme("dark")}
              >
                深色
              </button>
              <button
                type="button"
                className={theme === "light" ? "active" : ""}
                onClick={() => applyTheme("light")}
              >
                浅色
              </button>
            </div>
          </div>

          <button
            type="button"
            className="ios-row ios-row-btn has-icon"
            onClick={() => {
              onClose();
              onOpenSettings();
            }}
          >
            <div className="ios-row-icon orange">
              <KeyRound size={17} />
            </div>
            <div className="ios-row-main">
              <span className="ios-row-title">
                {hasServerKey ? "数据备份与高级引擎设置" : "AI 引擎配置与数据备份"}
              </span>
              <span className="ios-row-sub">
                {hasServerKey
                  ? "导出/恢复学习备份，或展开自定义引擎接口"
                  : "配置自有 API Key、模型或导入导出备份"}
              </span>
            </div>
            <span className="ios-row-trailing">
              {isLiveAi ? (hasServerKey ? "引擎在线" : modelName) : "演示模式"}
              <ChevronRight size={16} />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
