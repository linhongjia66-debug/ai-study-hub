"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  Check,
  ChevronRight,
  Copy,
  KeyRound,
  Link2,
  Moon,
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
  modelName: string;
  syncState?: "local" | "syncing" | "synced";
  onOpenAuth: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}) {
  const [theme, setTheme] = useState<AppTheme>("dark");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setTheme(readStoredTheme());
    return subscribeThemeChange(setTheme);
  }, []);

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
            href={role === "student" ? "/teacher" : "/"}
            className="ios-row ios-row-btn has-icon"
            style={{ textDecoration: "none" }}
            onClick={onClose}
          >
            <div className="ios-row-icon indigo">
              {role === "student" ? <UserCheck size={17} /> : <ArrowLeftRight size={17} />}
            </div>
            <div className="ios-row-main">
              <span className="ios-row-title">
                {role === "student" ? "进入教师工作台" : "返回学生端"}
              </span>
              <span className="ios-row-sub">
                {role === "student"
                  ? "查看学情简报、复核批注与派题"
                  : "切回拍题搜题与错题学习台"}
              </span>
            </div>
            <span className="ios-row-trailing">
              <ChevronRight size={16} />
            </span>
          </Link>
        </div>

        {/* 分组 2：AI 与外观 */}
        <div className="ios-section-header">AI 与外观</div>
        <div className="ios-group">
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
              <span className="ios-row-title">DeepSeek API 与备份</span>
              <span className="ios-row-sub">配置 API Key、模型或导入导出数据</span>
            </div>
            <span className="ios-row-trailing">
              {isLiveAi ? modelName : "演示模式"}
              <ChevronRight size={16} />
            </span>
          </button>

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
        </div>
      </div>
    </div>
  );
}
