import type {
  GeneratedQuestion,
  MistakeItem,
  ParentEncouragement,
  ReviewSelfRating,
  StudyWorkspaceData,
} from "@/types/study";

/**
 * 默认艾宾浩斯复习间隔（天）：1 → 3 → 7 → 15 天，共 4 轮晋级为已攻克
 */
export const REVIEW_INTERVAL_DAYS = [1, 3, 7, 15] as const;
export const HINTED_RETRY_DAYS = 2;
export const STUCK_RETRY_DAYS = 1;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 将 Date 转为本地 YYYY-MM-DD 键，避免跨时区导致打卡日期偏移
 */
export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysIso(baseDate: Date, days: number): string {
  const next = new Date(baseDate.getTime() + days * DAY_MS);
  return next.toISOString();
}

/**
 * 为新收录错题初始化艾宾浩斯排程（明天首次复盘）
 */
export function withInitialReviewSchedule(
  item: MistakeItem,
  now: Date = new Date()
): MistakeItem {
  if (item.status === "mastered") {
    return {
      ...item,
      reviewStage: item.reviewStage ?? REVIEW_INTERVAL_DAYS.length,
      nextReviewAt: undefined,
    };
  }
  return {
    ...item,
    reviewStage: item.reviewStage ?? 0,
    nextReviewAt: item.nextReviewAt || addDaysIso(now, REVIEW_INTERVAL_DAYS[0]),
  };
}

/**
 * 获取某道错题生效中的下次复习时间（无缝兼容无 nextReviewAt 的老数据）
 */
export function getEffectiveNextReviewAt(item: MistakeItem): string | null {
  if (item.status === "mastered") return null;
  if (item.nextReviewAt) return item.nextReviewAt;
  const created = new Date(item.createdAt);
  if (Number.isNaN(created.getTime())) {
    return new Date(0).toISOString();
  }
  return addDaysIso(created, REVIEW_INTERVAL_DAYS[0]);
}

/**
 * 判断某道错题在当前本地日期是否已到期需要复习
 */
export function isMistakeDueForReview(item: MistakeItem, now: Date = new Date()): boolean {
  if (item.status === "mastered") return false;
  const nextIso = getEffectiveNextReviewAt(item);
  if (!nextIso) return false;
  const nextDate = new Date(nextIso);
  if (Number.isNaN(nextDate.getTime())) return true;
  return toLocalDateKey(nextDate) <= toLocalDateKey(now);
}

/**
 * 格式化下次复习文案，便于卡片徽章直观展示
 */
export function formatReviewScheduleLabel(item: MistakeItem, now: Date = new Date()): string {
  if (item.status === "mastered") return "已独立攻克";
  const nextIso = getEffectiveNextReviewAt(item);
  if (!nextIso) return "待复习";
  const nextDate = new Date(nextIso);
  if (Number.isNaN(nextDate.getTime())) return "今日待复习";

  const todayKey = toLocalDateKey(now);
  const nextKey = toLocalDateKey(nextDate);
  if (nextKey < todayKey) return "已超期 · 优先复盘";
  if (nextKey === todayKey) return "今日到期复习";

  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startNext = new Date(
    nextDate.getFullYear(),
    nextDate.getMonth(),
    nextDate.getDate()
  ).getTime();
  const diffDays = Math.max(1, Math.round((startNext - startToday) / DAY_MS));
  return `${diffDays} 天后复习`;
}

/**
 * 根据刷卡三档自评推进错题艾宾浩斯排程与状态
 */
