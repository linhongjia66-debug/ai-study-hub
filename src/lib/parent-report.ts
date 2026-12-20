import type { MistakeItem, Subject, StudyWorkspaceData } from "@/types/study";

const DAY_MS = 24 * 60 * 60 * 1000;
const REPORT_SUBJECTS: Subject[] = [
  "物理",
  "数学",
  "化学",
  "生物",
  "英语",
  "语文",
  "政治",
  "历史",
  "地理",
  "其他",
];

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isMistakeDueForReviewLocal(item: MistakeItem, now: Date): boolean {
  if (item.status === "mastered") return false;
  const nextIso =
    item.nextReviewAt ||
    (item.createdAt ? new Date(new Date(item.createdAt).getTime() + DAY_MS).toISOString() : "");
  if (!nextIso) return true;
  const nextDate = new Date(nextIso);
  if (Number.isNaN(nextDate.getTime())) return true;
  return toLocalDateKey(nextDate) <= toLocalDateKey(now);
}

function hasUnreadTeacherNoteLocal(item: MistakeItem): boolean {
  if (!item.teacherNote || !item.teacherNote.trim()) return false;
  if (!item.teacherNoteReadAt) return true;
  if (item.teacherNoteUpdatedAt) {
    return new Date(item.teacherNoteUpdatedAt).getTime() > new Date(item.teacherNoteReadAt).getTime();
  }
  return false;
}

