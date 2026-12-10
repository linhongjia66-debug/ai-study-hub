import type { DetectedQuestionRegion, NormalizedBox } from "@/types/study";

const STATUS_SEVERITY: Record<DetectedQuestionRegion["statusGuess"], number> = {
  wrong: 5,
  corrected: 4,
  unanswered: 3,
  unknown: 2,
  correct: 1,
};

const DIAGRAM_OR_OPTION_HINT_RE =
  /如图|图甲|图乙|所示|滑轮|电路|图像|实验|装置|坐标|选择|单选|多选|选项|A-D/i;

function boxArea(b: NormalizedBox): number {
  return Math.max(0, b.width) * Math.max(0, b.height);
}

function intersectionArea(a: NormalizedBox, b: NormalizedBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  if (x2 <= x1 || y2 <= y1) return 0;
  return (x2 - x1) * (y2 - y1);
}

function horizontalOverlapRatio(a: NormalizedBox, b: NormalizedBox): number {
  const overlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const minW = Math.min(a.width, b.width);
  if (minW <= 0 || overlap <= 0) return 0;
  return overlap / minW;
}

function verticalOverlapRatio(a: NormalizedBox, b: NormalizedBox): number {
  const overlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  const minH = Math.min(a.height, b.height);
  if (minH <= 0 || overlap <= 0) return 0;
  return overlap / minH;
}

function unionBox(a: NormalizedBox, b: NormalizedBox): NormalizedBox {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const x2 = Math.max(a.x + a.width, b.x + b.width);
  const y2 = Math.max(a.y + a.height, b.y + b.height);
  return {
    x: Math.max(0, x),
    y: Math.max(0, y),
    width: Math.min(1 - Math.max(0, x), x2 - x),
    height: Math.min(1 - Math.max(0, y), y2 - y),
  };
}

const ENGLISH_FRAGMENT_HINT_RE = /空|填词|选词|完形|短文|语法填空|阅读|篇/i;

function extractStandaloneQuestionKey(r: DetectedQuestionRegion): string {
  const label = (r.indexLabel || "").trim();
  const summary = (r.summary || "").trim();
  // 匹配类似 "2-1"、"2-2"、"第 1 题"、"第2题"、"13."、"20." 等独立题号
  const dashMatch = label.match(/\b(\d+\s*[-－—–]\s*\d+)\b/) || summary.match(/^(\d+\s*[-－—–]\s*\d+)\b/);
  if (dashMatch) {
    return dashMatch[1].replace(/\s+/g, "").replace(/[－—–]/g, "-");
  }
  const zhMatch = label.match(/第\s*(\d+)\s*题/);
  if (zhMatch) {
    return `q:${zhMatch[1]}`;
  }
  const numDotMatch = label.match(/^(\d+)\s*[.、．)]?$/) || summary.match(/^(\d+)\s*[.、．)]/);
  if (numDotMatch) {
    return `n:${numDotMatch[1]}`;
  }
  return "";
}

