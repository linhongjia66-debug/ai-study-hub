"use client";

import { useRef, useState } from "react";
import {
  ArrowUp,
  Camera,
  Compass,
  FileSpreadsheet,
  ImagePlus,
  Plus,
  X,
  Zap,
} from "lucide-react";
import { compressImageFile } from "@/lib/image-utils";
import { LiquidGlassSurface } from "./LiquidGlassSurface";
import type { TutorMode } from "@/types/study";

interface HomeLaunchpadProps {
  studentName?: string;
  isLiveAi: boolean;
  onQuickAsk: (payload: { text: string; mode: TutorMode; imageDataUrl?: string }) => void;
  onOpenScan: () => void;
  onOpenPaper: () => void;
  onNotify: (msg: string) => void;
}

export function HomeLaunchpad({
  studentName,
  isLiveAi,
  onQuickAsk,
  onOpenScan,
  onOpenPaper,
  onNotify,
}: HomeLaunchpadProps) {
  const [promptText, setPromptText] = useState("");
  const [mode, setMode] = useState<TutorMode>("step_by_step");
  const [attachedImg, setAttachedImg] = useState("");
  const [compressing, setCompressing] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function handleAttachFile(file: File | null) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      onNotify("仅支持上传图片格式（JPG / PNG / WebP）。");
      return;
    }
    setCompressing(true);
    try {
      const compressed = await compressImageFile(file, 1280, 0.78);
      setAttachedImg(compressed.dataUrl);
      setAttachMenuOpen(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "图片读取失败，请重试");
    } finally {
      setCompressing(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleAttachFile(file);
        }
        return;
      }
    }
  }

  function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault();
    const cleanText = promptText.trim();
    if (!cleanText && !attachedImg) {
      onNotify("输入一道题目、粘贴截图，或点左侧 + 拍照录错。");
      return;
    }
    onQuickAsk({
      text: cleanText,
      mode,
      imageDataUrl: attachedImg || undefined,
    });
    setPromptText("");
    setAttachedImg("");
    setAttachMenuOpen(false);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSubmit();
    }
  }

  const canSend = Boolean(promptText.trim() || attachedImg);

  return (
    <div className="gpt-home-stage">
      {/* Gemini 风格柔光氛围背景光 */}
      <div className="gemini-ambient-field" aria-hidden="true">
        <div className="gemini-orb gemini-orb-blue" />
        <div className="gemini-orb gemini-orb-cyan" />
        <div className="gemini-orb gemini-orb-indigo" />
        <div className="gemini-orb gemini-orb-rose" />
      </div>

      <div className="gpt-home-center">
        {/* ChatGPT 极简居中主标题（桌面与输入框一体居中，手机端独立悬于上中部） */}
        <div className="gpt-home-hero">
          <h1 className="gpt-home-headline">
            {studentName ? `${studentName}，今天想攻克哪道题？` : "今天想攻克哪道题？"}
          </h1>
        </div>

        {/* ChatGPT 圆角液态玻璃对话框（桌面紧随标题居中，手机端自动贴底停靠） */}
        <div className="gpt-home-composer-wrap">
          <LiquidGlassSurface
            radius={28}
            glassThickness={58}
            bezelWidth={26}
            ior={2.2}
            scaleRatio={0.85}
            blurAmount={1.8}
            specularOpacity={0.44}
            specularSaturation={2.8}
            className="gpt-home-composer-glass"
          >
            <form onSubmit={handleSubmit} className="gpt-home-composer-form">
              {attachedImg && (
                <div className="gpt-home-thumb-row">
                  <div className="gpt-home-thumb-box">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={attachedImg} alt="待解析题目截图" />
                    <button
                      type="button"
                      aria-label="移除附带图片"
                      className="gpt-home-thumb-remove"
                      onClick={() => setAttachedImg("")}
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              )}

              <textarea
                rows={2}
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={handleKeyDown}
                placeholder="拍题、粘贴截图，或直接输入任何错题…"
                className="gpt-home-textarea"
              />

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleAttachFile(e.target.files?.[0] || null)}
              />

              <div className="gpt-home-composer-bar">
                <div className="gpt-home-composer-tools">
                  <div className="gpt-home-plus-anchor">
                    <button
                      type="button"
                      className="gpt-home-icon-circle"
                      aria-label="添加图片或试卷"
                      aria-expanded={attachMenuOpen}
                      title="拍照录错 / 传整卷 / 附图提问"
                      onClick={() => setAttachMenuOpen((v) => !v)}
                    >
                      <Plus size={18} />
                    </button>

                    {attachMenuOpen && (
                      <div className="gpt-home-attach-popover" role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAttachMenuOpen(false);
                            onOpenScan();
                          }}
                        >
                          <Camera size={15} />
                          <span>拍照切题录错</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAttachMenuOpen(false);
                            onOpenPaper();
                          }}
                        >
                          <FileSpreadsheet size={15} />
                          <span>上传整张试卷分析</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={compressing}
                          onClick={() => fileInputRef.current?.click()}
                        >
                          <ImagePlus size={15} />
                          <span>{compressing ? "正在压缩图片…" : "本地选择题目截图"}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className="gpt-home-tool-chip"
                    onClick={onOpenScan}
                  >
                    <Camera size={14} />
                    <span>拍题</span>
                  </button>

                  <button
                    type="button"
                    className="gpt-home-tool-chip"
                    onClick={onOpenPaper}
                  >
                    <FileSpreadsheet size={14} />
                    <span>传试卷</span>
                  </button>

                  <button
                    type="button"
                    className="gpt-home-tool-chip is-mode"
                    onClick={() =>
                      setMode((prev) =>
                        prev === "step_by_step" ? "direct_answer" : "step_by_step"
                      )
                    }
                    title="点击切换辅导模式"
                  >
                    {mode === "step_by_step" ? <Compass size={14} /> : <Zap size={14} />}
                    <span>{mode === "step_by_step" ? "一步一步教" : "一键解答"}</span>
                  </button>
                </div>

                <div className="gpt-home-composer-right">
                  {!isLiveAi && <span className="gpt-home-demo-tag">演示</span>}
                  <button
                    type="submit"
                    disabled={!canSend}
                    aria-label="发送并开始解析"
                    className={`gpt-home-send-btn ${canSend ? "ready" : ""}`}
                  >
                    <ArrowUp size={17} strokeWidth={2.5} />
                  </button>
                </div>
              </div>
            </form>
          </LiquidGlassSurface>
        </div>
      </div>
    </div>
  );
}