function calculateStreakDaysLocal(
  dates: string[],
  now: Date
): { streakDays: number; studiedToday: boolean } {
  const set = new Set<string>(dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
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

export interface ParentRingMetric {
  label: string;
  valueText: string;
  subText: string;
  percent: number;
  tone: "blue" | "green" | "orange";
}

export interface ParentDayActivity {
  dateKey: string;
  shortDate: string;
  weekday: string;
  active: boolean;
  reviewedCount: number;
  masteredCount: number;
  practiceCount: number;
  intensity: 0 | 1 | 2 | 3;
}

export interface ParentSubjectBreakdown {
  subject: string;
  total: number;
  mastered: number;
  practicing: number;
  unreviewed: number;
  masteryRate: number;
  topWeakTopics: { topic: string; unmastered: number; total: number }[];
}

export interface ParentErrorGroup {
  id: "foundation" | "method" | "execution";
  label: string;
  plainDesc: string;
  count: number;
  percent: number;
  advice: string;
}

export interface ParentReportSummary {
  headline: string;
  subheadline: string;
  streakDays: number;
  studiedToday: boolean;
  activeDaysLast7: number;
  totalMistakes: number;
  masteredMistakes: number;
  dueMistakesCount: number;
  weeklyNewMistakes: number;
  weeklyMasteredCount: number;
  rings: {
    rhythm: ParentRingMetric;
    mastery: ParentRingMetric;
    teacherTask: ParentRingMetric;
  };
  days14: ParentDayActivity[];
  highlights: string[];
  subjects: ParentSubjectBreakdown[];
  errorGroups: ParentErrorGroup[];
  familyAdvice: string;
  teacherSync: {
    reviewedCount: number;
    totalNotes: number;
    readNotes: number;
    assignedTotal: number;
    assignedDone: number;
  };
  recommendedPrintMistakes: MistakeItem[];
}

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

function mapErrorTypeToParentGroup(rawErrorType: string): "foundation" | "method" | "execution" {
  const s = String(rawErrorType || "").trim();
  if (/概念|原理|知识|词汇|记忆|语法|搭配|定义|基础/.test(s)) {
    return "foundation";
  }
  if (/思路|方法|图表|实验|模型|迁移/.test(s)) {
    return "method";
  }
  return "execution";
}

export function buildParentReportSummary(
  workspace: Pick<StudyWorkspaceData, "mistakes" | "practices" | "studyActivityDates">,
  now: Date = new Date()
): ParentReportSummary {
  const mistakes = Array.isArray(workspace.mistakes) ? workspace.mistakes : [];
  const practices = Array.isArray(workspace.practices) ? workspace.practices : [];
  const activitySet = new Set(
    (workspace.studyActivityDates || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
  );

  // 从历史时间戳补齐隐式活跃日期（兼容旧数据）
  const reviewedByDay = new Map<string, number>();
  const masteredByDay = new Map<string, number>();
  const practiceByDay = new Map<string, number>();

  for (const m of mistakes) {
    const revIso = m.lastReviewedAt || m.createdAt;
    if (revIso) {
      const d = new Date(revIso);
      if (!Number.isNaN(d.getTime())) {
        const key = toLocalDateKey(d);
        reviewedByDay.set(key, (reviewedByDay.get(key) || 0) + 1);
        if (m.status === "mastered" && m.lastReviewedAt) {
          masteredByDay.set(key, (masteredByDay.get(key) || 0) + 1);
        }
      }
    }
  }
  for (const p of practices) {
    if (p.gradedAt) {
      const d = new Date(p.gradedAt);
      if (!Number.isNaN(d.getTime())) {
        const key = toLocalDateKey(d);
        practiceByDay.set(key, (practiceByDay.get(key) || 0) + 1);
        activitySet.add(key);
      }
    }
  }

  // 构建近 14 天学习节律热力带
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days14: ParentDayActivity[] = [];
  for (let offset = 13; offset >= 0; offset--) {
    const d = new Date(todayStart.getTime() - offset * DAY_MS);
    const key = toLocalDateKey(d);
    const rev = reviewedByDay.get(key) || 0;
    const mast = masteredByDay.get(key) || 0;
    const prac = practiceByDay.get(key) || 0;
    const active = activitySet.has(key) || rev > 0 || prac > 0;
    const score = rev + prac * 2 + (activitySet.has(key) ? 1 : 0);
    const intensity: 0 | 1 | 2 | 3 = !active
      ? 0
      : score >= 5
        ? 3
        : score >= 2
          ? 2
          : 1;
    days14.push({
      dateKey: key,
      shortDate: `${d.getMonth() + 1}/${d.getDate()}`,
      weekday: WEEKDAYS[d.getDay()],
      active,
      reviewedCount: rev,
      masteredCount: mast,
      practiceCount: prac,
      intensity,
    });
  }

  const activeDaysLast7 = days14.slice(-7).filter((d) => d.active).length;
  const { streakDays, studiedToday } = calculateStreakDaysLocal([...activitySet], now);

  const sevenDaysAgoMs = todayStart.getTime() - 6 * DAY_MS;
  const totalMistakes = mistakes.length;
  const masteredMistakes = mistakes.filter((m) => m.status === "mastered").length;
  const dueMistakesCount = mistakes.filter((m) => isMistakeDueForReviewLocal(m, now)).length;
  const weeklyNewMistakes = mistakes.filter(
    (m) => new Date(m.createdAt).getTime() >= sevenDaysAgoMs
  ).length;
  const weeklyMasteredCount = mistakes.filter(
    (m) =>
      m.status === "mastered" &&
      m.lastReviewedAt &&
      new Date(m.lastReviewedAt).getTime() >= sevenDaysAgoMs
  ).length;

  // 师生协同状态
  const teacherAssigned = practices.filter((p) => p.assignedByTeacher);
  const teacherAssignedDone = teacherAssigned.filter((p) => Boolean(p.gradedAt)).length;
  const teacherReviewedCount = mistakes.filter((m) => m.teacherReviewed).length;
  const notedMistakes = mistakes.filter((m) => Boolean(m.teacherNote?.trim()));
  const readNotesCount = notedMistakes.filter((m) => !hasUnreadTeacherNoteLocal(m)).length;

  // 闭环三环指标
  const rhythmPct = Math.min(100, Math.round((activeDaysLast7 / 5) * 100));
  const masteryPct =
    totalMistakes > 0 ? Math.round((masteredMistakes / totalMistakes) * 100) : 0;
  const teacherTaskPct =
    teacherAssigned.length > 0
      ? Math.round((teacherAssignedDone / teacherAssigned.length) * 100)
      : 100;

  const rings = {
    rhythm: {
      label: "本周坚持节律",
      valueText: `${activeDaysLast7}/7 天`,
      subText: streakDays > 0 ? `已连续坚持 ${streakDays} 天` : "本周刚刚起步",
      percent: Math.max(activeDaysLast7 > 0 ? 12 : 4, rhythmPct),
      tone: "blue" as const,
    },
    mastery: {
      label: "错题攻克进度",
      valueText: `${masteryPct}%`,
      subText: `已攻克 ${masteredMistakes} / ${totalMistakes} 题`,
      percent: Math.max(masteredMistakes > 0 ? 10 : 4, masteryPct),
      tone: "green" as const,
    },
    teacherTask: {
      label: "老师派题达成",
      valueText:
        teacherAssigned.length > 0 ? `${teacherAssignedDone}/${teacherAssigned.length}` : "已清空",
      subText:
        teacherAssigned.length > 0
          ? teacherAssignedDone === teacherAssigned.length
            ? "老师布置已全部完成"
            : `还剩 ${teacherAssigned.length - teacherAssignedDone} 道待完成`
          : "本周暂无积压派题",
      percent: Math.max(teacherAssigned.length > 0 && teacherAssignedDone === 0 ? 6 : 10, teacherTaskPct),
      tone: "orange" as const,
    },
  };

  // 学科堆叠能量条与 Top 3 薄弱知识点
  const subjects: ParentSubjectBreakdown[] = REPORT_SUBJECTS.map((subject) => {
    const list = mistakes.filter((m) => m.subject === subject);
    const mastered = list.filter((m) => m.status === "mastered").length;
    const practicing = list.filter((m) => m.status === "practicing").length;
    const unreviewed = list.filter((m) => m.status === "unreviewed").length;
    const topicMap = new Map<string, { topic: string; unmastered: number; total: number }>();
    for (const m of list) {
      const prev = topicMap.get(m.topic) || { topic: m.topic, unmastered: 0, total: 0 };
      prev.total += 1;
      if (m.status !== "mastered") prev.unmastered += 1;
      topicMap.set(m.topic, prev);
    }
    const topWeakTopics = [...topicMap.values()]
      .sort((a, b) => b.unmastered - a.unmastered || b.total - a.total)
      .slice(0, 3);

    return {
      subject,
      total: list.length,
      mastered,
      practicing,
      unreviewed,
      masteryRate: list.length > 0 ? Math.round((mastered / list.length) * 100) : 0,
      topWeakTopics,
    };
  })
    .filter((s) => s.total > 0)
    .sort((a, b) => b.total - a.total);

  // 错因“翻译官”：9 大专业错因聚合为 3 组家长秒懂分类
  const groupCounts = { foundation: 0, method: 0, execution: 0 };
  for (const m of mistakes) {
    const gid = mapErrorTypeToParentGroup(m.errorType);
    groupCounts[gid] += 1;
  }
  const errBase = Math.max(1, totalMistakes);
  const errorGroups: ParentErrorGroup[] = [
    {
      id: "foundation" as const,
      label: "基础概念底座",
      plainDesc: "基本概念、公式条件或词汇记忆还不够牢",
      count: groupCounts.foundation,
      percent: Math.round((groupCounts.foundation / errBase) * 100),
      advice: "这类题不必大量刷题。周末导出错题卷后，先让孩子口述一遍核心定义再动笔重做，效率更高。",
    },
    {
      id: "method" as const,
      label: "解题思路与建模",
      plainDesc: "单个知识点懂，但综合题和图表题拆解还不够熟练",
      count: groupCounts.method,
      percent: Math.round((groupCounts.method / errBase) * 100),
      advice: "孩子正处于从“记公式”到“会拆题”的过渡期，建议多用导师的「一步一步教」，给足思考空间。",
    },
    {
      id: "execution" as const,
      label: "审题与执行习惯",
      plainDesc: "题目本身会做，主要丢分在漏看条件、正负号或计算细节",
      count: groupCounts.execution,
      percent: Math.round((groupCounts.execution / errBase) * 100),
      advice: "这是最容易见效的一类。周末打出一份重做卷，让孩子动笔前先圈出条件与单位，20 分钟限时重做即可。",
    },
  ].sort((a, b) => b.count - a.count);

  const familyAdvice =
    totalMistakes === 0
      ? "孩子刚开始整理错题，先多鼓励、少催促，把日常不会的题随手归档就是很好的起步。"
      : errorGroups[0].advice;

  // 自动提炼「本周值得肯定的 2 个真实进步」
  const highlights: string[] = [];
  if (streakDays >= 2) {
    highlights.push(`已连续 ${streakDays} 天按节奏复盘，稳定的习惯比单次考分更难得。`);
  } else if (activeDaysLast7 >= 3) {
    highlights.push(`近 7 天有 ${activeDaysLast7} 天主动打开错题台复盘，学习节奏正在形成。`);
  }
  if (teacherAssigned.length > 0 && teacherAssignedDone === teacherAssigned.length) {
    highlights.push(`老师布置的 ${teacherAssigned.length} 道专项巩固题已全部按时完成。`);
  }
  if (weeklyMasteredCount > 0) {
    highlights.push(`近 7 天独立攻克了 ${weeklyMasteredCount} 道往期错题，同类漏洞正在减少。`);
  } else if (masteredMistakes > 0) {
    highlights.push(`累计已独立攻克 ${masteredMistakes} 道错题，薄弱点正在逐步消化。`);
  }
  if (notedMistakes.length > 0 && readNotesCount === notedMistakes.length) {
    highlights.push(`老师留下的 ${notedMistakes.length} 条批注已全部看完并确认理解。`);
  }
  if (subjects.length > 0 && subjects[0].masteryRate >= 50) {
    highlights.push(`${subjects[0].subject}错题攻克率已达 ${subjects[0].masteryRate}%，复盘进展稳定。`);
  }
  if (highlights.length === 0) {
    highlights.push(
      totalMistakes > 0
        ? `已将 ${totalMistakes} 道错题纳入分类整理，正在从盲目刷题转向有针对性的复盘。`
        : "学习工作台已就绪，可以给孩子留一句鼓励开启本周复盘。"
    );
  }

  // 克制、温和、正向的周报定调
  let headline = "学习节奏平稳推进";
  if (streakDays >= 3 && dueMistakesCount === 0) {
    headline = "本周状态很稳，任务清零且保持连续复盘";
  } else if (weeklyMasteredCount >= 2 || masteryPct >= 60) {
    headline = "复盘节奏稳定，错题正在稳步消化";
  } else if (dueMistakesCount >= 5) {
    headline = "周末适合集中复盘，导出重做卷更有针对性";
  }

  const mainWeakSubj = subjects.find((s) => s.total - s.mastered > 0);
  const subheadline =
    totalMistakes === 0
      ? "尚未录入错题，日常作业拍搜后会自动同步到这里。"
      : `近 7 天活跃 ${activeDaysLast7} 天，累计攻克 ${masteredMistakes}/${totalMistakes} 道错题${
          mainWeakSubj ? `，当前优先关注「${mainWeakSubj.subject}」` : "，各科进展均衡"
        }。`;

  // 推荐打印错题（优先未攻克 + 到期 + 最近新增，取前 10 道）
  const unmastered = mistakes.filter((m) => m.status !== "mastered");
  const recommendedPrintMistakes = [...unmastered]
    .sort((a, b) => {
      const dueA = isMistakeDueForReviewLocal(a, now) ? 0 : 1;
      const dueB = isMistakeDueForReviewLocal(b, now) ? 0 : 1;
      if (dueA !== dueB) return dueA - dueB;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    })
    .slice(0, 10);

  return {
    headline,
    subheadline,
    streakDays,
    studiedToday,
    activeDaysLast7,
    totalMistakes,
    masteredMistakes,
    dueMistakesCount,
    weeklyNewMistakes,
    weeklyMasteredCount,
    rings,
    days14,
    highlights: highlights.slice(0, 2),
    subjects,
    errorGroups,
    familyAdvice,
    teacherSync: {
      reviewedCount: teacherReviewedCount,
      totalNotes: notedMistakes.length,
      readNotes: readNotesCount,
      assignedTotal: teacherAssigned.length,
      assignedDone: teacherAssignedDone,
    },
    recommendedPrintMistakes,
  };
}
