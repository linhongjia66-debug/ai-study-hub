"use client";

import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Check,
  CheckCircle2,
  Compass,
  ImagePlus,
  LoaderCircle,
  Sparkles,
  Trash2,
  Upload,
  Zap,
} from "lucide-react";
import { buildAiRequestHeaders } from "@/lib/ai-headers";
import { compressImageFile } from "@/lib/image-utils";
import { MathMarkdown } from "./MathMarkdown";
import {
  ERROR_TYPES,
  SUBJECTS,
  type AiSettings,
  type ErrorType,
  type MistakeItem,
  type ScannedCandidate,
  type Subject,
  type TutorMode,
} from "@/types/study";

function buildDemoSampleSheetDataUrl(): string {
  const canvas = document.createElement("canvas");
  canvas.width = 1000;
  canvas.height = 560;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#fbfdfc";
  ctx.strokeStyle = "#d0dcd8";
  ctx.lineWidth = 2;
  ctx.fillRect(28, 28, 944, 504);
  ctx.strokeRect(28, 28, 944, 504);

  ctx.fillStyle = "#14222b";
  ctx.font = "bold 28px 'Microsoft YaHei', sans-serif";
  ctx.fillText("高一物理周测作业（演示样例）", 58, 84);

  ctx.strokeStyle = "#dce4e1";
  ctx.beginPath();
  ctx.moveTo(58, 104);
  ctx.lineTo(940, 104);
  ctx.stroke();

  ctx.font = "22px 'Microsoft YaHei', sans-serif";
  ctx.fillText("1. 木块静止在倾角为 θ 的粗糙斜面上，若用沿斜面向上的较小拉力 F 拉木块，", 58, 156);
  ctx.fillText("   木块仍保持静止，则木块所受静摩擦力的方向（   ）。", 58, 192);

  ctx.fillStyle = "#b4322a";
  ctx.font = "bold 21px 'Microsoft YaHei', sans-serif";
  ctx.fillText("学生手写答案：一定沿斜面向下   [批改：× 错]", 82, 236);

  ctx.fillStyle = "#14222b";
  ctx.font = "22px 'Microsoft YaHei', sans-serif";
  ctx.fillText("2. 物体从静止开始做匀加速直线运动，第 1 s 内位移为 2 m，求第 3 s 内的位移。", 58, 316);

  ctx.fillStyle = "#b4322a";
  ctx.font = "bold 21px 'Microsoft YaHei', sans-serif";
  ctx.fillText("学生手写解答：x = 2 × 3² = 18 m   [批改：× 错]", 82, 360);

  ctx.fillStyle = "#647782";
  ctx.font = "16px 'Microsoft YaHei', sans-serif";
  ctx.fillText("说明：本图为脱敏高一物理作业样卷，可直接测试拍照识卷与自动提取错题。", 58, 488);

  return canvas.toDataURL("image/jpeg", 0.92);
}