export function applyReviewRating(
  item: MistakeItem,
  rating: ReviewSelfRating,
  now: Date = new Date()
): { updated: MistakeItem; nextSummary: string } {
  const currentStage = Math.max(0, Math.min(REVIEW_INTERVAL_DAYS.length, item.reviewStage ?? 0));
  const nowIso = now.toISOString();

  if (rating === "independent") {
    const nextStage = currentStage + 1;
    // 完成 1→3→7→15 天全部 4 轮后自动晋级为已攻克
    if (nextStage >= REVIEW_INTERVAL_DAYS.length) {
      return {
        updated: {
          ...item,
          status: "mastered",
          reviewStage: REVIEW_INTERVAL_DAYS.length,
          nextReviewAt: undefined,
          practiceCount: item.practiceCount + 1,
          correctCount: item.correctCount + 1,
          lastReviewedAt: nowIso,
        },
        nextSummary: "已完成全部 4 轮复盘，晋级为「已独立攻克」！",
      };
    }
    const waitDays = REVIEW_INTERVAL_DAYS[nextStage];
    return {
      updated: {
        ...item,
        status: "practicing",
        reviewStage: nextStage,
        nextReviewAt: addDaysIso(now, waitDays),
        practiceCount: item.practiceCount + 1,
        correctCount: item.correctCount + 1,
        lastReviewedAt: nowIso,
      },
      nextSummary: `已进入第 ${nextStage + 1}/${REVIEW_INTERVAL_DAYS.length} 轮，${waitDays} 天后再复测`,
    };
  }

  if (rating === "hinted") {
    const nextStage = Math.max(0, currentStage - 1);
    return {
      updated: {
        ...item,
        status: "practicing",
        reviewStage: nextStage,
        nextReviewAt: addDaysIso(now, HINTED_RETRY_DAYS),
        practiceCount: item.practiceCount + 1,
        lastReviewedAt: nowIso,
      },
      nextSummary: `已安排 ${HINTED_RETRY_DAYS} 天后再次巩固`,
    };
  }

  // stuck：重置回第 0 阶段，明天继续复盘
  return {
    updated: {
      ...item,
      status: "practicing",
      reviewStage: 0,
      nextReviewAt: addDaysIso(now, STUCK_RETRY_DAYS),
      practiceCount: item.practiceCount + 1,
      lastReviewedAt: nowIso,
    },
    nextSummary: "已重置记忆节点，明天再次提醒复盘",
  };
}

/**
 * 记录今日活跃学习日期（去重并倒序保留近 180 天）
 */
