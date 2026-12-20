"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  BookmarkPlus,
  Brain,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  FileText,
  Flame,
  Image as ImageIcon,
  Layers,
  LoaderCircle,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { buildAiRequestHeaders } from "@/lib/ai-headers";
import {
  compressImageFile,
  cropImageDataUrl,
  downscaleImageDataUrl,
  getNextRotationDeg,
  rotateImageFromOrigin,
  type RotationDeg,
} from "@/lib/image-utils";
import { latexToReadablePreview } from "@/lib/math-markdown";
import { findMatchingMistake } from "@/lib/review-scheduler";
import { ImageCropper } from "./ImageCropper";
import { MathMarkdown } from "./MathMarkdown";
import {
  getOrderedErrorTypes,
  PEN_CONVENTION_LABEL,
  SUBJECTS,
  type AiSettings,
  type DetectedQuestionRegion,
  type ErrorType,
  type MistakeItem,
  type NormalizedBox,
  type PenConvention,
  type ScanHistoryItem,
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
  ctx.fillText("学生黑笔原答：一定沿斜面向下   [红笔批改：× 错]", 82, 236);

  ctx.fillStyle = "#14222b";
  ctx.font = "22px 'Microsoft YaHei', sans-serif";
  ctx.fillText("2. 物体从静止开始做匀加速直线运动，第 1 s 内位移为 2 m，求第 3 s 内的位移。", 58, 316);

  ctx.fillStyle = "#b4322a";
  ctx.font = "bold 21px 'Microsoft YaHei', sans-serif";
  ctx.fillText("学生黑笔原答：x = 2 × 3² = 18 m   [红笔批改：× 错，前3s与第3s混淆]", 82, 360);

  ctx.fillStyle = "#647782";
  ctx.font = "16px 'Microsoft YaHei', sans-serif";
  ctx.fillText("说明：本图为脱敏高一物理作业样卷，支持整页切题点查与一键收录错题。", 58, 488);

  return canvas.toDataURL("image/jpeg", 0.92);
}

function mergeBlockCandidates(
  items: ScannedCandidate[],
  regionId: string,
  croppedUrl: string
): ScannedCandidate {
  if (items.length === 1) {
    return { ...items[0], regionId, croppedImageDataUrl: croppedUrl };
  }
  const first = items[0];
  return {
    ...first,
    regionId,
    croppedImageDataUrl: croppedUrl,
    topic: items
      .map((x) => x.topic)
      .filter(Boolean)
      .slice(0, 3)
      .join(" / "),
    stem: items.map((x, i) => `**(${i + 1})** ${x.stem}`).join("\n\n"),
    studentAnswer: items.map((x, i) => `(${i + 1}) ${x.studentAnswer}`).join("\n"),
    correctionNote:
      items
        .map((x, i) => (x.correctionNote ? `(${i + 1}) ${x.correctionNote}` : ""))
        .filter(Boolean)
        .join("\n") || undefined,
    correctAnswer: items.map((x, i) => `(${i + 1}) ${x.correctAnswer}`).join("\n"),
    analysis: items
      .map((x, i) => `**第 ${i + 1} 小题：** ${x.analysis}`)
      .join("\n\n"),
    errorReason: items.map((x, i) => `(${i + 1}) ${x.errorReason}`).join("；"),
    isWrong: items.some((x) => x.isWrong),
  };
}

function isWrongLikeRegion(r: DetectedQuestionRegion): boolean {
  return r.hasRedMark || r.statusGuess === "wrong" || r.statusGuess === "corrected";
}

const QUICK_NOTES = [
  "只看红/蓝笔订正的题",
  "只看打叉(×)的题",
  "只看空白未做的题",
];

type SheetTab = "answer" | "diagnosis" | "guide";

interface RotationSnapshot {
  imageDataUrl: string;
  imageMeta: string;
  regions: DetectedQuestionRegion[];
  selectedRegionIds: string[];
  activeRegionId: string;
  solvedByRegion: Record<string, ScannedCandidate>;
  regionErrors: Record<string, string>;
  dirtyRegionIds: Record<string, boolean>;
  savedRegionIds: Record<string, boolean>;
  scanNotice: string;
}

