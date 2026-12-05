import type { DetectedQuestionRegion, NormalizedBox } from "@/types/study";

const STATUS_SEVERITY: Record<DetectedQuestionRegion["statusGuess"], number> = {
  wrong: 5,
  corrected: 4,
  unanswered: 3,
  unknown: 2,
  correct: 1,
};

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

function shouldMergeBoxes(
  a: DetectedQuestionRegion,
  b: DetectedQuestionRegion
): boolean {
  const inter = intersectionArea(a.bbox, b.bbox);
  const minArea = Math.min(boxArea(a.bbox), boxArea(b.bbox));
  const unionArea = boxArea(a.bbox) + boxArea(b.bbox) - inter;

  // 1. 明显重叠或一方被另一方包含 >= 32%
  if (minArea > 0 && (inter / minArea >= 0.32 || (unionArea > 0 && inter / unionArea > 0.16))) {
    return true;
  }

  // 2. 典型“英语短文按行/按空切成扁长碎片”：高度都很扁(<0.105)、同学科、水平重叠、垂直紧密相连(gap <= 0.024)
  const horizOverlap =
    Math.min(a.bbox.x + a.bbox.width, b.bbox.x + b.bbox.width) -
    Math.max(a.bbox.x, b.bbox.x);
  const minWidth = Math.min(a.bbox.width, b.bbox.width);
  if (minWidth > 0 && horizOverlap / minWidth > 0.35) {
    const gapY = Math.max(
      0,
      Math.max(b.bbox.y - (a.bbox.y + a.bbox.height), a.bbox.y - (b.bbox.y + b.bbox.height))
    );
    const oneIsFlatFragment = a.bbox.height < 0.105 || b.bbox.height < 0.105;
    if (oneIsFlatFragment && a.subject === b.subject && gapY <= 0.024) {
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