function shouldMergeBoxes(
  a: DetectedQuestionRegion,
  b: DetectedQuestionRegion
): boolean {
  // 左右不同栏的题目绝不合并
  const hOverlap = horizontalOverlapRatio(a.bbox, b.bbox);
  if (hOverlap < 0.25) {
    return false;
  }

  const inter = intersectionArea(a.bbox, b.bbox);
  const minArea = Math.min(boxArea(a.bbox), boxArea(b.bbox));
  const unionArea = boxArea(a.bbox) + boxArea(b.bbox) - inter;

  const keyA = extractStandaloneQuestionKey(a);
  const keyB = extractStandaloneQuestionKey(b);
  const hasDistinctStandaloneNumbers = Boolean(keyA && keyB && keyA !== keyB);

  // 1. 明显重叠或一方被另一方大比例包含
  // 若两者带有明确不同的独立题号（如 2-1 与 2-2），提高重叠阈值，防止紧贴的两道题误合
  const minOverlapThreshold = hasDistinctStandaloneNumbers ? 0.58 : 0.36;
  const iouThreshold = hasDistinctStandaloneNumbers ? 0.35 : 0.18;
  if (
    minArea > 0 &&
    (inter / minArea >= minOverlapThreshold || (unionArea > 0 && inter / unionArea > iouThreshold))
  ) {
    return true;
  }

  // 2. 仅针对“英语短文按行/按空切成扁长碎片”做链式合并，严禁误伤物理/数学等紧凑独立习题
  const isEnglishBlankFragment =
    a.subject === "英语" &&
    b.subject === "英语" &&
    (ENGLISH_FRAGMENT_HINT_RE.test(`${a.indexLabel} ${a.summary}`) ||
      ENGLISH_FRAGMENT_HINT_RE.test(`${b.indexLabel} ${b.summary}`) ||
      (a.bbox.height < 0.085 && b.bbox.height < 0.085));

  if (isEnglishBlankFragment && hOverlap > 0.35) {
    const gapY = Math.max(
      0,
      Math.max(b.bbox.y - (a.bbox.y + a.bbox.height), a.bbox.y - (b.bbox.y + b.bbox.height))
    );
    const mergedHeight = unionBox(a.bbox, b.bbox).height;
    const oneIsFlatFragment = a.bbox.height < 0.105 || b.bbox.height < 0.105;
    if (oneIsFlatFragment && gapY <= 0.024 && mergedHeight <= 0.55) {
      return true;
    }
  }

  return false;
}

function mergeTwoRegions(
  a: DetectedQuestionRegion,
  b: DetectedQuestionRegion
): DetectedQuestionRegion {
  const worseStatus =
    STATUS_SEVERITY[a.statusGuess] >= STATUS_SEVERITY[b.statusGuess]
      ? a.statusGuess
      : b.statusGuess;
  return {
    ...a,
    bbox: unionBox(a.bbox, b.bbox),
    statusGuess: worseStatus,
    hasRedMark: a.hasRedMark || b.hasRedMark,
    hasDiagram: a.hasDiagram || b.hasDiagram,
    hasOptions: a.hasOptions || b.hasOptions,
    summary:
      a.summary === b.summary
        ? a.summary
        : `${a.summary.slice(0, 26)}（合并整块）`,
  };
}

/**
 * 确定性碎片框合并器：
 * 防止模型把同一篇短文填空或同一道多小问大题切成十几个重叠扁框，确保「一道大题一块」。
 */
export function consolidateDetectedRegions(
  regions: DetectedQuestionRegion[]
): DetectedQuestionRegion[] {
  if (regions.length <= 1) return regions;

  const sorted = [...regions].sort((a, b) => a.bbox.y - b.bbox.y || a.bbox.x - b.bbox.x);
  let mergedList = sorted.map((r) => ({ ...r, bbox: { ...r.bbox } }));

  let changed = true;
  while (changed) {
    changed = false;
    const next: DetectedQuestionRegion[] = [];
    for (const item of mergedList) {
      const targetIdx = next.findIndex((existing) => shouldMergeBoxes(existing, item));
      if (targetIdx !== -1) {
        next[targetIdx] = mergeTwoRegions(next[targetIdx], item);
        changed = true;
      } else {
        next.push(item);
      }
    }
    mergedList = next;
  }

  return mergedList.map((r, idx) => ({
    ...r,
    indexLabel: r.indexLabel || `第 ${idx + 1} 题`,
  }));
}

/**
 * 确定性安全留白与防漏图/防漏选项扩展器：
 * 1. 给每个框四周增加防裁切安全留白（底部多留白防削选项），严格不侵占同栏上下题或左右相邻栏。
 * 2. 若某题位于同栏最底部、下方仍留有大片页面空间、且含配图/选项信号但框体偏矮，
 *    自动适度向下延伸，兜底包住紧邻题干下方的配图（图甲/图乙）和 A/B/C/D 选项。
 */
