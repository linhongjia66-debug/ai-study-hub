"use client";

import { useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Download,
  KeyRound,
  LoaderCircle,
  RotateCcw,
  Upload,
  X,
} from "lucide-react";
import { buildAiRequestHeaders } from "@/lib/ai-headers";
import {
  DEFAULT_SETTINGS,
  PEN_CONVENTION_LABEL,
  type AiSettings,
  type PenConvention,
} from "@/types/study";

export function SettingsModal({
  settings,
  hasServerKey,
  onSave,
  onExport,
  onImport,
  onReset,
  onClose,
}: {
  settings: AiSettings;
  hasServerKey: boolean;
  onSave: (next: AiSettings) => void;
  onExport: () => void;
  onImport: (rawJson: string) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<AiSettings>({ ...settings });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  async function runTest() {
    if (testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/ai/test", {
        method: "POST",
        headers: buildAiRequestHeaders(form),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        models?: string[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "连接验证失败");
      }
      setTestResult({
        ok: true,
        text: `连接成功！检测到 ${data.models?.length || 0} 个可用模型。`,
      });
    } catch (e) {
      setTestResult({
        ok: false,
        text: e instanceof Error ? e.message : "连接测试失败",
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div
      className="modal-mask"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card wide" role="dialog" aria-modal="true" aria-label="AI 引擎与数据备份设置">
        <div className="ios-sheet-handle" aria-hidden="true" />
        <div className="modal-head">
          <div>
            <h2>{hasServerKey ? "学习偏好与系统设置" : "学习偏好、AI 引擎与备份"}</h2>
            <p className="meta-muted">
              {hasServerKey
                ? "笔迹颜色约定、数据备份与可选高级引擎设置"
                : "笔迹颜色约定、数据备份与 OpenAI 兼容接口配置"}
            </p>
          </div>
          <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="stack-sm">
          <h3>拍题笔迹颜色约定</h3>
          <p className="meta-muted">
            用于拍照识题时区分“原答案”与“红/蓝笔订正”，切换后立即生效并自动保存。
          </p>
          <div className="ios-group">
            {(Object.keys(PEN_CONVENTION_LABEL) as PenConvention[]).map((k) => {
              const currentPen = form.penConvention || "black_answer_red_correction";
              const selected = currentPen === k;
              return (
                <button
                  key={k}
                  type="button"
                  className="ios-row ios-row-btn"
                  onClick={() => {
                    const nextSettings: AiSettings = {
                      ...form,
                      penConvention: k,
                    };
                    setForm(nextSettings);
                    onSave(nextSettings);
                  }}
                >
                  <div className="ios-row-main">
                    <span className="ios-row-title">{PEN_CONVENTION_LABEL[k]}</span>
                  </div>
                  {selected && (
                    <span className="ios-row-trailing" style={{ color: "var(--brand)" }}>
                      <Check size={18} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="settings-divider" />

        {hasServerKey && (
          <div className="alert ok">
            <div>
              在线 AI 引擎已就绪（服务端托管，免个人配置与充值）。如非管理员调试，无需修改下方高级接口配置。
            </div>
            {form.apiKey && (
              <div style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="btn-secondary sm"
                  onClick={() => {
                    setForm((f) => ({ ...f, apiKey: "" }));
                    setTestResult(null);
                  }}
                >
                  清空本地自定义 Key，恢复默认在线引擎
                </button>
              </div>
            )}
          </div>
        )}

        <div className="stack-sm">
          <h3>学习数据备份（错题本与练习记录）</h3>
          <p className="meta-muted">
            所有错题、拍照压缩原图与问答历史保存在本机 IndexedDB 中，可随时导出 JSON 备份迁移。
          </p>
          <input
            ref={importRef}
            type="file"
            accept="application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const reader = new FileReader();
              reader.onload = () => onImport(String(reader.result || ""));
              reader.readAsText(f);
              e.target.value = "";
            }}
          />
          <div className="row-actions" style={{ flexWrap: "wrap" }}>
            <button type="button" className="btn-secondary sm" onClick={onExport}>
              <Download size={15} />
              导出 JSON 备份
            </button>
            <button
              type="button"
              className="btn-secondary sm"
              onClick={() => importRef.current?.click()}
            >
              <Upload size={15} />
              导入恢复备份
            </button>
            <button type="button" className="btn-ghost-danger sm" onClick={onReset}>
              <RotateCcw size={15} />
              重置示例数据
            </button>
          </div>
        </div>

        <div className="settings-divider" />

        <details className="advanced-engine-fold" open={!hasServerKey || Boolean(form.apiKey)}>
          <summary>
            <strong>高级：自定义 AI 引擎与 API Key（选填，供管理员/自备 Key 调试）</strong>
          </summary>

          <div className="stack-md" style={{ marginTop: 14 }}>
            <div className="field">
              <span>一键填入常用模型预设</span>
              <div className="row-actions" style={{ flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn-ghost sm"
                  onClick={() => {
                    setForm((f) => ({
                      ...f,
                      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
                      visionModel: "qwen3-vl-plus",
                      chatModel: "qwen-plus",
                    }));
                    setTestResult(null);
                  }}
                >
                  阿里云百炼 · 通义千问（推荐）
                </button>
                <button
                  type="button"
                  className="btn-secondary sm"
                  onClick={() => {
                    setForm((f) => ({
                      ...f,
                      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
                      visionModel: "qwen3.8-flash",
                      chatModel: "qwen3.8-flash",
                    }));
                    setTestResult(null);
                  }}
                >
                  通义千问 · 极速超省版
                </button>
              </div>
            </div>

            <label className="field">
              <span>自定义 API Key（留空则使用服务端默认引擎）</span>
              <input
                type="password"
                autoComplete="off"
                value={form.apiKey}
                onChange={(e) => setForm((f) => ({ ...f, apiKey: e.target.value }))}
                placeholder="sk-..."
              />
              <small>密钥仅保存在你当前浏览器的本地存储中，导出 JSON 备份时会自动剥离。</small>
            </label>

            <div className="grid-2">
              <label className="field">
                <span>视觉识卷模型（拍照读图）</span>
                <input
                  value={form.visionModel}
                  onChange={(e) => setForm((f) => ({ ...f, visionModel: e.target.value }))}
                  placeholder={DEFAULT_SETTINGS.visionModel}
                />
              </label>
              <label className="field">
                <span>问答与出题模型</span>
                <input
                  value={form.chatModel}
                  onChange={(e) => setForm((f) => ({ ...f, chatModel: e.target.value }))}
                  placeholder={DEFAULT_SETTINGS.chatModel}
                />
              </label>
            </div>

            <label className="field">
              <span>API Base URL（兼容任意 OpenAI 格式网关）</span>
              <input
                value={form.baseUrl}
                onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))}
                placeholder={DEFAULT_SETTINGS.baseUrl}
              />
            </label>

            {testResult && (
              <div className={`alert ${testResult.ok ? "ok" : "error"}`}>{testResult.text}</div>
            )}

            <div className="row-actions" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
              <button type="button" className="btn-secondary" disabled={testing} onClick={runTest}>
                {testing ? <LoaderCircle size={16} className="spin" /> : <KeyRound size={16} />}
                测试接口连接
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  onSave({
                    apiKey: form.apiKey.trim(),
                    baseUrl: form.baseUrl.trim() || DEFAULT_SETTINGS.baseUrl,
                    visionModel: form.visionModel.trim() || DEFAULT_SETTINGS.visionModel,
                    chatModel: form.chatModel.trim() || DEFAULT_SETTINGS.chatModel,
                    penConvention: form.penConvention || DEFAULT_SETTINGS.penConvention,
                  });
                  onClose();
                }}
              >
                <CheckCircle2 size={16} />
                保存配置
              </button>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}
