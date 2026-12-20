"use client";

import { useEffect, useState } from "react";
import {
  Ban,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from "lucide-react";
import type { BoundPeer, PendingStudentRequest } from "@/types/study";

interface TeacherStudentsModalProps {
  teacherInviteCode: string;
  peers: BoundPeer[];
  pendingRequests: PendingStudentRequest[];
  onUpdated: (peers: BoundPeer[], pendingRequests: PendingStudentRequest[]) => void;
  onSelectStudent: (studentId: string) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

type ModalTab = "create" | "manage";

function generateReadablePassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  let out = "";
  for (let i = 0; i < 4; i++) {
    out += letters[Math.floor(Math.random() * letters.length)];
  }
  for (let i = 0; i < 4; i++) {
    out += digits[Math.floor(Math.random() * digits.length)];
  }
  return out;
}

export function TeacherStudentsModal({
  teacherInviteCode,
  peers,
  pendingRequests,
  onUpdated,
  onSelectStudent,
  onClose,
  onNotify,
}: TeacherStudentsModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>(
    pendingRequests.length > 0 && peers.length > 0 ? "manage" : "create"
  );
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState(() => generateReadablePassword());
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [justCreated, setJustCreated] = useState<{
    displayName: string;
    username: string;
    password: string;
  } | null>(null);

  const [busyId, setBusyId] = useState("");
  const [resetTargetId, setResetTargetId] = useState("");
  const [resetPasswordDraft, setResetPasswordDraft] = useState("");
  const [resetDoneInfo, setResetDoneInfo] = useState<{
    displayName: string;
    username: string;
    password: string;
  } | null>(null);
  const [manageError, setManageError] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  function buildShareMessage(info: {
    displayName: string;
    username: string;
    password: string;
  }): string {
    const origin =
      typeof window !== "undefined" && window.location.origin
        ? window.location.origin
        : "https://aistudyhub.dpdns.org";
    return [
      `【析点 · Dot】${info.displayName} 的学生账号已开通`,
      `访问网址：${origin}`,
      `登录账号：${info.username}`,
      `登录密码：${info.password}`,
      `打开网址后选择「学生端」，直接输入账号和密码即可使用。`,
    ].join("\n");
  }

  async function copyText(text: string, tip: string) {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(tip);
    } catch {
      onNotify("复制失败，请手动长按选中复制。");
    }
  }

  async function handleCreateStudent(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setCreateError("");
    setCreating(true);

    try {
      const res = await fetch("/api/teacher/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim(),
          username: username.trim(),
          password: password.trim(),
        }),
      });
      const json = (await res.json()) as {
        user?: { displayName: string; username: string };
        peers?: BoundPeer[];
        pendingRequests?: PendingStudentRequest[];
        error?: string;
      };
      if (!res.ok || !json.user) {
        throw new Error(json.error || "创建学生账号失败");
      }

      const createdInfo = {
        displayName: json.user.displayName,
        username: json.user.username,
        password: password.trim(),
      };
      setJustCreated(createdInfo);
      setDisplayName("");
      setUsername("");
      setPassword(generateReadablePassword());
      onUpdated(json.peers || peers, json.pendingRequests || pendingRequests);
      onNotify(`已为 ${createdInfo.displayName} 开通学生账号并完成绑定。`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "创建失败，请检查输入");
    } finally {
      setCreating(false);
    }
  }

  async function handleReviewRequest(studentId: string, decision: "approve" | "reject") {
    if (busyId) return;
    setBusyId(studentId);
    setManageError("");
    try {
      const res = await fetch(`/api/teacher/students/${encodeURIComponent(studentId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: decision }),
      });
      const json = (await res.json()) as {
        peers?: BoundPeer[];
        pendingRequests?: PendingStudentRequest[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "审批操作失败");
      }
      onUpdated(json.peers || peers, json.pendingRequests || []);
      onNotify(decision === "approve" ? "已确认通过，该学生现在可以登录使用。" : "已拒绝该入班申请。");
    } catch (err) {
      setManageError(err instanceof Error ? err.message : "审批失败，请稍后重试");
    } finally {
      setBusyId("");
    }
  }

  async function handleToggleStatus(peer: BoundPeer) {
    if (busyId) return;
    const nextStatus = peer.status === "disabled" ? "active" : "disabled";
    setBusyId(peer.id);
    setManageError("");
    try {
      const res = await fetch(`/api/teacher/students/${encodeURIComponent(peer.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "setStatus", status: nextStatus }),
      });
      const json = (await res.json()) as {
        peers?: BoundPeer[];
        pendingRequests?: PendingStudentRequest[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "状态更新失败");
      }
      onUpdated(json.peers || peers, json.pendingRequests || pendingRequests);
      onNotify(
        nextStatus === "disabled"
          ? `已暂停 ${peer.displayName} 的登录权限。`
          : `已恢复 ${peer.displayName} 的登录权限。`
      );
    } catch (err) {
      setManageError(err instanceof Error ? err.message : "更新失败");
    } finally {
      setBusyId("");
    }
  }

  async function handleResetPassword(peer: BoundPeer) {
    const cleanPwd = resetPasswordDraft.trim();
    if (!cleanPwd || cleanPwd.length < 4 || busyId) {
      setManageError("新密码至少需要 4 位字符");
      return;
    }
    setBusyId(peer.id);
    setManageError("");
    try {
      const res = await fetch(`/api/teacher/students/${encodeURIComponent(peer.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resetPassword", newPassword: cleanPwd }),
      });
      const json = (await res.json()) as {
        peers?: BoundPeer[];
        pendingRequests?: PendingStudentRequest[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "重置密码失败");
      }
      setResetDoneInfo({
        displayName: peer.displayName,
        username: peer.username,
        password: cleanPwd,
      });
      setResetTargetId("");
      setResetPasswordDraft("");
      onUpdated(json.peers || peers, json.pendingRequests || pendingRequests);
      onNotify(`已重置 ${peer.displayName} 的登录密码。`);
    } catch (err) {
      setManageError(err instanceof Error ? err.message : "重置密码失败");
    } finally {
      setBusyId("");
    }
  }

  return (
    <div
      className="modal-mask"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-card wide teacher-stu-modal"
        role="dialog"
        aria-modal="true"
        aria-label="学生账号开通与审批管理"
      >
        <div className="ios-sheet-handle" aria-hidden="true" />
        <div className="modal-head">
          <div>
            <h2>学生账号开通与管理</h2>
            <p className="meta-muted">
              直接创建账号密码发给学生，或审批凭老师专属码提交的入班申请
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭学生账号管理"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <div className="teacher-stu-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "create"}
            className={activeTab === "create" ? "active" : ""}
            onClick={() => setActiveTab("create")}
          >
            <UserPlus size={15} />
            <span>直接开通账号</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "manage"}
            className={activeTab === "manage" ? "active" : ""}
            onClick={() => setActiveTab("manage")}
          >
            <Users size={15} />
            <span>学生列表与审批（{peers.length}）</span>
            {pendingRequests.length > 0 && (
              <span className="teacher-stu-pill-alert">{pendingRequests.length} 待确认</span>
            )}
          </button>
        </div>

        <div className="modal-body teacher-stu-body">
          {activeTab === "create" ? (
            <div className="stack-md">
              {justCreated && (
                <div className="teacher-stu-created-box">
                  <div className="teacher-stu-created-head">
                    <span className="teacher-stu-created-title">
                      <CheckCircle2 size={16} />
                      <span>已为 {justCreated.displayName} 开通账号</span>
                    </span>
                    <button
                      type="button"
                      className="btn-primary sm"
                      onClick={() =>
                        void copyText(
                          buildShareMessage(justCreated),
                          "已复制账号、密码与登录网址，可直接发给学生。"
                        )
                      }
                    >
                      <Copy size={14} />
                      复制发给学生
                    </button>
                  </div>
                  <div className="teacher-stu-cred-grid">
                    <div>
                      <span>登录账号</span>
                      <strong>{justCreated.username}</strong>
                    </div>
                    <div>
                      <span>初始密码</span>
                      <strong>{justCreated.password}</strong>
                    </div>
                  </div>
                </div>
              )}

              <form className="stack-sm" onSubmit={handleCreateStudent}>
                <label className="field">
                  <span>学生姓名 / 称呼</span>
                  <input
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="例如：张小明"
                    maxLength={32}
                  />
                </label>

                <label className="field">
                  <span>学生登录账号</span>
                  <input
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="字母/数字/中文，如 zhangxm2026"
                    maxLength={32}
                    autoComplete="off"
                  />
                </label>

                <label className="field">
                  <span>初始登录密码</span>
                  <div className="teacher-stu-pwd-row">
                    <input
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="至少 4 位密码"
                      maxLength={64}
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      className="btn-secondary sm"
                      onClick={() => setPassword(generateReadablePassword())}
                      title="随机生成一组好记密码"
                    >
                      <RefreshCw size={14} />
                      随机
                    </button>
                  </div>
                </label>

                {createError && <div className="alert error">{createError}</div>}

                <button
                  type="submit"
                  className="btn-primary"
                  disabled={creating || !displayName.trim() || !username.trim() || !password.trim()}
                >
                  {creating ? <LoaderCircle size={16} className="spin" /> : <UserPlus size={16} />}
                  <span>创建账号并自动绑定到名下</span>
                </button>
              </form>

              <div className="teacher-stu-hint-card">
                <ShieldCheck size={15} />
                <span>
                  你也可以把老师专属码 <strong>{teacherInviteCode}</strong> 发给学生自主申请，申请提交后须在「学生列表与审批」中经你确认通过才可登录。
                </span>
              </div>
            </div>
          ) : (
            <div className="stack-md">
              {manageError && <div className="alert error">{manageError}</div>}

              {resetDoneInfo && (
                <div className="teacher-stu-created-box">
                  <div className="teacher-stu-created-head">
                    <span className="teacher-stu-created-title">
                      <KeyRound size={15} />
                      <span>{resetDoneInfo.displayName} 密码已重置</span>
                    </span>
                    <button
                      type="button"
                      className="btn-primary sm"
                      onClick={() =>
                        void copyText(
                          buildShareMessage(resetDoneInfo),
                          "已复制新密码与登录信息，可发给学生。"
                        )
                      }
                    >
                      <Copy size={14} />
                      复制新账密
                    </button>
                  </div>
                  <div className="teacher-stu-cred-grid">
                    <div>
                      <span>账号</span>
                      <strong>{resetDoneInfo.username}</strong>
                    </div>
                    <div>
                      <span>新密码</span>
                      <strong>{resetDoneInfo.password}</strong>
                    </div>
                  </div>
                </div>
              )}

              {pendingRequests.length > 0 && (
                <section className="teacher-stu-section">
                  <div className="teacher-stu-section-head">
                    <h4>待确认入班申请（{pendingRequests.length}）</h4>
                    <span>确认前学生无法登录</span>
                  </div>
                  <div className="teacher-stu-list">
                    {pendingRequests.map((req) => (
                      <div key={req.id} className="teacher-stu-item pending">
                        <div className="teacher-stu-item-main">
                          <strong>{req.displayName}</strong>
                          <span>
                            @{req.username} · {new Date(req.createdAt).toLocaleDateString("zh-CN")} 申请
                          </span>
                        </div>
                        <div className="teacher-stu-item-actions">
                          <button
                            type="button"
                            className="btn-primary sm"
                            disabled={busyId === req.id}
                            onClick={() => void handleReviewRequest(req.id, "approve")}
                          >
                            {busyId === req.id ? (
                              <LoaderCircle size={13} className="spin" />
                            ) : (
                              <Check size={13} />
                            )}
                            通过
                          </button>
                          <button
                            type="button"
                            className="btn-secondary sm"
                            disabled={busyId === req.id}
                            onClick={() => void handleReviewRequest(req.id, "reject")}
                          >
                            <XCircle size={13} />
                            拒绝
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="teacher-stu-section">
                <div className="teacher-stu-section-head">
                  <h4>已绑定学生账号（{peers.length}）</h4>
                  <span>可随时重置密码或停用</span>
                </div>
                {peers.length === 0 ? (
                  <div className="teacher-stu-empty">
                    <span>暂无已开通学生，点击上方「直接开通账号」即可为学生创建账号密码。</span>
                  </div>
                ) : (
                  <div className="teacher-stu-list">
                    {peers.map((peer) => {
                      const isDisabled = peer.status === "disabled";
                      const isResetting = resetTargetId === peer.id;
                      return (
                        <div key={peer.id} className="teacher-stu-item">
                          <div className="teacher-stu-item-top">
                            <div className="teacher-stu-item-main">
                              <div className="teacher-stu-name-line">
                                <strong>{peer.displayName}</strong>
                                <span className={`badge ${isDisabled ? "warn" : "ok"}`}>
                                  {isDisabled ? "已停用" : "正常"}
                                </span>
                              </div>
                              <span>
                                @{peer.username} · 错题 {peer.mistakeCount ?? 0} 道
                              </span>
                            </div>
                            <div className="teacher-stu-item-actions">
                              <button
                                type="button"
                                className="btn-secondary sm"
                                onClick={() => {
                                  onSelectStudent(peer.id);
                                  onClose();
                                }}
                              >
                                查看学情
                              </button>
                              <button
                                type="button"
                                className="btn-secondary sm"
                                onClick={() => {
                                  if (isResetting) {
                                    setResetTargetId("");
                                    setResetPasswordDraft("");
                                  } else {
                                    setResetTargetId(peer.id);
                                    setResetPasswordDraft(generateReadablePassword());
                                  }
                                }}
                              >
                                <KeyRound size={13} />
                                改密
                              </button>
                              <button
                                type="button"
                                className="btn-secondary sm"
                                disabled={busyId === peer.id}
                                onClick={() => void handleToggleStatus(peer)}
                              >
                                <Ban size={13} />
                                {isDisabled ? "恢复" : "停用"}
                              </button>
                            </div>
                          </div>

                          {isResetting && (
                            <div className="teacher-stu-reset-bar">
                              <input
                                value={resetPasswordDraft}
                                onChange={(e) => setResetPasswordDraft(e.target.value)}
                                placeholder="输入新密码（至少 4 位）"
                              />
                              <button
                                type="button"
                                className="btn-primary sm"
                                disabled={busyId === peer.id}
                                onClick={() => void handleResetPassword(peer)}
                              >
                                保存新密码
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