export function ScanWorkspace({
  settings,
  hasServerKey,
  onSaveMistakes,
  onAskCandidate,
  onNotify,
}: {
  settings: AiSettings;
  hasServerKey: boolean;
  onSaveMistakes: (items: MistakeItem[]) => void;
  onAskCandidate: (candidate: ScannedCandidate, mode: TutorMode, imageDataUrl?: string) => void;
  onNotify: (msg: string) => void;
}) {
  const [imageDataUrl, setImageDataUrl] = useState("");
  const [imageMeta, setImageMeta] = useState("");
  const [subjectHint, setSubjectHint] = useState("自动识别");
  const [sourceLabel, setSourceLabel] = useState("");
  const [extraNote, setExtraNote] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [scanNotice, setScanNotice] = useState("");
  const [candidates, setCandidates] = useState<ScannedCandidate[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  async function handleFile(file: File) {
    if (!file.type.startsWith("image/")) {
      setScanError("请上传 JPG、PNG 或 WebP 格式的作业/试卷照片。");
      return;
    }
    setScanError("");
    setScanNotice("");
    try {
      const compressed = await compressImageFile(file);
      setImageDataUrl(compressed.dataUrl);
      setImageMeta(`${file.name} · ${compressed.width}×${compressed.height} · 约 ${compressed.sizeKb} KB`);
      if (!sourceLabel) {
        const cleanName = file.name.replace(/\.[^.]+$/, "");
        setSourceLabel(cleanName.slice(0, 30));
      }
      setCandidates([]);
    } catch (e) {
      setScanError(e instanceof Error ? e.message : "读取照片失败");
    }
  }

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void handleFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  function loadDemoImage() {
    setImageDataUrl(buildDemoSampleSheetDataUrl());
    setImageMeta("演示作业样卷（2 道高一物理错题）");
    setSubjectHint("物理");
    setSourceLabel("高一物理周测（演示样卷）");
    setScanError("");
    setScanNotice("");
    setCandidates([]);
  }

  async function runScan() {
    if (!imageDataUrl || scanning) return;
    setScanning(true);
    setScanError("");
    setScanNotice("");
    try {
      const res = await fetch("/api/ai/scan", {
        method: "POST",
        headers: buildAiRequestHeaders(settings),
        body: JSON.stringify({
          imageDataUrl,
          subjectHint,
          extraNote: extraNote.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        items?: ScannedCandidate[];
        notice?: string;
        error?: string;
      };
      if (!res.ok || !data.items) {
        throw new Error(data.error || "识别失败，请重试");
      }
      setCandidates(data.items);
      if (data.notice) setScanNotice(data.notice);
      onNotify(`识别完成，共提取 ${data.items.length} 道题目，请核对后存入错题本。`);
    } catch (e) {
      setScanError(e instanceof Error ? e.message : "识卷请求失败");
    } finally {
      setScanning(false);
    }
  }

  function updateCandidate(tempId: string, patch: Partial<ScannedCandidate>) {
    setCandidates((prev) => prev.map((c) => (c.tempId === tempId ? { ...c, ...patch } : c)));
  }

  function commitSelectedToMistakeBook() {
    const picked = candidates.filter((c) => c.selected);
    if (!picked.length) {
      onNotify("请先勾选至少一道要记入错题本的题目。");
      return;
    }
    const nowIso = new Date().toISOString();
    const newItems: MistakeItem[] = picked.map((c, idx) => ({
      id: `m-${Date.now()}-${idx}`,
      subject: c.subject,
      topic: c.topic,
      stem: c.stem,
      studentAnswer: c.studentAnswer,
      correctAnswer: c.correctAnswer,
      analysis: c.analysis,
      errorType: c.errorType,
      errorReason: c.errorReason,
      sourceLabel: sourceLabel.trim() || `拍照上传 · ${new Date().toLocaleDateString("zh-CN")}`,
      sourceImageDataUrl: imageDataUrl,
      status: "unreviewed",
      practiceCount: 0,
      correctCount: 0,
      createdAt: nowIso,
    }));
    onSaveMistakes(newItems);
    setCandidates([]);
    setImageDataUrl("");
    setImageMeta("");
    setExtraNote("");
  }

  const isLiveAi = !!settings.apiKey.trim() || hasServerKey;

  return (
    <div className="stack-lg">
      <section className="panel hero-strip">
        <div>
          <h2>拍作业 / 拍试卷，自动提取错题</h2>
          <p>
            手机可直接调起相机拍摄，电脑支持拖拽或按 <kbd>Ctrl + V</kbd> 粘贴截图。
            {isLiveAi
              ? ` 当前将调用 DeepSeek 视觉模型（${settings.visionModel}）自动拆题并归档错因。`
              : " 当前为无 Key 演示模式，可直接加载示例作业体验全流程，或右上角填入 DeepSeek Key 启用真实识卷。"}
          </p>
        </div>
        {!imageDataUrl && (
          <button type="button" className="btn-secondary" onClick={loadDemoImage}>
            <Sparkles size={16} />
            加载示例作业试玩
          </button>
        )}
      </section>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = "";
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = "";
        }}
      />

      <section className="scan-grid">
        <div className="panel stack-md">
          {!imageDataUrl ? (
            <div
              className="dropzone"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) void handleFile(f);
              }}
            >
              <div className="dropzone-icon">
                <Camera size={28} />
              </div>
              <h3>拍照或上传作业 / 试卷图片</h3>
              <p>支持单题特写或整页多题，建议光线充足、正对纸面拍摄</p>
              <div className="dropzone-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => cameraInputRef.current?.click()}
                >
                  <Camera size={17} />
                  手机拍照上传
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={17} />
                  选择本地图片
                </button>
              </div>
            </div>
          ) : (
            <div className="preview-box">
              <div className="preview-head">
                <span className="meta-muted">{imageMeta}</span>
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn-secondary sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <ImagePlus size={15} />
                    换一张
                  </button>
                  <button
                    type="button"
                    className="btn-ghost-danger sm"
                    onClick={() => {
                      setImageDataUrl("");
                      setImageMeta("");
                      setCandidates([]);
                    }}
                  >
                    <Trash2 size={15} />
                    移除
                  </button>
                </div>
              </div>
              <img src={imageDataUrl} alt="待识别的作业或试卷" className="preview-img" />
            </div>
          )}
        </div>

        <div className="panel stack-md">
          <h3>识别设置</h3>

          <label className="field">
            <span>学科倾向</span>
            <select value={subjectHint} onChange={(e) => setSubjectHint(e.target.value)}>
              <option value="自动识别">自动识别（推荐）</option>
              {SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>作业 / 试卷来源标注（选填）</span>
            <input
              value={sourceLabel}
              onChange={(e) => setSourceLabel(e.target.value)}
              placeholder="例如：高一物理周测第 3 次"
            />
          </label>

          <label className="field">
            <span>给 AI 的补充提示（选填）</span>
            <textarea
              rows={3}
              value={extraNote}
              onChange={(e) => setExtraNote(e.target.value)}
              placeholder="例如：只提取打红叉的第 2 题和第 5 题，或者重点看我画圈的那道题"
            />
          </label>

          {scanError && <div className="alert error">{scanError}</div>}
          {scanNotice && <div className="alert info">{scanNotice}</div>}

          <button
            type="button"
            className="btn-primary wide"
            disabled={!imageDataUrl || scanning}
            onClick={runScan}
          >
            {scanning ? <LoaderCircle size={17} className="spin" /> : <Sparkles size={17} />}
            {scanning ? "正在识图拆题与分析错因…" : "开始 AI 识卷并提取错题"}
          </button>
        </div>
      </section>

      {candidates.length > 0 && (
        <section className="panel stack-md">
          <div className="section-head">
            <div>
              <h2>识别结果核对（共 {candidates.length} 题）</h2>
              <p className="meta-muted">确认无误后一键入库错题本，也可直接拉去 DeepSeek 辅导。</p>
            </div>
            <button
              type="button"
              className="btn-primary"
              onClick={commitSelectedToMistakeBook}
            >
              <CheckCircle2 size={17} />
              将已选 {candidates.filter((c) => c.selected).length} 题记入错题本
            </button>
          </div>

          <div className="stack-md">
            {candidates.map((c, idx) => (
              <article
                key={c.tempId}
                className={`candidate-card ${c.selected ? "is-selected" : ""}`}
              >
                <div className="candidate-top">
                  <label className="checkbox-inline">
                    <input
                      type="checkbox"
                      checked={c.selected}
                      onChange={(e) => updateCandidate(c.tempId, { selected: e.target.checked })}
                    />
                    <strong>第 {idx + 1} 题</strong>
                  </label>

                  <div className="inline-selects">
                    <select
                      aria-label="修改学科"
                      value={c.subject}
                      onChange={(e) =>
                        updateCandidate(c.tempId, { subject: e.target.value as Subject })
                      }
                    >
                      {SUBJECTS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="修改错因分类"
                      value={c.errorType}
                      onChange={(e) =>
                        updateCandidate(c.tempId, { errorType: e.target.value as ErrorType })
                      }
                    >
                      {ERROR_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <label className="field">
                  <span>知识点</span>
                  <input
                    value={c.topic}
                    onChange={(e) => updateCandidate(c.tempId, { topic: e.target.value })}
                  />
                </label>

                <div className="rendered-stem">
                  <MathMarkdown content={c.stem} />
                </div>

                <div className="candidate-details">
                  <div>
                    <span className="detail-label">学生原答</span>
                    <MathMarkdown content={c.studentAnswer} />
                  </div>
                  <div>
                    <span className="detail-label">疑似错因</span>
                    <MathMarkdown content={c.errorReason} />
                  </div>
                  <div>
                    <span className="detail-label">参考答案</span>
                    <MathMarkdown content={c.correctAnswer} />
                  </div>
                </div>

                <div className="candidate-actions">
                  <button
                    type="button"
                    className="btn-secondary sm"
                    onClick={() => onAskCandidate(c, "step_by_step", imageDataUrl)}
                  >
                    <Compass size={15} />
                    直接一步一步教
                  </button>
                  <button
                    type="button"
                    className="btn-secondary sm"
                    onClick={() => onAskCandidate(c, "direct_answer", imageDataUrl)}
                  >
                    <Zap size={15} />
                    直接一键解答
                  </button>
                  <button
                    type="button"
                    className="btn-ghost sm"
                    onClick={() => updateCandidate(c.tempId, { selected: !c.selected })}
                  >
                    <Check size={15} />
                    {c.selected ? "已勾选入库" : "勾选入库"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