export function expandRegionBoxesSafely(
  regions: DetectedQuestionRegion[]
): DetectedQuestionRegion[] {
  if (regions.length === 0) return regions;

  const basePadTop = 0.008;
  const basePadBottom = 0.024;
  const basePadX = 0.01;

  return regions.map((region, idx) => {
    const b = region.bbox;
    const curLeft = b.x;
    const curTop = b.y;
    const curRight = b.x + b.width;
    const curBottom = b.y + b.height;

    let nearestUpperBottom = 0;
    let nearestLowerTop = 1;
    let hasLowerInSameCol = false;
    let nearestLeftColRight = 0;
    let nearestRightColLeft = 1;

    for (let j = 0; j < regions.length; j++) {
      if (j === idx) continue;
      const o = regions[j].bbox;
      const oLeft = o.x;
      const oTop = o.y;
      const oRight = o.x + o.width;
      const oBottom = o.y + o.height;

      // 同栏上下邻题检测
      if (horizontalOverlapRatio(b, o) >= 0.3) {
        if (oBottom <= curTop + 0.01 && oBottom > nearestUpperBottom) {
          nearestUpperBottom = oBottom;
        }
        if (oTop >= curBottom - 0.01 && oTop < nearestLowerTop) {
          nearestLowerTop = oTop;
          hasLowerInSameCol = true;
        }
      }

      // 同行左右邻栏检测
      if (verticalOverlapRatio(b, o) >= 0.25) {
        if (oRight <= curLeft + 0.01 && oRight > nearestLeftColRight) {
          nearestLeftColRight = oRight;
        }
        if (oLeft >= curRight - 0.01 && oLeft < nearestRightColLeft) {
          nearestRightColLeft = oLeft;
        }
      }
    }

    const gapTop = Math.max(0, curTop - nearestUpperBottom);
    const gapBottom = Math.max(0, nearestLowerTop - curBottom);
    const gapLeft = Math.max(0, curLeft - nearestLeftColRight);
    const gapRight = Math.max(0, nearestRightColLeft - curRight);

    const addTop =
      nearestUpperBottom > 0 ? Math.min(basePadTop, gapTop * 0.35) : Math.min(basePadTop, curTop);

    // 底部防削选项：有下邻题时最多吃掉 72% 缝隙（优先给上方题的选项行留白），无下邻题时可吃满留白
    let desiredBottomPad = basePadBottom;
    const likelyHasBelowAssets =
      Boolean(region.hasDiagram) ||
      Boolean(region.hasOptions) ||
      DIAGRAM_OR_OPTION_HINT_RE.test(region.summary || "");

    // 栏底题常见“只框到题干末行，漏了下方图甲/图乙和选项”：下方空白 >= 12% 且自身高度 < 0.38 时有限度下探
    // 若同时含配图+选项（如物理选考题），允许适当多探一点；否则封顶更保守，避免漏检下方多题时吞掉半张纸
    if (!hasLowerInSameCol && likelyHasBelowAssets && gapBottom >= 0.12 && b.height < 0.38) {
      const hasBoth = Boolean(region.hasDiagram) && Boolean(region.hasOptions);
      const maxExtra = hasBoth ? 0.26 : 0.14;
      const ratio = hasBoth ? 0.65 : 0.4;
      desiredBottomPad = Math.max(basePadBottom, Math.min(maxExtra, gapBottom * ratio));
    }

    const addBottom = hasLowerInSameCol
      ? Math.min(basePadBottom, gapBottom * 0.55)
      : Math.min(desiredBottomPad, gapBottom);

    const addLeft =
      nearestLeftColRight > 0 ? Math.min(basePadX, gapLeft * 0.35) : Math.min(basePadX, curLeft);
    const addRight =
      nearestRightColLeft < 1
        ? Math.min(basePadX, gapRight * 0.35)
        : Math.min(basePadX, 1 - curRight);

    const nextLeft = Math.max(0, curLeft - addLeft);
    const nextTop = Math.max(0, curTop - addTop);
    const nextRight = Math.min(1, curRight + addRight);
    const nextBottom = Math.min(1, curBottom + addBottom);

    return {
      ...region,
      bbox: {
        x: Number(nextLeft.toFixed(4)),
        y: Number(nextTop.toFixed(4)),
        width: Number(Math.max(0.05, nextRight - nextLeft).toFixed(4)),
        height: Number(Math.max(0.05, nextBottom - nextTop).toFixed(4)),
      },
    };
  });
}