export function ScanWorkspace({
  settings,
  hasServerKey,
  mistakes = [],
  scanHistory,
  openHistoryTrigger,
  resetTrigger,
  dueCount = 0,
  onOpenTodayReview,
  onOpenMistakes,
  onQuickAskText,
  onEmptyStateChange,
  onUpdatePenConvention,
  onRecordScanHistory,
  onDeleteScanHistory,
  onMarkScanHistorySaved,
  onSaveMistakes,
  onSyncMistakeByStem,
  onAskCandidate,
  onNotify,
}: {
  settings: AiSettings;
  hasServerKey: boolean;
  mistakes?: MistakeItem[];
  scanHistory: ScanHistoryItem[];
  openHistoryTrigger?: number;
  resetTrigger?: number;
  dueCount?: number;
  onOpenTodayReview?: () => void;
  onOpenMistakes?: () => void;
  onQuickAskText?: (text: string, mode: TutorMode) => void;
  onEmptyStateChange?: (isEmpty: boolean) => void;
  onUpdatePenConvention?: (next: PenConvention) => void;
  onRecordScanHistory: (entries: ScanHistoryItem[]) => void;
  onDeleteScanHistory: (id: string) => void;
  onMarkScanHistorySaved: (id: string) => void;
  onSaveMistakes: (items: MistakeItem[]) => void;
  onSyncMistakeByStem?: (stem: string, patch: Partial<MistakeItem>) => boolean;
  onAskCandidate: (candidate: ScannedCandidate, mode: TutorMode, imageDataUrl?: string) => void;
  onNotify: (msg: string) => void;
}) {
  const [originImageDataUrl, setOriginImageDataUrl] = useState("");
  const [rotationDeg, setRotationDeg] = useState<RotationDeg>(0);
  const [imageDataUrl, setImageDataUrl] = useState("");
  const [imageMeta, setImageMeta] = useState("");
  const [penConvention, setPenConvention] = useState<PenConvention>(
    settings.penConvention || "black_answer_red_correction"
  );
  const [subjectHint, setSubjectHint] = useState("自动识别");
  const [sourceLabel, setSourceLabel] = useState("");
  const [extraNote, setExtraNote] = useState("");
  const [scanScope, setScanScope] = useState<"wrong_only" | "all">("wrong_only");
  const [solveMode, setSolveMode] = useState<"fast" | "deep">("fast");
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historySubjectFilter, setHistorySubjectFilter] = useState<string>("全部");
  const [activeHistoryItem, setActiveHistoryItem] = useState<ScanHistoryItem | null>(null);
  const [quickPrompt, setQuickPrompt] = useState("");
  const [showPlusMenu, setShowPlusMenu] = useState(false);

  useEffect(() => {
    onEmptyStateChange?.(!imageDataUrl);
  }, [imageDataUrl, onEmptyStateChange]);

  useEffect(() => {
    if (settings.penConvention) {
      setPenConvention(settings.penConvention);
    }
  }, [settings.penConvention]);

  useEffect(() => {
    if (openHistoryTrigger && openHistoryTrigger > 0) {
      setShowHistoryModal(true);
    }
  }, [openHistoryTrigger]);

  useEffect(() => {
    if (resetTrigger && resetTrigger > 0) {
      detectAbortRef.current?.abort();
      detectAbortRef.current = null;
      detectReqSeqRef.current += 1;
      rotationCacheRef.current = {};
      rotationDegRef.current = 0;
      setOriginImageDataUrl("");
      setRotationDeg(0);
      setImageDataUrl("");
      setImageMeta("");
      setShowPlusMenu(false);
      setRegions([]);
      setSelectedRegionIds([]);
      setActiveRegionId("");
      setSolvedByRegion({});
      setRegionErrors({});
      setDirtyRegionIds({});
      setWholePageCandidates([]);
      setActiveWholeIdx(0);
      setSavedRegionIds({});
      setSavedWholeIds({});
      setDetecting(false);
      setScanError("");
      setScanNotice("");
    }
  }, [resetTrigger]);

  // 两步走状态
  const [detecting, setDetecting] = useState(false);
  const [solvingId, setSolvingId] = useState("");
  const [solveProgressText, setSolveProgressText] = useState("");
  const [wholeScanning, setWholeScanning] = useState(false);
  const [batchProgress, setBatchProgress] = useState("");
  const [scanError, setScanError] = useState("");
  const [scanNotice, setScanNotice] = useState("");

  const [regions, setRegions] = useState<DetectedQuestionRegion[]>([]);
  const [selectedRegionIds, setSelectedRegionIds] = useState<string[]>([]);
  const [activeRegionId, setActiveRegionId] = useState("");
  const [interactionMode, setInteractionMode] = useState<"pick" | "draw">("pick");

  // 结果抽屉控制
  const [sheetTab, setSheetTab] = useState<SheetTab>("answer");
  const [showBatchDrawer, setShowBatchDrawer] = useState(false);
  const [showScanOptions, setShowScanOptions] = useState(false);

  // 解析结果缓存与整图结果
  const [solvedByRegion, setSolvedByRegion] = useState<Record<string, ScannedCandidate>>({});
  const [regionErrors, setRegionErrors] = useState<Record<string, string>>({});
  const [dirtyRegionIds, setDirtyRegionIds] = useState<Record<string, boolean>>({});
  const [wholePageCandidates, setWholePageCandidates] = useState<ScannedCandidate[]>([]);
  const [activeWholeIdx, setActiveWholeIdx] = useState(0);
  const [savedRegionIds, setSavedRegionIds] = useState<Record<string, boolean>>({});
  const [savedWholeIds, setSavedWholeIds] = useState<Record<string, boolean>>({});

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const detectAbortRef = useRef<AbortController | null>(null);
  const detectReqSeqRef = useRef(0);
  const solveReqSeqRef = useRef(0);
  const rotationCacheRef = useRef<Partial<Record<RotationDeg, RotationSnapshot>>>({});
  const rotationDegRef = useRef<RotationDeg>(0);

  async function fetchScanWithStream(
    payload: Record<string, unknown>,
    modeLabel: string,
    onProgressText?: (text: string) => void
  ): Promise<{
    items?: ScannedCandidate[];
    skippedCorrectCount?: number;
    notice?: string;
    error?: string;
  }> {
    const res = await fetch("/api/ai/scan", {
      method: "POST",
      headers: {
        ...buildAiRequestHeaders(settings),
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ ...payload, stream: true }),
    });

    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (!res.ok || !res.body || !ct.includes("text/event-stream")) {
      const data = (await res.json()) as {
        items?: ScannedCandidate[];
        skippedCorrectCount?: number;
        notice?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "题目解析失败，请重试");
      }
      return data;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finalData: {
      items?: ScannedCandidate[];
      skippedCorrectCount?: number;
      notice?: string;
      error?: string;
    } | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (!raw || raw === "[DONE]") continue;
        try {
          const ev = JSON.parse(raw) as {
            type?: string;
            phase?: "thinking" | "writing";
            reasoningChars?: number;
            contentChars?: number;
            payload?: {
              items?: ScannedCandidate[];
              skippedCorrectCount?: number;
              notice?: string;
              error?: string;
            };
            error?: string;
          };
          if (ev.type === "error") {
            throw new Error(ev.error || "题目解析失败，请重试");
          }
          if (ev.type === "progress" && onProgressText) {
            if (ev.phase === "writing") {
              onProgressText(
                `${modeLabel} · 正在整理规范解析与答案${ev.contentChars ? `（已生成 ${ev.contentChars} 字）` : "…"}`
              );
            } else {
              onProgressText(
                `${modeLabel} · 正在读题并核对推导${ev.reasoningChars ? `（已验算 ${ev.reasoningChars} 字）` : "…"}`
              );
            }
          }
          if (ev.type === "result" && ev.payload) {
            finalData = ev.payload;
          }
        } catch (err) {
          if (err instanceof Error && err.message !== "Unexpected end of JSON input") {
            throw err;
          }
        }
      }
    }

    if (!finalData) {
      throw new Error("解析响应意外中断，请重试。");
    }
    return finalData;
  }

  function cancelPendingDetect() {
    detectAbortRef.current?.abort();
    detectAbortRef.current = null;
    detectReqSeqRef.current += 1;
    setDetecting(false);
  }

  function resetAllResults(clearRotationCache = false) {
    cancelPendingDetect();
    if (clearRotationCache) {
      rotationCacheRef.current = {};
      rotationDegRef.current = 0;
      setRotationDeg(0);
    }
    setRegions([]);
    setSelectedRegionIds([]);
    setActiveRegionId("");
    setSolvedByRegion({});
    setRegionErrors({});
    setDirtyRegionIds({});
    setWholePageCandidates([]);
    setActiveWholeIdx(0);
    setSavedRegionIds({});
    setSavedWholeIds({});
    setScanError("");
    setScanNotice("");
    setBatchProgress("");
    setShowBatchDrawer(false);
    setSheetTab("answer");
  }

  async function runDetectRegions(
    targetDataUrl: string,
    overridePen?: PenConvention
  ) {
    if (!targetDataUrl) return;
    detectAbortRef.current?.abort();
    const controller = new AbortController();
    detectAbortRef.current = controller;
    const reqSeq = ++detectReqSeqRef.current;

    setDetecting(true);
    setScanError("");
    setRegionErrors({});
    setScanNotice("");
    setWholePageCandidates([]);
    try {
      // 若前端刚压过 1280px 以内的小图，直接复用避免多余二次 Canvas 重绘
      const approxKb = Math.round((targetDataUrl.length * 3) / 4 / 1024);
      const detectImageUrl =
        approxKb > 420 ? await downscaleImageDataUrl(targetDataUrl, 1440, 0.82) : targetDataUrl;
      if (controller.signal.aborted || reqSeq !== detectReqSeqRef.current) return;
      const res = await fetch("/api/ai/detect", {
        method: "POST",
        headers: buildAiRequestHeaders(settings),
        signal: controller.signal,
        body: JSON.stringify({
          imageDataUrl: detectImageUrl,
          penConvention: overridePen || penConvention,
          subjectHint: subjectHint === "自动识别" ? undefined : subjectHint,
        }),
      });
      const data = (await res.json()) as {
        regions?: DetectedQuestionRegion[];
        notice?: string;
        error?: string;
      };
      if (controller.signal.aborted || reqSeq !== detectReqSeqRef.current) return;
      if (!res.ok || !data.regions) {
        throw new Error(data.error || "整页切题失败");
      }
      setRegions(data.regions);
      const wrongDefaults = data.regions.filter(isWrongLikeRegion).map((r) => r.id);
      setSelectedRegionIds(
        wrongDefaults.length > 0 ? wrongDefaults : data.regions.map((r) => r.id)
      );
      setInteractionMode("pick");
      if (data.notice) setScanNotice(data.notice);

      const firstTarget = data.regions.find(isWrongLikeRegion) || data.regions[0];
      if (firstTarget) {
        setActiveRegionId(firstTarget.id);
        // 拍单题（仅切出 1 道题）时免去人工二次点击，直接自动开解提速；多题维持按需点解省钱
        if (data.regions.length === 1) {
          void solveSingleRegion(firstTarget, targetDataUrl);
        }
      }
    } catch (e) {
      if (
        controller.signal.aborted ||
        reqSeq !== detectReqSeqRef.current ||
        (e instanceof Error && e.name === "AbortError")
      ) {
        return;
      }
      setScanError(e instanceof Error ? e.message : "整页切题失败");
    } finally {
      if (reqSeq === detectReqSeqRef.current) {
        setDetecting(false);
        if (detectAbortRef.current === controller) {
          detectAbortRef.current = null;
        }
      }
    }
  }

  async function handleFile(file: File) {
    if (!file.type.startsWith("image/")) {
      setScanError("请上传 JPG、PNG 或 WebP 格式的作业/试卷照片。");
      return;
    }
    resetAllResults(true);
    try {
      const compressed = await compressImageFile(file);
      setOriginImageDataUrl(compressed.dataUrl);
      setRotationDeg(0);
      rotationDegRef.current = 0;
      setImageDataUrl(compressed.dataUrl);
      setImageMeta(
        `${file.name} · ${compressed.width}×${compressed.height} · 约 ${compressed.sizeKb} KB`
      );
      if (!sourceLabel) {
        setSourceLabel(file.name.replace(/\.[^.]+$/, "").slice(0, 30));
      }
      void runDetectRegions(compressed.dataUrl);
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
    resetAllResults(true);
    const demoUrl = buildDemoSampleSheetDataUrl();
    setOriginImageDataUrl(demoUrl);
    setRotationDeg(0);
    rotationDegRef.current = 0;
    setImageDataUrl(demoUrl);
    setImageMeta("演示作业样卷（高一物理 2 道题）");
    setSubjectHint("物理");
    setSourceLabel("高一物理周测（演示样卷）");
    void runDetectRegions(demoUrl);
  }

  async function handleRotateImage() {
    const baseOrigin = originImageDataUrl || imageDataUrl;
    if (!baseOrigin) return;

    const curDeg = rotationDegRef.current;
    // 仅在当前角度已有切题或解析结果时存入快照，避免把切题中的空快照覆盖有效缓存
    if (regions.length > 0 || Object.keys(solvedByRegion).length > 0) {
      rotationCacheRef.current[curDeg] = {
        imageDataUrl,
        imageMeta,
        regions,
        selectedRegionIds,
        activeRegionId,
        solvedByRegion,
        regionErrors,
        dirtyRegionIds,
        savedRegionIds,
        scanNotice,
      };
    }

    const nextDeg = getNextRotationDeg(curDeg, 90);
    rotationDegRef.current = nextDeg;
    setRotationDeg(nextDeg);
    cancelPendingDetect();

    const cached = rotationCacheRef.current[nextDeg];
    if (cached && cached.imageDataUrl) {
      setImageDataUrl(cached.imageDataUrl);
      setImageMeta(cached.imageMeta);
      setRegions(cached.regions);
      setSelectedRegionIds(cached.selectedRegionIds);
      setActiveRegionId(cached.activeRegionId);
      setSolvedByRegion(cached.solvedByRegion);
      setRegionErrors(cached.regionErrors);
      setDirtyRegionIds(cached.dirtyRegionIds);
      setSavedRegionIds(cached.savedRegionIds);
      setWholePageCandidates([]);
      setActiveWholeIdx(0);
      setScanError("");
      setScanNotice(cached.scanNotice);
      if (nextDeg === 0) {
        onNotify("已回到正向原图，原有题框与解析已完整恢复。");
      }
      return;
    }

    try {
      const rotated = await rotateImageFromOrigin(baseOrigin, nextDeg);
      // 防止连续点击旋转时前一次异步 canvas 绘制覆盖了更新的角度
      if (rotationDegRef.current !== nextDeg) return;
      const metaText =
        nextDeg === 0
          ? `正向原图 · ${rotated.width}×${rotated.height} · 约 ${rotated.sizeKb} KB`
          : `已旋转 ${nextDeg}° · ${rotated.width}×${rotated.height} · 约 ${rotated.sizeKb} KB`;
      setImageDataUrl(rotated.dataUrl);
      setImageMeta(metaText);
      resetAllResults(false);
      void runDetectRegions(rotated.dataUrl);
    } catch (e) {
      setScanError(e instanceof Error ? e.message : "旋转图片失败");
    }
  }

  async function buildHistoryEntry(
    candidate: ScannedCandidate,
    rawImg?: string,
    savedToMistake = false
  ): Promise<ScanHistoryItem> {
    const thumb = rawImg ? await downscaleImageDataUrl(rawImg, 520, 0.65) : undefined;
    return {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      subject: candidate.subject,
      topic: candidate.topic,
      stem: candidate.stem,
      studentAnswer: candidate.studentAnswer,
      correctionNote: candidate.correctionNote,
      correctAnswer: candidate.correctAnswer,
      analysis: candidate.analysis,
      errorType: candidate.errorType,
      errorReason: candidate.errorReason,
      sourceLabel: sourceLabel.trim() || `拍照搜题 · ${new Date().toLocaleDateString("zh-CN")}`,
      thumbnailDataUrl: thumb,
      savedToMistake,
      createdAt: new Date().toISOString(),
    };
  }

  async function solveSingleRegion(
    region: DetectedQuestionRegion,
    overrideImageUrl?: string,
    forceRefresh = false,
    options?: { mode?: "fast" | "deep"; includeContext?: boolean }
  ): Promise<ScannedCandidate | null> {
    const sourceUrl = overrideImageUrl || imageDataUrl;
    if (!sourceUrl) return null;

    setActiveRegionId(region.id);
    setWholePageCandidates([]);
    // 切换或点选单题时，始终先清理全局旧报错，避免其他题/整图失败的红字粘在已解出的题上
    setScanError("");
    if (!forceRefresh && !dirtyRegionIds[region.id] && solvedByRegion[region.id]) {
      return solvedByRegion[region.id];
    }

    const effectiveMode = options?.mode || solveMode;
    const includeContext =
      options?.includeContext ?? effectiveMode === "deep";
    const reqSeq = ++solveReqSeqRef.current;
    const modeLabel = effectiveMode === "deep" ? "深度推理" : "极速验算";

    setSolvingId(region.id);
    setSolveProgressText(`${modeLabel} · 正在裁剪题目并连接解析引擎…`);
    setRegionErrors((prev) => {
      if (!prev[region.id]) return prev;
      const next = { ...prev };
      delete next[region.id];
      return next;
    });
    try {
      // 极速模式裁剪为 896px / 0.75（清晰度无损、上传体积减半提速降本），深度模式保持高清 1200px / 0.85
      const croppedUrl = await cropImageDataUrl(
        sourceUrl,
        region.bbox,
        effectiveMode === "deep" ? 1200 : 896,
        effectiveMode === "deep" ? 0.85 : 0.75
      );
      const contextUrl = includeContext
        ? await downscaleImageDataUrl(sourceUrl, 1024, 0.72)
        : undefined;
      if (reqSeq !== solveReqSeqRef.current) return null;

      const data = await fetchScanWithStream(
        {
          imageDataUrl: croppedUrl,
          contextImageDataUrl: contextUrl,
          // 自动识别模式下绝不把 OCR 猜测学科硬锁定给模型，避免政治/文科题被强行误判为物理
          subjectHint: subjectHint === "自动识别" ? undefined : subjectHint,
          extraNote: extraNote.trim() || undefined,
          scanScope: "cropped_focus",
          penConvention,
          regionId: region.id,
          ocrText: region.ocrText,
          solveMode: effectiveMode,
        },
        modeLabel,
        (txt) => {
          if (reqSeq === solveReqSeqRef.current) {
            setSolveProgressText(txt);
          }
        }
      );
      if (reqSeq !== solveReqSeqRef.current) return null;
      if (!data.items || data.items.length === 0) {
        throw new Error(data.error || "该框选区域解析失败");
      }
      const primary = mergeBlockCandidates(data.items, region.id, croppedUrl);
      primary.solveModeUsed = effectiveMode;
      setSolvedByRegion((prev) => ({ ...prev, [region.id]: primary }));
      // 若视觉模型精准识别出了真实学科，同步回写该框的 subject，避免后续展示不一致
      setRegions((prev) =>
        prev.map((r) => (r.id === region.id ? { ...r, subject: primary.subject } : r))
      );
      setRegionErrors((prev) => {
        if (!prev[region.id]) return prev;
        const next = { ...prev };
        delete next[region.id];
        return next;
      });
      setDirtyRegionIds((prev) => {
        if (!prev[region.id]) return prev;
        const next = { ...prev };
        delete next[region.id];
        return next;
      });
      // 自动永久记录到拍题历史（无需点收录也不会丢失）
      const histItem = await buildHistoryEntry(primary, croppedUrl, Boolean(savedRegionIds[region.id]));
      onRecordScanHistory([histItem]);
      if (data.notice) setScanNotice(data.notice);
      return primary;
    } catch (e) {
      if (reqSeq !== solveReqSeqRef.current) return null;
      const msg = e instanceof Error ? e.message : "单题解析失败";
      setRegionErrors((prev) => ({ ...prev, [region.id]: msg }));
      return null;
    } finally {
      if (reqSeq === solveReqSeqRef.current) {
        setSolvingId((cur) => (cur === region.id ? "" : cur));
        setSolveProgressText("");
      }
    }
  }

  async function runWholePageScan() {
    if (!imageDataUrl || wholeScanning) return;
    setWholeScanning(true);
    setSolveProgressText(
      solveMode === "deep"
        ? "深度推理 · 正在识别整页题目…"
        : "极速验算 · 正在识别整页题目…"
    );
    setScanError("");
    setScanNotice("");
    setActiveRegionId("");
    try {
      const data = await fetchScanWithStream(
        {
          imageDataUrl,
          subjectHint: subjectHint === "自动识别" ? undefined : subjectHint,
          extraNote: extraNote.trim() || undefined,
          scanScope,
          penConvention,
          solveMode,
        },
        solveMode === "deep" ? "整图深度" : "整图极速",
        (txt) => setSolveProgressText(txt)
      );
      if (!data.items) {
        throw new Error(data.error || "整图识别失败，请重试");
      }
      setWholePageCandidates(data.items);
      setActiveWholeIdx(0);
      const histEntries = await Promise.all(
        data.items.map((item) => buildHistoryEntry(item, imageDataUrl, false))
      );
      onRecordScanHistory(histEntries);
      const skippedMsg =
        data.skippedCorrectCount && data.skippedCorrectCount > 0
          ? `已自动跳过 ${data.skippedCorrectCount} 道做对题。`
          : "";
      setScanNotice([data.notice, skippedMsg].filter(Boolean).join(" "));
      onNotify(`已切换整图识别，共输出 ${data.items.length} 道题目。`);
    } catch (e) {
      setScanError(e instanceof Error ? e.message : "识卷请求失败");
    } finally {
      setWholeScanning(false);
      setSolveProgressText("");
    }
  }

  function handleAddManualRegion(bbox: NormalizedBox) {
    const idx = regions.length + 1;
    const manual: DetectedQuestionRegion = {
      id: `reg-manual-${Date.now()}`,
      indexLabel: `第 ${idx} 题`,
      bbox,
      summary: "手动框选题目区域",
      subject: subjectHint === "自动识别" ? "其他" : (subjectHint as Subject),
      statusGuess: "wrong",
      hasRedMark: true,
      isManual: true,
      source: "manual",
    };
    setRegions((prev) => [...prev, manual]);
    setSelectedRegionIds((prev) => [...prev, manual.id]);
    setInteractionMode("pick");
    void solveSingleRegion(manual, undefined, true);
  }

  function handleFinishEditRegion(id: string, finalBox: NormalizedBox) {
    const existing = regions.find((r) => r.id === id);
    if (!existing) return;
    // 调整题框后立即清掉旧的 ocrText 与旧解析结果，确保按最新框选区域重新识图解析
    const updatedRegion: DetectedQuestionRegion = {
      ...existing,
      bbox: finalBox,
      ocrText: undefined,
      isManual: true,
    };
    setRegions((prev) => prev.map((r) => (r.id === id ? updatedRegion : r)));
    setSolvedByRegion((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setDirtyRegionIds((prev) => ({ ...prev, [id]: true }));
    setInteractionMode("pick");
    void solveSingleRegion(updatedRegion, undefined, true);
  }

  function toggleRegionSelected(regionId: string) {
    setSelectedRegionIds((prev) =>
      prev.includes(regionId) ? prev.filter((id) => id !== regionId) : [...prev, regionId]
    );
  }

  async function saveCandidateToBook(candidate: ScannedCandidate, wholeId?: string) {
    const nowIso = new Date().toISOString();
    const compactImg = await downscaleImageDataUrl(
      candidate.croppedImageDataUrl || imageDataUrl,
      760,
      0.72
    );
    const item: MistakeItem = {
      id: `m-${Date.now()}`,
      subject: candidate.subject,
      topic: candidate.topic,
      stem: candidate.stem,
      studentAnswer: candidate.studentAnswer,
      correctionNote: candidate.correctionNote,
      correctAnswer: candidate.correctAnswer,
      analysis: candidate.analysis,
      errorType: candidate.errorType,
      errorReason: candidate.errorReason,
      sourceLabel: sourceLabel.trim() || `拍照搜题 · ${new Date().toLocaleDateString("zh-CN")}`,
      sourceImageDataUrl: compactImg || undefined,
      status: "unreviewed",
      practiceCount: 0,
      correctCount: 0,
      createdAt: nowIso,
    };
    onSaveMistakes([item]);
    if (candidate.regionId) {
      setSavedRegionIds((prev) => ({ ...prev, [candidate.regionId!]: true }));
      setSelectedRegionIds((prev) => prev.filter((id) => id !== candidate.regionId));
    }
    if (wholeId) {
      setSavedWholeIds((prev) => ({ ...prev, [wholeId]: true }));
    }
  }

  function saveHistoryToBook(h: ScanHistoryItem) {
    const item: MistakeItem = {
      id: `m-hist-${Date.now()}`,
      subject: h.subject,
      topic: h.topic,
      stem: h.stem,
      studentAnswer: h.studentAnswer,
      correctionNote: h.correctionNote,
      correctAnswer: h.correctAnswer,
      analysis: h.analysis,
      errorType: h.errorType,
      errorReason: h.errorReason,
      sourceLabel: h.sourceLabel || "拍题历史收录",
      sourceImageDataUrl: h.thumbnailDataUrl,
      status: "unreviewed",
      practiceCount: 0,
      correctCount: 0,
      createdAt: new Date().toISOString(),
    };
    onSaveMistakes([item]);
    onMarkScanHistorySaved(h.id);
    if (activeHistoryItem?.id === h.id) {
      setActiveHistoryItem({ ...h, savedToMistake: true });
    }
  }

  async function batchSolveAndSaveSelectedRegions() {
    const targetRegions = regions.filter(
      (r) => selectedRegionIds.includes(r.id) && !effectiveSavedRegionIds[r.id]
    );
    if (targetRegions.length === 0 || solvingId) {
      onNotify("所选题目均已收录，或请先点选未收录题号。");
      return;
    }

    setScanError("");
    const collected: ScannedCandidate[] = [];
    try {
      for (let i = 0; i < targetRegions.length; i++) {
        const reg = targetRegions[i];
        setBatchProgress(`正在收录第 ${i + 1} / ${targetRegions.length} 题…`);
        setSolvingId(reg.id);
        let solved = dirtyRegionIds[reg.id] ? undefined : solvedByRegion[reg.id];
        if (!solved) {
          const croppedUrl = await cropImageDataUrl(
            imageDataUrl,
            reg.bbox,
            solveMode === "deep" ? 1200 : 896,
            solveMode === "deep" ? 0.85 : 0.75
          );
          const res = await fetch("/api/ai/scan", {
            method: "POST",
            headers: buildAiRequestHeaders(settings),
            body: JSON.stringify({
              imageDataUrl: croppedUrl,
              subjectHint: subjectHint === "自动识别" ? undefined : subjectHint,
              extraNote: extraNote.trim() || undefined,
              scanScope: "cropped_focus",
              penConvention,
              regionId: reg.id,
              ocrText: reg.ocrText,
              solveMode,
            }),
          });
          const data = (await res.json()) as {
            items?: ScannedCandidate[];
          };
          if (res.ok && data.items && data.items[0]) {
            solved = mergeBlockCandidates(data.items, reg.id, croppedUrl);
            setSolvedByRegion((prev) => ({ ...prev, [reg.id]: solved! }));
            setDirtyRegionIds((prev) => {
              if (!prev[reg.id]) return prev;
              const next = { ...prev };
              delete next[reg.id];
              return next;
            });
          }
        }
        if (solved) collected.push(solved);
      }

      if (collected.length === 0) {
        throw new Error("所选区域未能识别出有效题目，请调整选框后重试。");
      }

      const nowIso = new Date().toISOString();
      const newMistakes: MistakeItem[] = await Promise.all(
        collected.map(async (c, idx) => ({
          id: `m-${Date.now()}-${idx}`,
          subject: c.subject,
          topic: c.topic,
          stem: c.stem,
          studentAnswer: c.studentAnswer,
          correctionNote: c.correctionNote,
          correctAnswer: c.correctAnswer,
          analysis: c.analysis,
          errorType: c.errorType,
          errorReason: c.errorReason,
          sourceLabel: sourceLabel.trim() || `整页拍搜 · ${new Date().toLocaleDateString("zh-CN")}`,
          sourceImageDataUrl:
            (await downscaleImageDataUrl(c.croppedImageDataUrl || imageDataUrl, 760, 0.72)) ||
            undefined,
          status: "unreviewed",
          practiceCount: 0,
          correctCount: 0,
          createdAt: nowIso,
        }))
      );
      onSaveMistakes(newMistakes);
      const batchHist = await Promise.all(
        collected.map((c) => buildHistoryEntry(c, c.croppedImageDataUrl || imageDataUrl, true))
      );
      onRecordScanHistory(batchHist);

      const marked: Record<string, boolean> = {};
      collected.forEach((c) => {
        if (c.regionId) marked[c.regionId] = true;
      });
      setSavedRegionIds((prev) => ({ ...prev, ...marked }));
      setSelectedRegionIds((prev) => prev.filter((id) => !marked[id]));
      setShowBatchDrawer(false);
    } catch (e) {
      setScanError(e instanceof Error ? e.message : "批量收录失败");
    } finally {
      setBatchProgress("");
      setSolvingId("");
    }
  }

  const wrongRegions = useMemo(() => regions.filter(isWrongLikeRegion), [regions]);
  const activeRegion = useMemo(
    () => regions.find((r) => r.id === activeRegionId),
    [regions, activeRegionId]
  );
  const isWholeMode = wholePageCandidates.length > 0;
  const currentCandidate: ScannedCandidate | undefined = isWholeMode
    ? wholePageCandidates[activeWholeIdx]
    : activeRegionId
      ? solvedByRegion[activeRegionId]
      : undefined;

  const effectiveSavedRegionIds = useMemo(() => {
    const map: Record<string, boolean> = { ...savedRegionIds };
    for (const [regId, cand] of Object.entries(solvedByRegion)) {
      if (!map[regId] && cand?.stem && findMatchingMistake(mistakes, cand.stem)) {
        map[regId] = true;
      }
    }
    return map;
  }, [savedRegionIds, solvedByRegion, mistakes]);

  const isCurrentSaved = isWholeMode
    ? !!(
        currentCandidate &&
        (savedWholeIds[currentCandidate.tempId] ||
          Boolean(findMatchingMistake(mistakes, currentCandidate.stem)))
      )
    : !!(activeRegionId && effectiveSavedRegionIds[activeRegionId]);

  const unsavedRegionIds = useMemo(
    () => regions.filter((r) => !effectiveSavedRegionIds[r.id]).map((r) => r.id),
    [regions, effectiveSavedRegionIds]
  );
  const unsavedWrongRegionIds = useMemo(
    () =>
      regions
        .filter((r) => isWrongLikeRegion(r) && !effectiveSavedRegionIds[r.id])
        .map((r) => r.id),
    [regions, effectiveSavedRegionIds]
  );

  const isLiveAi = !!settings.apiKey.trim() || hasServerKey;
  const activeRegionError = !isWholeMode && activeRegionId ? regionErrors[activeRegionId] || "" : "";
  const visibleError = activeRegionError || scanError;
  const isUnansweredBlankCard =
    Boolean(currentCandidate) &&
    currentCandidate?.errorType === "待确认" &&
    /未作答|未识别到手写/.test(currentCandidate?.studentAnswer || "");

  const solvedIdsMap = useMemo(() => {
    const m: Record<string, boolean> = {};
    Object.keys(solvedByRegion).forEach((k) => {
      m[k] = true;
    });
    return m;
  }, [solvedByRegion]);

  return (
    <div className={`stack-lg ${!imageDataUrl ? "gpt-scan-root-empty" : ""}`}>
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

      {!imageDataUrl ? (
        /* ChatGPT iOS 26 极简首屏空态：大留白 + 3 行无框快捷项 + 底部液态玻璃输入胶囊与 + 菜单 */
        <section
          className="gpt-home-stage"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) void handleFile(f);
          }}
        >
          <div className="gpt-home-void">
            <h1 className="gpt-home-greeting">今天攻克哪一道题？</h1>
            <p className="gpt-home-sub">
              拍整页试卷自动框题 · 粘贴截图或直接提问
              {solveMode === "deep" ? " · 已开启深度推理" : isLiveAi ? "" : " · 支持样卷试玩"}
            </p>
          </div>

          <div className="gpt-home-bottom">
            {/* 1:1 复刻图 1：紧贴输入栏上方的 3 行无框极简快捷项 */}
            <div className="gpt-quick-rows" aria-label="快捷入口">
              <button
                type="button"
                className="gpt-quick-row"
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={19} />
                <span>拍整页试卷并自动切题</span>
              </button>

              <button
                type="button"
                className="gpt-quick-row"
                onClick={() => {
                  if (dueCount > 0 && onOpenTodayReview) {
                    onOpenTodayReview();
                  } else if (onOpenMistakes) {
                    onOpenMistakes();
                  }
                }}
              >
                <Flame size={19} />
                <span>
                  {dueCount > 0
                    ? `复盘今日到期错题（${dueCount} 道）`
                    : "打开错题本与 A4 重做卷"}
                </span>
              </button>

              <button
                type="button"
                className="gpt-quick-row"
                onClick={loadDemoImage}
              >
                <ImageIcon size={19} />
                <span>试看高一物理演示样卷</span>
              </button>
            </div>

            {/* 底部悬浮液态玻璃全能输入胶囊 + 图 3 同款大圆角烟熏玻璃 + 菜单 */}
            <div className="gpt-composer-wrap">
              {showPlusMenu && (
                <>
                  <div
                    className="gpt-popover-backdrop"
                    onClick={() => setShowPlusMenu(false)}
                  />
                  <div className="gpt-plus-menu" role="menu" aria-label="拍题与推理模式菜单">
                    <button
                      type="button"
                      className="gpt-plus-row"
                      role="menuitem"
                      onClick={() => {
                        setShowPlusMenu(false);
                        cameraInputRef.current?.click();
                      }}
                    >
                      <span className="gpt-plus-icon">
                        <Camera size={18} />
                      </span>
                      <span>拍照识题</span>
                    </button>

                    <button
                      type="button"
                      className="gpt-plus-row"
                      role="menuitem"
                      onClick={() => {
                        setShowPlusMenu(false);
                        fileInputRef.current?.click();
                      }}
                    >
                      <span className="gpt-plus-icon">
                        <ImageIcon size={18} />
                      </span>
                      <span>相册照片</span>
                    </button>

                    <button
                      type="button"
                      className="gpt-plus-row"
                      role="menuitem"
                      onClick={() => {
                        setShowPlusMenu(false);
                        loadDemoImage();
                      }}
                    >
                      <span className="gpt-plus-icon">
                        <FileText size={18} />
                      </span>
                      <span>演示样卷</span>
                    </button>

                    <button
                      type="button"
                      className="gpt-plus-row"
                      role="menuitem"
                      onClick={() => {
                        setShowPlusMenu(false);
                        onQuickAskText?.(quickPrompt.trim(), "step_by_step");
                        setQuickPrompt("");
                      }}
                    >
                      <span className="gpt-plus-icon">
                        <Compass size={18} />
                      </span>
                      <span>一步一步教</span>
                    </button>

                    <button
                      type="button"
                      className={`gpt-plus-row ${solveMode === "deep" ? "active" : ""}`}
                      role="menuitem"
                      onClick={() => {
                        const next = solveMode === "deep" ? "fast" : "deep";
                        setSolveMode(next);
                        setShowPlusMenu(false);
                        onNotify(
                          next === "deep"
                            ? "已开启「深度推理」模式（压轴题推荐）"
                            : "已切回「标准极速」模式"
                        );
                      }}
                    >
                      <span className="gpt-plus-icon">
                        <Brain size={18} />
                      </span>
                      <span>
                        {solveMode === "deep" ? "深度推理（已开启）" : "深度推理"}
                      </span>
                    </button>
                  </div>
                </>
              )}

              <div className="gpt-composer">
                <button
                  type="button"
                  className={`gpt-composer-plus ${showPlusMenu ? "open" : ""}`}
                  title="拍照、相册与深度推理"
                  aria-label="展开拍照与推理菜单"
                  onClick={() => setShowPlusMenu((v) => !v)}
                >
                  <Plus size={21} />
                </button>

                <input
                  type="text"
                  enterKeyHint="send"
                  className="gpt-composer-input"
                  value={quickPrompt}
                  onFocus={() => window.dispatchEvent(new Event("studyhub-viewport-sync"))}
                  onBlur={() => window.dispatchEvent(new Event("studyhub-viewport-sync"))}
                  onChange={(e) => setQuickPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && quickPrompt.trim()) {
                      e.preventDefault();
                      onQuickAskText?.(quickPrompt.trim(), "step_by_step");
                      setQuickPrompt("");
                    }
                  }}
                  placeholder={
                    solveMode === "deep"
                      ? "深度推理中 · 拍题或询问 AI 导师"
                      : "拍题或询问 AI 导师"
                  }
                />

                <button
                  type="button"
                  className="gpt-composer-cam"
                  title="从相册选取试卷图片"
                  aria-label="从相册选取试卷图片"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImageIcon size={19} />
                </button>

                <button
                  type="button"
                  className="gpt-composer-primary"
                  title={quickPrompt.trim() ? "发送提问给 AI 导师" : "拍照识题"}
                  aria-label={quickPrompt.trim() ? "发送提问" : "拍照识题"}
                  onClick={() => {
                    if (quickPrompt.trim()) {
                      onQuickAskText?.(quickPrompt.trim(), "step_by_step");
                      setQuickPrompt("");
                    } else {
                      cameraInputRef.current?.click();
                    }
                  }}
                >
                  {quickPrompt.trim() ? <ArrowUp size={18} /> : <Camera size={18} />}
                </button>
              </div>
            </div>
          </div>
        </section>
      ) : (
        /* 作业帮沉浸式工作区 */
        <div className="zyb-workspace">
          <div className="zyb-left-pane">
            <ImageCropper
              imageDataUrl={imageDataUrl}
              regions={regions}
              activeRegionId={activeRegionId}
              interactionMode={interactionMode}
              detecting={detecting}
              solvingId={solvingId}
              solvedIds={solvedIdsMap}
              savedIds={effectiveSavedRegionIds}
              rotationDeg={rotationDeg}
              onModeChange={(nextMode) => {
                setInteractionMode(nextMode);
                // 点击「完成框题」退出画框模式时，若有已微调但尚未刷新的题框，立即按新框自动重解
                if (nextMode === "pick") {
                  const dirtyTarget =
                    (activeRegion && dirtyRegionIds[activeRegion.id] ? activeRegion : null) ||
                    regions.find((r) => dirtyRegionIds[r.id]);
                  if (dirtyTarget && solvingId !== dirtyTarget.id) {
                    const cleaned: DetectedQuestionRegion = {
                      ...dirtyTarget,
                      ocrText: undefined,
                    };
                    setSolvedByRegion((prev) => {
                      if (!prev[dirtyTarget.id]) return prev;
                      const next = { ...prev };
                      delete next[dirtyTarget.id];
                      return next;
                    });
                    void solveSingleRegion(cleaned, undefined, true);
                  }
                }
              }}
              onSelectRegion={(reg) => void solveSingleRegion(reg)}
              onAddManualRegion={handleAddManualRegion}
              onUpdateRegionBox={(id, bbox) => {
                // 拖动或缩放选框时立刻清空旧框残留的 ocrText，防止重解时旧文字干扰新框题目
                setRegions((prev) =>
                  prev.map((r) => (r.id === id ? { ...r, bbox, ocrText: undefined } : r))
                );
                setDirtyRegionIds((prev) => ({ ...prev, [id]: true }));
              }}
              onFinishEditRegion={handleFinishEditRegion}
              onDeleteRegion={(id) => {
                setRegions((prev) => prev.filter((r) => r.id !== id));
                setSelectedRegionIds((prev) => prev.filter((x) => x !== id));
                setRegionErrors((prev) => {
                  if (!prev[id]) return prev;
                  const next = { ...prev };
                  delete next[id];
                  return next;
                });
                if (activeRegionId === id) setActiveRegionId("");
              }}
              onRotate={() => void handleRotateImage()}
              onBack={() => {
                setOriginImageDataUrl("");
                setImageDataUrl("");
                setImageMeta("");
                resetAllResults(true);
              }}
              onUseOriginal={() => void runWholePageScan()}
            />

            {/* 画布下方紧贴：作业帮圆形题号切换条 */}
            <div className="zyb-num-bar">
              <div className="zyb-num-dots" role="tablist" aria-label="题目序号切换">
                {isWholeMode ? (
                  wholePageCandidates.map((c, idx) => (
                    <button
                      key={c.tempId}
                      type="button"
                      className={`zyb-num-dot ${activeWholeIdx === idx ? "active" : ""}`}
                      onClick={() => setActiveWholeIdx(idx)}
                    >
                      {idx + 1}
                    </button>
                  ))
                ) : regions.length > 0 ? (
                  regions.map((r, idx) => {
                    const isActive = r.id === activeRegionId;
                    const isWrong = isWrongLikeRegion(r);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        className={`zyb-num-dot ${isActive ? "active" : ""}`}
                        onClick={() => void solveSingleRegion(r)}
                      >
                        {idx + 1}
                        {isWrong && <span className="zyb-dot-flag" title="疑似错题/订正" />}
                      </button>
                    );
                  })
                ) : (
                  <span className="meta-muted">
                    {detecting ? "正在切出题号…" : "未检测到框，可点上方「手动框题」"}
                  </span>
                )}
              </div>

              <div className="row-actions">
                {scanHistory.length > 0 && (
                  <button
                    type="button"
                    className="zyb-batch-toggle"
                    onClick={() => setShowHistoryModal(true)}
                  >
                    <Clock size={14} />
                    <span>历史 ({scanHistory.length})</span>
                  </button>
                )}
                {regions.length > 0 && !isWholeMode && (
                  <button
                    type="button"
                    className={`zyb-batch-toggle ${showBatchDrawer ? "active" : ""}`}
                    onClick={() => {
                      setShowBatchDrawer((prev) => {
                        const nextOpen = !prev;
                        if (nextOpen) {
                          // 打开批量收错题时默认仅勾选未收录的题目，排除已收录题
                          setSelectedRegionIds((cur) => {
                            const keptUnsaved = cur.filter((id) => !effectiveSavedRegionIds[id]);
                            if (keptUnsaved.length > 0) return keptUnsaved;
                            return unsavedWrongRegionIds.length > 0
                              ? unsavedWrongRegionIds
                              : unsavedRegionIds;
                          });
                        }
                        return nextOpen;
                      });
                    }}
                  >
                    <Layers size={14} />
                    <span>
                      批量收错题 (
                      {selectedRegionIds.filter((id) => !effectiveSavedRegionIds[id]).length})
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* 可折叠轻量批量收错题面板（点「批量收错题」才展开，平时不占视口） */}
            {showBatchDrawer && regions.length > 0 && !isWholeMode && (
              <div className="zyb-batch-panel">
                <div className="zyb-batch-head">
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn-secondary sm"
                      onClick={() =>
                        setSelectedRegionIds(
                          unsavedWrongRegionIds.length > 0
                            ? unsavedWrongRegionIds
                            : unsavedRegionIds
                        )
                      }
                    >
                      仅错题 ({unsavedWrongRegionIds.length})
                    </button>
                    <button
                      type="button"
                      className="btn-secondary sm"
                      onClick={() => setSelectedRegionIds(unsavedRegionIds)}
                    >
                      全选未收录 ({unsavedRegionIds.length})
                    </button>
                    <button
                      type="button"
                      className="btn-ghost sm"
                      onClick={() => setSelectedRegionIds([])}
                    >
                      清空
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn-primary sm"
                    disabled={
                      selectedRegionIds.filter((id) => !effectiveSavedRegionIds[id]).length === 0 ||
                      !!solvingId
                    }
                    onClick={() => void batchSolveAndSaveSelectedRegions()}
                  >
                    {batchProgress ? <LoaderCircle size={14} className="spin" /> : <CheckCircle2 size={14} />}
                    {batchProgress ||
                      `一键收录已选 ${
                        selectedRegionIds.filter((id) => !effectiveSavedRegionIds[id]).length
                      } 题`}
                  </button>
                </div>

                <div className="capsule-strip">
                  {regions.map((r, idx) => {
                    const alreadySaved = Boolean(effectiveSavedRegionIds[r.id]);
                    const checked = !alreadySaved && selectedRegionIds.includes(r.id);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        disabled={alreadySaved}
                        className={`num-capsule ${checked ? "checked" : ""} ${
                          alreadySaved ? "saved" : ""
                        } ${!alreadySaved && isWrongLikeRegion(r) ? "wrong-hint" : ""}`}
                        onClick={() => toggleRegionSelected(r.id)}
                        title={alreadySaved ? "该题已收录进错题本" : `选择第 ${idx + 1} 题`}
                      >
                        <span>第 {idx + 1} 题</span>
                        {alreadySaved ? (
                          <span className="num-capsule-saved-tag">已收录</span>
                        ) : checked ? (
                          <Check size={13} />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* iOS 大圆角结果抽屉（Segmented Control + 无框中框分组排版） */}
          <section className="zyb-sheet">
            <div className="zyb-sheet-handle" aria-hidden="true" />

            <div className="zyb-sheet-header-row">
              <div className="ios-segmented" style={{ flex: 1 }}>
                <button
                  type="button"
                  className={sheetTab === "answer" ? "active" : ""}
                  onClick={() => setSheetTab("answer")}
                >
                  规范解析
                </button>
                <button
                  type="button"
                  className={sheetTab === "diagnosis" ? "active" : ""}
                  onClick={() => setSheetTab("diagnosis")}
                >
                  原答错因
                </button>
                <button
                  type="button"
                  className={sheetTab === "guide" ? "active" : ""}
                  onClick={() => setSheetTab("guide")}
                >
                  一步步教
                </button>
              </div>

              <button
                type="button"
                className="icon-btn"
                title="识卷笔迹与筛题设置"
                aria-label="识卷高级设置"
                onClick={() => setShowScanOptions(true)}
              >
                <MoreHorizontal size={18} />
              </button>
            </div>

            {/* 常驻极速 / 深度切换条：解析前、解析后、切任意题号均可随时切换 */}
            <div className="zyb-mode-strip">
              <div className="zyb-mode-pills" role="group" aria-label="切换解题模式">
                <button
                  type="button"
                  className={solveMode === "fast" ? "active" : ""}
                  onClick={() => setSolveMode("fast")}
                >
                  <Zap size={12} />
                  极速验算
                </button>
                <button
                  type="button"
                  className={solveMode === "deep" ? "active" : ""}
                  onClick={() => setSolveMode("deep")}
                >
                  <Sparkles size={12} />
                  深度推理
                </button>
              </div>
              {activeRegion &&
              !isWholeMode &&
              currentCandidate &&
              !solvingId &&
              currentCandidate.solveModeUsed &&
              currentCandidate.solveModeUsed !== solveMode ? (
                <button
                  type="button"
                  className="btn-primary tiny"
                  onClick={() =>
                    void solveSingleRegion(activeRegion, undefined, true, {
                      mode: solveMode,
                      includeContext: solveMode === "deep",
                    })
                  }
                >
                  {solveMode === "deep" ? "用深度重解本题" : "用极速重解本题"}
                </button>
              ) : (
                <span className="zyb-mode-hint">
                  {solveMode === "deep"
                    ? "高清原图 + 深度推演（压轴题推荐）"
                    : "轻量思考验算 · 稳准省钱"}
                </span>
              )}
            </div>

            {visibleError && (
              <div
                className="alert error"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <span>{visibleError}</span>
                {activeRegion && !isWholeMode && !solvingId && (
                  <button
                    type="button"
                    className="btn-secondary sm"
                    style={{ flexShrink: 0 }}
                    onClick={() => void solveSingleRegion(activeRegion, undefined, true)}
                  >
                    重试本题
                  </button>
                )}
                {!activeRegion && !isWholeMode && !detecting && regions.length === 0 && imageDataUrl && (
                  <button
                    type="button"
                    className="btn-secondary sm"
                    style={{ flexShrink: 0 }}
                    onClick={() => void runDetectRegions(imageDataUrl)}
                  >
                    重新切题
                  </button>
                )}
              </div>
            )}
            {scanNotice && !visibleError && <div className="alert info">{scanNotice}</div>}
            {activeRegion && dirtyRegionIds[activeRegion.id] && !solvingId && (
              <div
                className="alert info"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <span>题框已微调，点击即可按新框完整重解并更新原图。</span>
                <button
                  type="button"
                  className="btn-primary sm"
                  onClick={() => void solveSingleRegion(activeRegion, undefined, true)}
                >
                  按新框重解
                </button>
              </div>
            )}

            <div className="zyb-sheet-body">
              {detecting || wholeScanning || Boolean(solvingId && solvingId === activeRegionId) ? (
                <div className="zyb-loading-box">
                  <LoaderCircle size={24} className="spin" />
                  <p>
                    {detecting
                      ? "正在识别整页试卷题目轮廓…"
                      : solveProgressText ||
                        (wholeScanning
                          ? "正在使用整图高精度识卷…"
                          : "正在为当前选中题目生成规范解析…")}
                  </p>
                  {!detecting && (
                    <span className="zyb-loading-sub">
                      已锁定确定性验算参数，确保解析严谨稳定
                    </span>
                  )}
                </div>
              ) : !currentCandidate ? (
                <div className="empty-box" style={{ padding: "24px 12px" }}>
                  <Sparkles size={26} />
                  <h3>
                    {activeRegion
                      ? `已选中「${activeRegion.indexLabel || "当前题目"}」（按需解析不乱扣费）`
                      : "点一下上方题号框"}
                  </h3>
                  <p>
                    {activeRegion
                      ? "点任意题框或下方按钮才发起 AI 解析；解过的题会自动存进「搜题历史」。"
                      : "点击你想看的那道题号，立即生成规范答案与解析并自动保存到搜题历史。"}
                  </p>
                  {activeRegion && !isWholeMode && (
                    <div className="row-actions" style={{ justifyContent: "center", marginTop: 6 }}>
                      <button
                        type="button"
                        className="btn-primary sm"
                        onClick={() =>
                          void solveSingleRegion(activeRegion, undefined, true, {
                            mode: solveMode,
                            includeContext: false,
                          })
                        }
                      >
                        <Zap size={15} />
                        {solveMode === "deep" ? "深度解析本题" : "极速解析本题"}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary sm"
                        onClick={() =>
                          void solveSingleRegion(activeRegion, undefined, true, {
                            mode: "deep",
                            includeContext: true,
                          })
                        }
                      >
                        <Sparkles size={15} />
                        深度推理 + 原图补全
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="stack-sm">
                  {/* 顶部标题行 + 1 键收录按钮 */}
                  <div className="zyb-result-head">
                    <div className="tag-group">
                      <span className="badge brand">{currentCandidate.subject}</span>
                      <span className="badge">{currentCandidate.topic}</span>
                      <span className={isUnansweredBlankCard ? "badge" : "badge warn"}>
                        {isUnansweredBlankCard ? "未作答" : currentCandidate.errorType}
                      </span>
                    </div>

                    <button
                      type="button"
                      className={isCurrentSaved ? "btn-ghost sm" : "btn-primary sm"}
                      onClick={() =>
                        void saveCandidateToBook(
                          currentCandidate,
                          isWholeMode ? currentCandidate.tempId : undefined
                        )
                      }
                    >
                      <BookmarkPlus size={15} />
                      {isCurrentSaved ? "已收录" : "收录错题"}
                    </button>
                  </div>

                  {sheetTab === "answer" && (
                    <div>
                      <div className="zyb-clean-section">
                        <div className="zyb-sec-label">识别题目</div>
                        <div className="rendered-stem">
                          <MathMarkdown content={currentCandidate.stem} />
                        </div>
                      </div>

                      <div className="zyb-clean-section">
                        <div className="zyb-sec-label">参考答案</div>
                        <MathMarkdown content={currentCandidate.correctAnswer} />
                      </div>

                      <div className="zyb-clean-section">
                        <div className="zyb-sec-label">规范分步解析</div>
                        <MathMarkdown content={currentCandidate.analysis} />
                      </div>
                    </div>
                  )}

                  {sheetTab === "diagnosis" && (
                    <div className="stack-md">
                      <div>
                        <div className="zyb-clean-section">
                          <div className="zyb-sec-label">学生黑笔原答</div>
                          <MathMarkdown content={currentCandidate.studentAnswer} />
                        </div>
                        <div className="zyb-clean-section">
                          <div className="zyb-sec-label">红/蓝笔订正与批改痕迹</div>
                          <MathMarkdown
                            content={currentCandidate.correctionNote || "未发现红/蓝笔订正痕迹"}
                          />
                        </div>
                        <div className="zyb-clean-section">
                          <div className="zyb-sec-label">
                            AI 错因分析（{currentCandidate.errorType}）
                          </div>
                          <MathMarkdown content={currentCandidate.errorReason} />
                        </div>
                      </div>

                      <div className="grid-2">
                        <label className="field">
                          <span>微调学科</span>
                          <select
                            value={currentCandidate.subject}
                            onChange={(e) => {
                              const nextSubject = e.target.value as Subject;
                              if (isWholeMode) {
                                setWholePageCandidates((prev) =>
                                  prev.map((item, i) =>
                                    i === activeWholeIdx
                                      ? { ...item, subject: nextSubject }
                                      : item
                                  )
                                );
                              } else if (activeRegionId) {
                                setSolvedByRegion((prev) => ({
                                  ...prev,
                                  [activeRegionId]: {
                                    ...currentCandidate,
                                    subject: nextSubject,
                                  },
                                }));
                              }
                              const synced = onSyncMistakeByStem?.(currentCandidate.stem, {
                                subject: nextSubject,
                              });
                              if (synced) {
                                onNotify(`已同步更新错题本中的学科为「${nextSubject}」`);
                              }
                            }}
                          >
                            {SUBJECTS.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="field">
                          <span>微调精细错因</span>
                          <select
                            value={currentCandidate.errorType}
                            onChange={(e) => {
                              const nextErrorType = e.target.value as ErrorType;
                              if (isWholeMode) {
                                setWholePageCandidates((prev) =>
                                  prev.map((item, i) =>
                                    i === activeWholeIdx
                                      ? { ...item, errorType: nextErrorType }
                                      : item
                                  )
                                );
                              } else if (activeRegionId) {
                                setSolvedByRegion((prev) => ({
                                  ...prev,
                                  [activeRegionId]: {
                                    ...currentCandidate,
                                    errorType: nextErrorType,
                                  },
                                }));
                              }
                              const synced = onSyncMistakeByStem?.(currentCandidate.stem, {
                                errorType: nextErrorType,
                              });
                              if (synced) {
                                onNotify(`已同步更新错题本中的错因分类为「${nextErrorType}」`);
                              }
                            }}
                          >
                            {getOrderedErrorTypes(currentCandidate.subject).map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </div>
                  )}

                  {sheetTab === "guide" && (
                    <div className="stack-md">
                      <div className="alert ok">
                        <strong>先不剧透完整答案：</strong>
                        你在这道题上的卡点是「{currentCandidate.errorReason}」。点击下方按钮带原题图进入 AI 导师引导对话，一步一步自己推出来！
                      </div>
                      <div className="rendered-stem">
                        <MathMarkdown content={currentCandidate.stem} />
                      </div>
                    </div>
                  )}

                  <div className="zyb-sheet-footer-actions">
                    <button
                      type="button"
                      className="btn-secondary sm"
                      onClick={() =>
                        onAskCandidate(
                          currentCandidate,
                          "step_by_step",
                          currentCandidate.croppedImageDataUrl || imageDataUrl
                        )
                      }
                    >
                      <Compass size={15} />
                      去「一步一步教」
                    </button>
                    <button
                      type="button"
                      className="btn-secondary sm"
                      onClick={() =>
                        onAskCandidate(
                          currentCandidate,
                          "direct_answer",
                          currentCandidate.croppedImageDataUrl || imageDataUrl
                        )
                      }
                    >
                      <Zap size={15} />
                      AI 图解追问
                    </button>
                    {!isWholeMode && activeRegion && (
                      <>
                        <button
                          type="button"
                          className="btn-ghost sm"
                          disabled={Boolean(solvingId)}
                          onClick={() =>
                            void solveSingleRegion(activeRegion, undefined, true, {
                              mode: solveMode,
                              includeContext: true,
                            })
                          }
                        >
                          <RefreshCw size={14} />
                          原图补全重解
                        </button>
                        <button
                          type="button"
                          className="btn-ghost sm"
                          disabled={Boolean(solvingId)}
                          onClick={() =>
                            void solveSingleRegion(activeRegion, undefined, true, {
                              mode: "deep",
                              includeContext: true,
                            })
                          }
                        >
                          <Sparkles size={14} />
                          深度推理重解
                        </button>
                      </>
                    )}
                    {isWholeMode && (
                      <button
                        type="button"
                        className="btn-ghost-danger sm"
                        onClick={() => {
                          setWholePageCandidates((prev) =>
                            prev.filter((_, i) => i !== activeWholeIdx)
                          );
                          setActiveWholeIdx(0);
                        }}
                      >
                        <Trash2 size={14} />
                        跳过此题
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* 右上角「···」识卷设置轻量弹窗 */}
      {showScanOptions && (
        <div
          className="modal-mask"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowScanOptions(false);
          }}
        >
          <div className="modal-card">
            <div className="ios-sheet-handle" aria-hidden="true" />
            <div className="modal-head">
              <div>
                <h2>搜题与笔迹设置</h2>
                <p className="meta-muted">{imageMeta || "调整笔迹识别规则与筛题范围"}</p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="关闭"
                onClick={() => setShowScanOptions(false)}
              >
                <X size={20} />
              </button>
            </div>

            <label className="field">
              <span>默认解题模式</span>
              <select
                value={solveMode}
                onChange={(e) => setSolveMode(e.target.value as "fast" | "deep")}
              >
                <option value="fast">标准极速模式（快速响应，推荐）</option>
                <option value="deep">深度推理模式（高清识图 + 深度推演，适合压轴题）</option>
              </select>
            </label>

            <label className="field">
              <span>笔迹颜色约定</span>
              <select
                value={penConvention}
                onChange={(e) => {
                  const next = e.target.value as PenConvention;
                  setPenConvention(next);
                  onUpdatePenConvention?.(next);
                }}
              >
                {(Object.keys(PEN_CONVENTION_LABEL) as PenConvention[]).map((key) => (
                  <option key={key} value={key}>
                    {PEN_CONVENTION_LABEL[key]}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid-2">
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
                <span>整图识别范围</span>
                <select
                  value={scanScope}
                  onChange={(e) => setScanScope(e.target.value as "wrong_only" | "all")}
                >
                  <option value="wrong_only">仅提错题 / 订正题</option>
                  <option value="all">整页全部题目</option>
                </select>
              </label>
            </div>

            <label className="field">
              <span>来源标注（选填）</span>
              <input
                value={sourceLabel}
                onChange={(e) => setSourceLabel(e.target.value)}
                placeholder="例如：高一英语周测 / 数学期中"
              />
            </label>

            <div className="field">
              <span>给 AI 的补充筛题要求（选填）</span>
              <div className="quick-chip-row">
                {QUICK_NOTES.map((tip) => (
                  <button
                    key={tip}
                    type="button"
                    className="symbol-chip"
                    onClick={() => setExtraNote(tip)}
                  >
                    + {tip}
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                value={extraNote}
                onChange={(e) => setExtraNote(e.target.value)}
                placeholder="例如：只看我用蓝笔订正的两道题"
              />
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn-secondary sm"
                onClick={() => {
                  setShowScanOptions(false);
                  void runDetectRegions(imageDataUrl);
                }}
              >
                按新设置重新切题
              </button>
              <button
                type="button"
                className="btn-primary sm"
                onClick={() => setShowScanOptions(false)}
              >
                完成
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 独立搜题历史弹窗 */}
      {showHistoryModal && (
        <div
          className="modal-mask"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowHistoryModal(false);
          }}
        >
          <div className="modal-card wide">
            <div className="ios-sheet-handle" aria-hidden="true" />
            <div className="modal-head">
              <div>
                <h2>搜题历史</h2>
                <p className="meta-muted">
                  每次拍照解析都会自动归档保存，当前共 {scanHistory.length} 条记录
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="关闭"
                onClick={() => setShowHistoryModal(false)}
              >
                <X size={20} />
              </button>
            </div>

            {scanHistory.length === 0 ? (
              <div className="empty-state" style={{ padding: "36px 16px" }}>
                <Clock size={30} style={{ opacity: 0.45, marginBottom: 8 }} />
                <p>暂无搜题历史记录</p>
                <span className="meta-muted">拍照解析作业或试卷后，题目与解答会自动保存在这里</span>
              </div>
            ) : (
              <>
                {(() => {
                  const subjectsInHistory = Array.from(new Set(scanHistory.map((h) => h.subject)));
                  const filteredHistory =
                    historySubjectFilter === "全部"
                      ? scanHistory
                      : scanHistory.filter((h) => h.subject === historySubjectFilter);
                  return (
                    <>
                      {subjectsInHistory.length > 1 && (
                        <div className="row-actions" style={{ flexWrap: "wrap", marginBottom: 8 }}>
                          {["全部", ...subjectsInHistory].map((subj) => (
                            <button
                              key={subj}
                              type="button"
                              className={`btn-ghost sm ${
                                historySubjectFilter === subj ? "active-pill" : ""
                              }`}
                              onClick={() => setHistorySubjectFilter(subj)}
                            >
                              {subj}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="ios-group" style={{ maxHeight: "60vh", overflowY: "auto" }}>
                        {filteredHistory.map((h) => (
                          <button
                            key={h.id}
                            type="button"
                            className="ios-row ios-row-btn"
                            onClick={() => {
                              setShowHistoryModal(false);
                              setActiveHistoryItem(h);
                            }}
                          >
                            <div className="ios-row-main" style={{ minWidth: 0 }}>
                              <span className="ios-row-title">
                                [{h.subject}] {h.topic}
                              </span>
                              <span
                                className="ios-row-subtitle"
                                style={{
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {latexToReadablePreview(h.stem).slice(0, 64)}
                              </span>
                            </div>
                            <span
                              className="ios-row-trailing"
                              style={{ fontSize: 12, color: "var(--ink-muted)" }}
                            >
                              {h.savedToMistake
                                ? "已收错题"
                                : new Date(h.createdAt).toLocaleDateString("zh-CN")}
                            </span>
                          </button>
                        ))}
                      </div>
                    </>
                  );
                })()}
              </>
            )}
          </div>
        </div>
      )}

      {/* 单条搜题历史详情弹窗 */}
      {activeHistoryItem && (
        <div
          className="modal-mask"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveHistoryItem(null);
          }}
        >
          <div className="modal-card" style={{ maxHeight: "88vh", overflowY: "auto" }}>
            <div className="ios-sheet-handle" aria-hidden="true" />
            <div className="modal-head">
              <div>
                <h2>
                  [{activeHistoryItem.subject}] {activeHistoryItem.topic}
                </h2>
                <p className="meta-muted">
                  {new Date(activeHistoryItem.createdAt).toLocaleString("zh-CN")}
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="关闭"
                onClick={() => setActiveHistoryItem(null)}
              >
                <X size={20} />
              </button>
            </div>

            {activeHistoryItem.thumbnailDataUrl && (
              <img
                src={activeHistoryItem.thumbnailDataUrl}
                alt="历史搜题原图"
                className="mistake-thumb"
                style={{ maxHeight: 220, margin: "0 auto" }}
              />
            )}

            <div className="zyb-clean-section">
              <div className="zyb-sec-label">识别题目</div>
              <div className="rendered-stem">
                <MathMarkdown content={activeHistoryItem.stem} />
              </div>
            </div>

            <div className="zyb-clean-section">
              <div className="zyb-sec-label">参考答案</div>
              <MathMarkdown content={activeHistoryItem.correctAnswer} />
            </div>

            <div className="zyb-clean-section">
              <div className="zyb-sec-label">规范分步解析</div>
              <MathMarkdown content={activeHistoryItem.analysis} />
            </div>

            <div className="zyb-sheet-footer-actions">
              <button
                type="button"
                className={activeHistoryItem.savedToMistake ? "btn-ghost sm" : "btn-primary sm"}
                onClick={() => saveHistoryToBook(activeHistoryItem)}
              >
                <BookmarkPlus size={15} />
                {activeHistoryItem.savedToMistake ? "已收进错题本" : "补录进错题本"}
              </button>
              <button
                type="button"
                className="btn-secondary sm"
                onClick={() => {
                  const cand: ScannedCandidate = {
                    tempId: activeHistoryItem.id,
                    selected: true,
                    subject: activeHistoryItem.subject,
                    topic: activeHistoryItem.topic,
                    stem: activeHistoryItem.stem,
                    studentAnswer: activeHistoryItem.studentAnswer,
                    correctionNote: activeHistoryItem.correctionNote,
                    correctAnswer: activeHistoryItem.correctAnswer,
                    analysis: activeHistoryItem.analysis,
                    errorType: activeHistoryItem.errorType,
                    errorReason: activeHistoryItem.errorReason,
                    isWrong: true,
                    croppedImageDataUrl: activeHistoryItem.thumbnailDataUrl,
                  };
                  setActiveHistoryItem(null);
                  onAskCandidate(cand, "step_by_step", activeHistoryItem.thumbnailDataUrl);
                }}
              >
                <Compass size={15} />
                继续追问
              </button>
              <button
                type="button"
                className="btn-ghost-danger sm"
                onClick={() => {
                  onDeleteScanHistory(activeHistoryItem.id);
                  setActiveHistoryItem(null);
                  onNotify("已删除该条搜题历史。");
                }}
              >
                <Trash2 size={14} />
                删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
