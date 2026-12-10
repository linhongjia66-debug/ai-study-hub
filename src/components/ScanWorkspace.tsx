"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookmarkPlus,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Image as ImageIcon,
  Layers,
  LoaderCircle,
  MoreHorizontal,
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
  rotateImageDataUrl,
} from "@/lib/image-utils";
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

export function ScanWorkspace({
  settings,
  hasServerKey,
  scanHistory,
  onRecordScanHistory,
  onDeleteScanHistory,
  onMarkScanHistorySaved,
  onSaveMistakes,
  onAskCandidate,
  onNotify,
}: {
  settings: AiSettings;
  hasServerKey: boolean;
  scanHistory: ScanHistoryItem[];
  onRecordScanHistory: (entries: ScanHistoryItem[]) => void;
  onDeleteScanHistory: (id: string) => void;
  onMarkScanHistorySaved: (id: string) => void;
  onSaveMistakes: (items: MistakeItem[]) => void;
  onAskCandidate: (candidate: ScannedCandidate, mode: TutorMode, imageDataUrl?: string) => void;
  onNotify: (msg: string) => void;
}) {
  const [imageDataUrl, setImageDataUrl] = useState("");
  const [imageMeta, setImageMeta] = useState("");
  const [penConvention, setPenConvention] = useState<PenConvention>(
    "black_answer_red_correction"
  );
  const [subjectHint, setSubjectHint] = useState("自动识别");
  const [sourceLabel, setSourceLabel] = useState("");
  const [extraNote, setExtraNote] = useState("");
  const [scanScope, setScanScope] = useState<"wrong_only" | "all">("wrong_only");
  const [solveMode, setSolveMode] = useState<"fast" | "deep">("fast");
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [activeHistoryItem, setActiveHistoryItem] = useState<ScanHistoryItem | null>(null);

  // 两步走状态
  const [detecting, setDetecting] = useState(false);
  const [solvingId, setSolvingId] = useState("");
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

  function resetAllResults() {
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
    setDetecting(true);
    setScanError("");
    setRegionErrors({});
    setScanNotice("");
    setWholePageCandidates([]);
    try {
      // 阿里云读光 OCR 按张计费，传 1440px 高清图可显著提升小字与密集习题切题准确率
      const detectImageUrl = await downscaleImageDataUrl(targetDataUrl, 1440, 0.84);
      const res = await fetch("/api/ai/detect", {
        method: "POST",
        headers: buildAiRequestHeaders(settings),
        body: JSON.stringify({
          imageDataUrl: detectImageUrl,
          penConvention: overridePen || penConvention,
          subjectHint,
        }),
      });
      const data = (await res.json()) as {
        regions?: DetectedQuestionRegion[];
        notice?: string;
        error?: string;
      };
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

      // 切完题后仅选中首题，不自动盲解，等你点哪道题才解哪道题（避免浪费 API 费用）
      const firstTarget = data.regions.find(isWrongLikeRegion) || data.regions[0];
      if (firstTarget) {
        setActiveRegionId(firstTarget.id);
      }
    } catch (e) {
      setScanError(e instanceof Error ? e.message : "整页切题失败");
    } finally {
      setDetecting(false);
    }
  }

  async function handleFile(file: File) {
    if (!file.type.startsWith("image/")) {
      setScanError("请上传 JPG、PNG 或 WebP 格式的作业/试卷照片。");
      return;
    }
    resetAllResults();
    try {
      const compressed = await compressImageFile(file);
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
    resetAllResults();
    const demoUrl = buildDemoSampleSheetDataUrl();
    setImageDataUrl(demoUrl);
    setImageMeta("演示作业样卷（高一物理 2 道题）");
    setSubjectHint("物理");
    setSourceLabel("高一物理周测（演示样卷）");
    void runDetectRegions(demoUrl);
  }

  async function handleRotateImage() {
    if (!imageDataUrl) return;
    try {
      const rotated = await rotateImageDataUrl(imageDataUrl, 90);
      setImageDataUrl(rotated.dataUrl);
      setImageMeta(`已旋转 · ${rotated.width}×${rotated.height} · 约 ${rotated.sizeKb} KB`);
      resetAllResults();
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
    const includeContext = Boolean(options?.includeContext);

    setSolvingId(region.id);
    setRegionErrors((prev) => {
      if (!prev[region.id]) return prev;
      const next = { ...prev };
      delete next[region.id];
      return next;
    });
    try {
      const croppedUrl = await cropImageDataUrl(sourceUrl, region.bbox);
      const contextUrl = includeContext
        ? await downscaleImageDataUrl(sourceUrl, 1024, 0.72)
        : undefined;
      const res = await fetch("/api/ai/scan", {
        method: "POST",
        headers: buildAiRequestHeaders(settings),
        body: JSON.stringify({
          imageDataUrl: croppedUrl,
          contextImageDataUrl: contextUrl,
          subjectHint: subjectHint === "自动识别" ? region.subject : subjectHint,
          extraNote: extraNote.trim() || undefined,
          scanScope: "cropped_focus",
          penConvention,
          regionId: region.id,
          ocrText: region.ocrText,
          solveMode: effectiveMode,
        }),
      });
      const data = (await res.json()) as {
        items?: ScannedCandidate[];
        notice?: string;
        error?: string;
      };
      if (!res.ok || !data.items || data.items.length === 0) {
        throw new Error(data.error || "该框选区域解析失败");
      }
      const primary = mergeBlockCandidates(data.items, region.id, croppedUrl);
      setSolvedByRegion((prev) => ({ ...prev, [region.id]: primary }));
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
      const msg = e instanceof Error ? e.message : "单题解析失败";
      setRegionErrors((prev) => ({ ...prev, [region.id]: msg }));
      return null;
    } finally {
      setSolvingId((cur) => (cur === region.id ? "" : cur));
    }
  }

  async function runWholePageScan() {
    if (!imageDataUrl || wholeScanning) return;
    setWholeScanning(true);
    setScanError("");
    setScanNotice("");
    setActiveRegionId("");
    try {
      const res = await fetch("/api/ai/scan", {
        method: "POST",
        headers: buildAiRequestHeaders(settings),
        body: JSON.stringify({
          imageDataUrl,
          subjectHint,
          extraNote: extraNote.trim() || undefined,
          scanScope,
          penConvention,
          solveMode,
        }),
      });
      const data = (await res.json()) as {
        items?: ScannedCandidate[];
        skippedCorrectCount?: number;
        notice?: string;
        error?: string;
      };
      if (!res.ok || !data.items) {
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
    }
  }

  function handleAddManualRegion(bbox: NormalizedBox) {
    const idx = regions.length + 1;
    const manual: DetectedQuestionRegion = {
      id: `reg-manual-${Date.now()}`,
      indexLabel: `第 ${idx} 题`,
      bbox,
      summary: "手动框选题目区域",
      subject: subjectHint === "自动识别" ? "物理" : (subjectHint as Subject),
      statusGuess: "wrong",
      hasRedMark: true,
      isManual: true,
    };
    setRegions((prev) => [...prev, manual]);
    setSelectedRegionIds((prev) => [...prev, manual.id]);
    setInteractionMode("pick");
    void solveSingleRegion(manual);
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
    const targetRegions = regions.filter((r) => selectedRegionIds.includes(r.id));
    if (targetRegions.length === 0 || solvingId) {
      onNotify("请先在上方题号里点选要收录的题目。");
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
          const croppedUrl = await cropImageDataUrl(imageDataUrl, reg.bbox);
          const res = await fetch("/api/ai/scan", {
            method: "POST",
            headers: buildAiRequestHeaders(settings),
            body: JSON.stringify({
              imageDataUrl: croppedUrl,
              subjectHint: subjectHint === "自动识别" ? reg.subject : subjectHint,
              extraNote: extraNote.trim() || undefined,
              scanScope: "cropped_focus",
              penConvention,
              regionId: reg.id,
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

  const isCurrentSaved = isWholeMode
    ? !!(currentCandidate && savedWholeIds[currentCandidate.tempId])
    : !!(activeRegionId && savedRegionIds[activeRegionId]);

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
    <div className="stack-lg">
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
        /* 未上传图片态：苹果原生 Large Title + 分层拍摄卡 + Inset Grouped 偏好设置 */
        <div className="stack-lg">
          <div className="ios-large-title-bar">
            <div>
              <h1 className="ios-large-title">拍题搜题</h1>
              <p className="ios-large-subtitle">
                整页按大题切块 · 点题号秒看解析
                {isLiveAi ? ` · ${settings.visionModel}` : " · 支持样卷试玩"}
              </p>
            </div>
          </div>

          <section
            className="ios-camera-card"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFile(f);
            }}
          >
            <div className="ios-camera-glyph">
              <Camera size={30} />
            </div>
            <div>
              <h2>拍整页作业或试卷</h2>
              <p>上传后自动识别每道完整大题，也可在桌面直接按 Ctrl + V 粘贴截图</p>
            </div>
            <div className="ios-camera-actions">
              <button
                type="button"
                className="btn-primary wide"
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={18} />
                拍照识题
              </button>
              <button
                type="button"
                className="btn-secondary wide"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImageIcon size={18} />
                从相册选取
              </button>
            </div>
            <button type="button" className="btn-text" onClick={loadDemoImage}>
              <Sparkles size={15} />
              加载高一物理样卷试玩
            </button>
          </section>

          <div className="ios-section-header">解题模式（省钱控制）</div>
          <div className="ios-group">
            <button
              type="button"
              className="ios-row ios-row-btn"
              onClick={() => setSolveMode("fast")}
            >
              <div className="ios-row-main">
                <span className="ios-row-title">省钱极速模式（默认推荐）</span>
                <span className="ios-row-subtitle">
                  仅发单题裁剪图、关闭长思考链，大幅省 Token；遇难题可单题一键升级重解
                </span>
              </div>
              {solveMode === "fast" && (
                <span className="ios-row-trailing" style={{ color: "var(--brand)" }}>
                  <Check size={18} />
                </span>
              )}
            </button>
            <button
              type="button"
              className="ios-row ios-row-btn"
              onClick={() => setSolveMode("deep")}
            >
              <div className="ios-row-main">
                <span className="ios-row-title">深度推理模式</span>
                <span className="ios-row-subtitle">
                  开启长思考链与高分辨率识图，准确率更高但 Token 消耗明显增加
                </span>
              </div>
              {solveMode === "deep" && (
                <span className="ios-row-trailing" style={{ color: "var(--brand)" }}>
                  <Check size={18} />
                </span>
              )}
            </button>
          </div>

          <div className="ios-section-header">笔迹颜色约定</div>
          <div className="ios-group">
            {(Object.keys(PEN_CONVENTION_LABEL) as PenConvention[]).map((k) => {
              const selected = penConvention === k;
              return (
                <button
                  key={k}
                  type="button"
                  className="ios-row ios-row-btn"
                  onClick={() => setPenConvention(k)}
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

          {scanHistory.length > 0 && (
            <>
              <div className="ios-section-header">
                最近搜题历史（自动保存 · 共 {scanHistory.length} 条）
              </div>
              <div className="ios-group">
                {scanHistory.slice(0, 12).map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    className="ios-row ios-row-btn"
                    onClick={() => setActiveHistoryItem(h)}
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
                        {h.stem.replace(/\$+/g, "").slice(0, 48)}
                      </span>
                    </div>
                    <span className="ios-row-trailing" style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                      {h.savedToMistake ? "已收错题" : new Date(h.createdAt).toLocaleDateString("zh-CN")}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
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
              savedIds={savedRegionIds}
              onModeChange={setInteractionMode}
              onSelectRegion={(reg) => void solveSingleRegion(reg)}
              onAddManualRegion={handleAddManualRegion}
              onUpdateRegionBox={(id, bbox) => {
                setRegions((prev) => prev.map((r) => (r.id === id ? { ...r, bbox } : r)));
                setDirtyRegionIds((prev) => ({ ...prev, [id]: true }));
              }}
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
                setImageDataUrl("");
                setImageMeta("");
                resetAllResults();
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
                    onClick={() => setShowBatchDrawer((v) => !v)}
                  >
                    <Layers size={14} />
                    <span>批量收错题 ({selectedRegionIds.length})</span>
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
                          wrongRegions.length > 0
                            ? wrongRegions.map((r) => r.id)
                            : regions.map((r) => r.id)
                        )
                      }
                    >
                      仅错题 ({wrongRegions.length})
                    </button>
                    <button
                      type="button"
                      className="btn-secondary sm"
                      onClick={() => setSelectedRegionIds(regions.map((r) => r.id))}
                    >
                      全选 ({regions.length})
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
                    disabled={selectedRegionIds.length === 0 || !!solvingId}
                    onClick={() => void batchSolveAndSaveSelectedRegions()}
                  >
                    {batchProgress ? <LoaderCircle size={14} className="spin" /> : <CheckCircle2 size={14} />}
                    {batchProgress || `一键收录已选 ${selectedRegionIds.length} 题`}
                  </button>
                </div>

                <div className="capsule-strip">
                  {regions.map((r, idx) => {
                    const checked = selectedRegionIds.includes(r.id);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        className={`num-capsule ${checked ? "checked" : ""} ${
                          isWrongLikeRegion(r) ? "wrong-hint" : ""
                        }`}
                        onClick={() => toggleRegionSelected(r.id)}
                      >
                        <span>第 {idx + 1} 题</span>
                        {checked && <Check size={13} />}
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
              {detecting || wholeScanning || (solvingId && !currentCandidate) ? (
                <div className="zyb-loading-box">
                  <LoaderCircle size={24} className="spin" />
                  <p>
                    {detecting
                      ? "正在识别整页试卷题目轮廓…"
                      : wholeScanning
                        ? "正在使用整图高精度识卷…"
                        : "正在为当前选中题目生成规范解析…"}
                  </p>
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
                        {solveMode === "deep" ? "深度解析本题" : "省钱极速解析本题"}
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

                      {!isWholeMode && activeRegionId && (
                        <div className="grid-2">
                          <label className="field">
                            <span>微调学科</span>
                            <select
                              value={currentCandidate.subject}
                              onChange={(e) =>
                                setSolvedByRegion((prev) => ({
                                  ...prev,
                                  [activeRegionId]: {
                                    ...currentCandidate,
                                    subject: e.target.value as Subject,
                                  },
                                }))
                              }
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
                              onChange={(e) =>
                                setSolvedByRegion((prev) => ({
                                  ...prev,
                                  [activeRegionId]: {
                                    ...currentCandidate,
                                    errorType: e.target.value as ErrorType,
                                  },
                                }))
                              }
                            >
                              {getOrderedErrorTypes(currentCandidate.subject).map((t) => (
                                <option key={t} value={t}>
                                  {t}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      )}
                    </div>
                  )}

                  {sheetTab === "guide" && (
                    <div className="stack-md">
                      <div className="alert ok">
                        <strong>先不剧透完整答案：</strong>
                        你在这道题上的卡点是「{currentCandidate.errorReason}」。点击下方按钮带原题图进入 DeepSeek 引导对话，一步一步自己推出来！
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
                      DeepSeek 图解追问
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
              <span>默认解题模式（控制 API 消耗）</span>
              <select
                value={solveMode}
                onChange={(e) => setSolveMode(e.target.value as "fast" | "deep")}
              >
                <option value="fast">省钱极速模式（单图 + 关闭长思考，推荐）</option>
                <option value="deep">深度推理模式（高分辨率 + 思考链，耗费较高）</option>
              </select>
            </label>

            <label className="field">
              <span>笔迹颜色约定</span>
              <select
                value={penConvention}
                onChange={(e) => setPenConvention(e.target.value as PenConvention)}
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

      {/* 搜题历史列表弹窗 */}
      {showHistoryModal && (
        <div
          className="modal-mask"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowHistoryModal(false);
          }}
        >
          <div className="modal-card">
            <div className="ios-sheet-handle" aria-hidden="true" />
            <div className="modal-head">
              <div>
                <h2>最近搜题历史</h2>
                <p className="meta-muted">每次解析都会自动保存，共 {scanHistory.length} 条</p>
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
            <div className="ios-group" style={{ maxHeight: "60vh", overflowY: "auto" }}>
              {scanHistory.map((h) => (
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
                      {h.stem.replace(/\$+/g, "").slice(0, 50)}
                    </span>
                  </div>
                  <span className="ios-row-trailing" style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                    {h.savedToMistake ? "已收错题" : new Date(h.createdAt).toLocaleDateString("zh-CN")}
                  </span>
                </button>
              ))}
            </div>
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