export function recordStudyActivityDate(
  existing: string[] | undefined,
  now: Date = new Date()
): string[] {
  const today = toLocalDateKey(now);
  const set = new Set<string>(
    (existing || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
  );
  set.add(today);
  return [...set].sort((a, b) => (a > b ? -1 : a < b ? 1 : 0)).slice(0, 180);
}

/**
 * 计算连续打卡天数（若今日尚未打卡但昨日已打卡，保留昨日延续的连续天数，避免白天打开即归零）
 */
export function calculateStreakDays(
  existing: string[] | undefined,
  now: Date = new Date()
): { streakDays: number; studiedToday: boolean } {
  const set = new Set<string>(
    (existing || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
  );
  const todayKey = toLocalDateKey(now);
  const studiedToday = set.has(todayKey);

  let cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!studiedToday) {
    cursor = new Date(cursor.getTime() - DAY_MS);
    if (!set.has(toLocalDateKey(cursor))) {
      return { streakDays: 0, studiedToday: false };
    }
  }

  let streak = 0;
  while (set.has(toLocalDateKey(cursor))) {
    streak += 1;
    cursor = new Date(cursor.getTime() - DAY_MS);
  }
  return { streakDays: streak, studiedToday };
}

/**
 * 判断某道错题是否存在学生尚未点击“已看懂”的老师批注
 */
export function hasUnreadTeacherNote(item: MistakeItem): boolean {
  if (!item.teacherNote || !item.teacherNote.trim()) return false;
  if (!item.teacherNoteReadAt) return true;
  if (item.teacherNoteUpdatedAt) {
    return new Date(item.teacherNoteUpdatedAt).getTime() > new Date(item.teacherNoteReadAt).getTime();
  }
  return false;
}

export interface TodayQueueSummary {
  unreadTeacherNotes: MistakeItem[];
  pendingTeacherPractices: GeneratedQuestion[];
  dueMistakes: MistakeItem[];
  totalDueMistakes: number;
  unreadParentMessages: ParentEncouragement[];
  totalPendingCount: number;
  estimatedMinutes: number;
  streakDays: number;
  studiedToday: boolean;
}

/**
 * 聚合首屏「今日待办条」与沉浸式「今日攻克流」所需的全部任务
 */
export function buildTodayQueue(
  data: Pick<StudyWorkspaceData, "mistakes" | "practices" | "studyActivityDates" | "parentMessages">,
  now: Date = new Date(),
  dueLimit = 10
): TodayQueueSummary {
  const mistakes = Array.isArray(data.mistakes) ? data.mistakes : [];
  const practices = Array.isArray(data.practices) ? data.practices : [];
  const parentMessages = Array.isArray(data.parentMessages) ? data.parentMessages : [];

  const unreadTeacherNotes = mistakes.filter(hasUnreadTeacherNote);
  const pendingTeacherPractices = practices.filter((p) => p.assignedByTeacher && !p.gradedAt);

  const allDue = mistakes
    .filter((m) => isMistakeDueForReview(m, now))
    .sort((a, b) => {
      const timeA = new Date(getEffectiveNextReviewAt(a) || 0).getTime();
      const timeB = new Date(getEffectiveNextReviewAt(b) || 0).getTime();
      if (timeA !== timeB) return timeA - timeB;
      return (a.reviewStage ?? 0) - (b.reviewStage ?? 0);
    });

  const dueMistakes = allDue.slice(0, Math.max(1, dueLimit));
  const unreadParentMessages = parentMessages.filter((msg) => !msg.readAt);

  const totalPendingCount =
    unreadTeacherNotes.length + pendingTeacherPractices.length + allDue.length;

  const rawMinutes =
    unreadTeacherNotes.length * 0.5 +
    pendingTeacherPractices.length * 3 +
    dueMistakes.length * 1;
  const estimatedMinutes = totalPendingCount === 0 ? 0 : Math.max(1, Math.ceil(rawMinutes));

  const { streakDays, studiedToday } = calculateStreakDays(data.studyActivityDates, now);

  return {
    unreadTeacherNotes,
    pendingTeacherPractices,
    dueMistakes,
    totalDueMistakes: allDue.length,
    unreadParentMessages,
    totalPendingCount,
    estimatedMinutes,
    streakDays,
    studiedToday,
  };
}

/**
 * 规范化题干文本，用于拍搜收录防重复入库
 */
export function normalizeStemForDedup(stem: string): string {
  return String(stem || "")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "")
    .trim();
}

export function findMatchingMistake(
  existingMistakes: MistakeItem[],
  candidateStem: string
): MistakeItem | undefined {
  const norm = normalizeStemForDedup(candidateStem);
  if (norm.length < 10) return undefined;
  return existingMistakes.find((m) => {
    const existingNorm = normalizeStemForDedup(m.stem);
    if (existingNorm.length < 10) return false;
    if (existingNorm === norm) return true;
    const shorter = existingNorm.length <= norm.length ? existingNorm : norm;
    const longer = existingNorm.length > norm.length ? existingNorm : norm;
    return shorter.length >= 18 && longer.includes(shorter);
  });
}

export function isDuplicateMistakeStem(
  existingMistakes: MistakeItem[],
  candidateStem: string
): boolean {
  return Boolean(findMatchingMistake(existingMistakes, candidateStem));
}

/**
 * 同步分离待新增错题与重复题，避免在 React 异步 setState updater 外部读取计数导致“少 1”
 */
export function partitionNewMistakes(
  existingMistakes: MistakeItem[],
  incoming: MistakeItem[],
  now: Date = new Date()
): { fresh: MistakeItem[]; skippedCount: number } {
  const seen = [...existingMistakes];
  const fresh: MistakeItem[] = [];
  let skippedCount = 0;

  for (const item of incoming) {
    if (isDuplicateMistakeStem(seen, item.stem)) {
      skippedCount += 1;
      continue;
    }
    const scheduled = withInitialReviewSchedule(item, now);
    fresh.push(scheduled);
    seen.push(scheduled);
  }

  return { fresh, skippedCount };
}
