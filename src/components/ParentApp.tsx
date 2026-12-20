"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  KeyRound,
  LoaderCircle,
  Moon,
  Printer,
  RefreshCw,
  Send,
  ShieldCheck,
  Sun,
} from "lucide-react";
import {
  buildParentReportSummary,
  type ParentDayActivity,
  type ParentReportSummary,
} from "@/lib/parent-report";
import { buildLocalStudentProfile } from "@/lib/paper-assembler";
import { createInitialWorkspace } from "@/lib/seed-data";
import { MistakePrintModal } from "./MistakePrintModal";
import type { MistakeItem, ParentEncouragement, StudyWorkspaceData } from "@/types/study";

const LAST_CODE_STORAGE_KEY = "ai_study_hub_parent_last_code_v1";

const ENCOURAGE_BADGES = [
  { id: "坚持打卡奖", label: "坚持打卡" },
  { id: "攻克难题奖", label: "攻克难题" },
  { id: "认真复盘奖", label: "认真复盘" },
  { id: "稳步进步奖", label: "稳步进步" },
] as const;

const QUICK_ENCOURAGE_LINES = [
  "这周复盘节奏保持得很好，周末错题卷我帮你打好了。",
  "弄懂一道错题就是实打实的进步，按自己的节奏稳步来。",
  "看到你认真看完了老师批注并完成练习，继续保持。",
];

interface ParentViewData {
  code: string;
  isDemo: boolean;
  studentName: string;
  studentUsername: string;
  teacherCount: number;
  updatedAt: string;
  workspace: StudyWorkspaceData;
}

/** 计算自然周编号，用于报告期号 */
function getIsoWeekLabel(date = new Date()): string {
  const start = new Date(date.getFullYear(), 0, 1);
  const diffDays = Math.floor((date.getTime() - start.getTime()) / 86400000);
  const week = Math.max(1, Math.ceil((diffDays + start.getDay() + 1) / 7));
  return `${date.getFullYear()} · 第 ${String(week).padStart(2, "0")} 周`;
}

/** 综合学习稳健度指数（0-100，基于真实三环加权，绝不编造） */
function computeMasteryIndex(report: ParentReportSummary): number {
  const weighted =
    report.rings.rhythm.percent * 0.45 +
    report.rings.mastery.percent * 0.35 +
    report.rings.teacherTask.percent * 0.2;
  return Math.max(0, Math.min(100, Math.round(weighted)));
}

/** 根据 14 天活动生成平滑净值曲线点位（0-100 动能值） */
function buildMomentumSeries(days14: ParentDayActivity[]): number[] {
  let score = 46;
  return days14.map((d) => {
    const gain =
      (d.active ? 7 : -3.5) +
      Math.min(10, d.reviewedCount * 3.2) +
      Math.min(8, d.practiceCount * 2.8) +
      Math.min(8, d.masteredCount * 4.5);
    score = Math.max(24, Math.min(96, score + gain * 0.48));
    return Math.round(score);
  });
}

/** 生成平滑三次贝塞尔 SVG 路径 */
function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? i : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

/** 构造丰富的演示周报数据（仅用于「演示样例」预览，绝不影响真实学生数据） */
function createRichDemoWorkspace(): StudyWorkspaceData {
  const base = createInitialWorkspace();
  const now = Date.now();
  const daysAgo = (d: number) => new Date(now - d * 86400000).toISOString();
  const dateKeyAgo = (d: number) => {
    const dt = new Date(now - d * 86400000);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
      dt.getDate()
    ).padStart(2, "0")}`;
  };

  const extraMistakes: MistakeItem[] = [
    {
      id: "demo-phy-2",
      subject: "物理",
      topic: "受力分析 · 斜面静摩擦力突变",
      stem: "质量为 $m$ 的木块静止在倾角为 $\\theta$ 的粗糙斜面上，若施加沿斜面向上的拉力 $F$，求静摩擦力方向随 $F$ 变化的临界条件。",
      studentAnswer: "认为只要施加向上拉力，摩擦力一定沿斜面向下。",
      correctAnswer: "当 $F < mg\\sin\\theta$ 向上，$F = mg\\sin\\theta$ 为零，$F > mg\\sin\\theta$ 向下。",
      analysis: "必须先比较外力 $F$ 与重力沿斜面向下分力 $mg\\sin\\theta$ 的大小关系，再确定相对运动趋势方向。",
      errorType: "概念原理误解",
      errorReason: "忽略了静摩擦力随外力变化存在临界零点。",
      sourceLabel: "高一物理周测（演示）第 9 题",
      status: "mastered",
      practiceCount: 4,
      correctCount: 4,
      reviewStage: 4,
      teacherReviewed: true,
      teacherNote: "画好重力分解示意图后，先算临界值再分类讨论，这次订正很到位。",
      teacherNoteUpdatedAt: daysAgo(3),
      teacherNoteReadAt: daysAgo(2),
      createdAt: daysAgo(10),
      lastReviewedAt: daysAgo(1),
    },
    {
      id: "demo-phy-3",
      subject: "物理",
      topic: "牛顿第二定律 · 瞬时加速度突变",
      stem: "轻弹簧与细绳共同悬挂小球，剪断细绳瞬间求小球加速度大小与方向。",
      studentAnswer: "剪断后弹簧弹力同步变为 0。",
      correctAnswer: "$a = g\\tan\\theta$，方向水平向左。",
      analysis: "细绳弹力可瞬间突变，但轻弹簧形变量不能瞬间改变，故弹簧弹力在剪断瞬间保持不变。",
      errorType: "概念原理误解",
      errorReason: "未区分“刚性绳突变”与“轻弹簧不突变”的物理模型。",
      sourceLabel: "力学专题练习（演示）第 5 题",
      status: "practicing",
      practiceCount: 2,
      correctCount: 1,
      reviewStage: 2,
      teacherReviewed: true,
      teacherNote: "记住口诀：绳断力即失，弹簧来不及变。",
      teacherNoteUpdatedAt: daysAgo(2),
      teacherNoteReadAt: daysAgo(1),
      createdAt: daysAgo(6),
      lastReviewedAt: daysAgo(0),
    },
    {
      id: "demo-math-2",
      subject: "数学",
      topic: "基本不等式 · 凑项与等号成立条件",
      stem: "已知 $x > 1$，求 $y = x + \\frac{4}{x-1}$ 的最小值及对应 $x$ 值。",
      studentAnswer: "直接套用 $2\\sqrt{4}=4$，忘记配凑 $-1+1$。",
      correctAnswer: "最小值为 $5$，当且仅当 $x=3$ 时取等号。",
      analysis: "将式子改写为 $(x-1) + \\frac{4}{x-1} + 1 \\ge 2\\sqrt{4} + 1 = 5$，验证 $x-1=2$ 即 $x=3>1$ 满足定义域。",
      errorType: "思路方法缺失",
      errorReason: "缺少“配凑定积”意识，且未检验取等条件。",
      sourceLabel: "数学期中复习卷（演示）第 14 题",
      status: "mastered",
      practiceCount: 4,
      correctCount: 4,
      reviewStage: 4,
      teacherReviewed: true,
      teacherNote: "一正二定三相等，三步缺一不可。",
      teacherNoteUpdatedAt: daysAgo(4),
      teacherNoteReadAt: daysAgo(3),
      createdAt: daysAgo(11),
      lastReviewedAt: daysAgo(1),
    },
    {
      id: "demo-math-3",
      subject: "数学",
      topic: "函数奇偶性与单调性综合解不等式",
      stem: "已知偶函数 $f(x)$ 在 $[0,+\\infty)$ 上单调递增，解不等式 $f(2x-1) < f(3)$。",
      studentAnswer: "直接写 $2x-1 < 3$ 得 $x < 2$。",
      correctAnswer: "$-1 < x < 2$",
      analysis: "利用偶函数性质 $f(u)=f(|u|)$，转化为 $|2x-1| < 3$，解得 $-1 < x < 2$。",
      errorType: "审题/条件遗漏",
      errorReason: "漏掉偶函数对称性，未加绝对值导致丢掉左边界。",
      sourceLabel: "高一数学周测（演示）第 8 题",
      status: "mastered",
      practiceCount: 3,
      correctCount: 3,
      reviewStage: 3,
      teacherReviewed: true,
      teacherNote: "偶函数脱符号必加绝对值，已经掌握得很稳。",
      teacherNoteUpdatedAt: daysAgo(2),
      teacherNoteReadAt: daysAgo(2),
      createdAt: daysAgo(8),
      lastReviewedAt: daysAgo(0),
    },
    {
      id: "demo-chem-2",
      subject: "化学",
      topic: "氧化还原反应 · 电子转移守恒配平",
      stem: "配平 $\\text{Cu} + \\text{HNO}_3(\\text{稀}) \\to \\text{Cu(NO}_3)_2 + \\text{NO}\\uparrow + \\text{H}_2\\text{O}$ 并指出氧化剂比例。",
      studentAnswer: "把所有参与反应的硝酸都当成了氧化剂。",
      correctAnswer: "起氧化剂作用与起酸性作用的 $\\text{HNO}_3$ 物质的量之比为 $1:3$。",
      analysis: "8 份硝酸中只有 2 份被还原为 NO，其余 6 份转化为硝酸铜显酸性。",
      errorType: "计算/推导失误",
      errorReason: "未拆分硝酸的双重作用，比例计算失误。",
      sourceLabel: "化学单元测试（演示）第 12 题",
      status: "mastered",
      practiceCount: 3,
      correctCount: 3,
      reviewStage: 4,
      teacherReviewed: true,
      createdAt: daysAgo(9),
      lastReviewedAt: daysAgo(2),
    },
    {
      id: "demo-eng-1",
      subject: "英语",
      topic: "定语从句 · 介词+关系代词结构",
      stem: "The lab ___ the experiment was carried out has been renovated. 填入恰当引导词。",
      studentAnswer: "填了 which（遗漏介词 in）",
      correctAnswer: "in which / where",
      analysis: "从句主谓宾完整，先行词 lab 在从句中作地点状语，需用 in which 或 where。",
      errorType: "审题/条件遗漏",
      errorReason: "未先还原从句成分就直接看先行词选了 which。",
      sourceLabel: "英语语法周练（演示）第 17 题",
      status: "mastered",
      practiceCount: 3,
      correctCount: 3,
      reviewStage: 4,
      teacherReviewed: true,
      teacherNote: "遇到从句先划主谓宾，成分完整选状语。",
      teacherNoteUpdatedAt: daysAgo(5),
      teacherNoteReadAt: daysAgo(4),
      createdAt: daysAgo(12),
      lastReviewedAt: daysAgo(3),
    },
  ];

  // 为基础 3 道题也补充合理的演示时间与复核状态
  const patchedBase = base.mistakes.map((m, idx) =>
    idx === 0
      ? {
          ...m,
          teacherReviewed: true,
          teacherNote: "用 v-t 图像面积算路程最不容易漏掉换向点，周末再练一题。",
          teacherNoteUpdatedAt: daysAgo(1),
          teacherNoteReadAt: daysAgo(0),
          lastReviewedAt: daysAgo(0),
        }
      : idx === 1
      ? {
          ...m,
          teacherReviewed: true,
          teacherNote: "动轴定区间题画三条数轴草图就稳了。",
          teacherNoteUpdatedAt: daysAgo(1),
          createdAt: daysAgo(2),
        }
      : {
          ...m,
          teacherReviewed: true,
          lastReviewedAt: daysAgo(1),
        }
  );

  const demoPractices = [
    ...base.practices.map((p) => ({
      ...p,
      assignedByTeacher: true,
      isCorrect: true,
      gradedAt: daysAgo(1),
      userAnswer: "位移 4m，路程 8m，平均速度 0.8m/s，平均速率 1.6m/s",
    })),
    {
      id: "demo-p-2",
      fromMistakeId: "demo-math-2",
      subject: "数学" as const,
      topic: "基本不等式配凑",
      difficulty: "同类变式" as const,
      stem: "已知 $x > 2$，求 $y = x + \\frac{9}{x-2}$ 的最小值。",
      hints: ["先配凑出 $(x-2)$ 项，再应用基本不等式。"],
      referenceAnswer: "8（当 $x=5$ 时取等）",
      explanation: "$(x-2)+\\frac{9}{x-2}+2 \\ge 6+2=8$。",
      hintsUsed: 0,
      assignedByTeacher: true,
      userAnswer: "8",
      isCorrect: true,
      gradedAt: daysAgo(2),
      createdAt: daysAgo(3),
    },
    {
      id: "demo-p-3",
      fromMistakeId: "demo-phy-3",
      subject: "物理" as const,
      topic: "弹簧与细绳瞬时加速度",
      difficulty: "拔高迁移" as const,
      stem: "双球用轻弹簧与细线相连，剪断上方细线瞬间求上下两球加速度。",
      hints: ["先分析静止时弹簧弹力，再看剪断瞬间受力变化。"],
      referenceAnswer: "上球 $2g$ 向下，下球 $0$",
      explanation: "弹簧弹力瞬间不变，下球合力仍为 0，上球受重力与向下弹力共 $2mg$。",
      hintsUsed: 1,
      assignedByTeacher: true,
      userAnswer: "上球 2g，下球 0",
      isCorrect: true,
      gradedAt: daysAgo(0),
      createdAt: daysAgo(2),
    },
    {
      id: "demo-p-4",
      fromMistakeId: "m-demo-math-1",
      subject: "数学" as const,
      topic: "含参二次函数区间单调性",
      difficulty: "同类变式" as const,
      stem: "函数 $f(x)=x^2-4ax+1$ 在 $[2,5]$ 上单调递减，求 $a$ 的取值范围。",
      hints: ["开口向上，递减区间在对称轴左侧。"],
      referenceAnswer: "$a \\ge \\frac{5}{2}$",
      explanation: "对称轴 $x=2a$ 需满足 $2a \\ge 5$，故 $a \\ge 2.5$。",
      hintsUsed: 0,
      assignedByTeacher: true,
      createdAt: daysAgo(0),
    },
  ];

  return {
    ...base,
    mistakes: [...patchedBase, ...extraMistakes],
    practices: demoPractices,
    studyActivityDates: [
      dateKeyAgo(0),
      dateKeyAgo(1),
      dateKeyAgo(2),
      dateKeyAgo(3),
      dateKeyAgo(4),
      dateKeyAgo(6),
      dateKeyAgo(8),
      dateKeyAgo(9),
      dateKeyAgo(11),
      dateKeyAgo(12),
    ],
    parentMessages: [
      {
        id: "demo-pm-1",
        badge: "坚持打卡奖",
        authorLabel: "妈妈",
        content: "这周复盘节奏保持得很好，周末错题卷我帮你打好了。",
        createdAt: daysAgo(1),
        readAt: daysAgo(0),
      },
    ],
  };
}

/**
 * 纯前端 Canvas 绘制 900×1380「黑曜石封面 × 象牙白正文」高定周报成长卡 PNG
 */
function exportParentWeeklyPoster(studentName: string, report: ParentReportSummary) {
  const canvas = document.createElement("canvas");
  const W = 900;
  const H = 1380;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const fontSans = "'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif";
  const indexScore = computeMasteryIndex(report);
  const weekLabel = getIsoWeekLabel();

  // 顶部黑曜石封面（0 ~ 470px）
  ctx.fillStyle = "#0b0d11";
  ctx.fillRect(0, 0, W, 470);

  const glow = ctx.createRadialGradient(730, 90, 20, 730, 90, 320);
  glow.addColorStop(0, "rgba(16, 185, 129, 0.2)");
  glow.addColorStop(1, "rgba(16, 185, 129, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, 470);

  // 下半象牙瓷白画布（470 ~ 1380px）
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 470, W, H - 470);

  // 封面页眉
  ctx.fillStyle = "#34d399";
  ctx.font = `600 18px ${fontSans}`;
  ctx.fillText(`析点 · DOT  ·  ${weekLabel} 学情简报`, 60, 68);

  ctx.fillStyle = "rgba(255,255,255,0.48)";
  ctx.font = `500 18px ${fontSans}`;
  ctx.fillText(new Date().toLocaleDateString("zh-CN"), W - 180, 68);

  ctx.fillStyle = "#ffffff";
  ctx.font = `700 40px ${fontSans}`;
  ctx.fillText(`${studentName} 的本周学习评估`, 60, 134);

  ctx.fillStyle = "rgba(255,255,255,0.68)";
  ctx.font = `400 22px ${fontSans}`;
  ctx.fillText(report.headline, 60, 178);

  // 分隔细线
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(60, 224);
  ctx.lineTo(W - 60, 224);
  ctx.stroke();

  // 封面 4 个大号指标
  const kpis = [
    { label: "综合稳健指数", val: `${indexScore}`, unit: "/ 100" },
    { label: "本周活跃节律", val: report.rings.rhythm.valueText, unit: `连续 ${report.streakDays} 天` },
    { label: "错题独立攻克", val: report.rings.mastery.valueText, unit: report.rings.mastery.subText },
    { label: "老师派题达成", val: report.rings.teacherTask.valueText, unit: report.rings.teacherTask.subText },
  ];
  kpis.forEach((k, i) => {
    const x = 60 + i * 200;
    ctx.fillStyle = "rgba(255,255,255,0.52)";
    ctx.font = `500 17px ${fontSans}`;
    ctx.fillText(k.label, x, 272);

    ctx.fillStyle = i === 0 ? "#34d399" : "#ffffff";
    ctx.font = `600 44px ${fontSans}`;
    ctx.fillText(k.val, x, 336);

    ctx.fillStyle = "rgba(255,255,255,0.46)";
    ctx.font = `400 16px ${fontSans}`;
    ctx.fillText(k.unit, x, 372);
  });

  // 底部 14 天趋势细曲线缩略
  const series = buildMomentumSeries(report.days14);
  ctx.strokeStyle = "#34d399";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  series.forEach((v, idx) => {
    const px = 60 + (idx / Math.max(1, series.length - 1)) * (W - 120);
    const py = 442 - ((v - 20) / 80) * 44;
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();

  // 01 核心判断
  ctx.fillStyle = "#6b7280";
  ctx.font = `600 16px ${fontSans}`;
  ctx.fillText("01  本周核心亮点", 60, 532);

  ctx.fillStyle = "#111827";
  ctx.font = `500 22px ${fontSans}`;
  report.highlights.slice(0, 2).forEach((h, i) => {
    const y = 578 + i * 66;
    ctx.fillStyle = "#059669";
    ctx.fillRect(60, y - 18, 3, 40);
    ctx.fillStyle = "#111827";
    ctx.fillText(h.slice(0, 34), 80, y);
    if (h.length > 34) ctx.fillText(h.slice(34, 68), 80, y + 30);
  });

  // 细分割线
  ctx.strokeStyle = "#e5e7eb";
  ctx.beginPath();
  ctx.moveTo(60, 738);
  ctx.lineTo(W - 60, 738);
  ctx.stroke();

  // 02 学科账本
  ctx.fillStyle = "#6b7280";
  ctx.font = `600 16px ${fontSans}`;
  ctx.fillText("02  各学科错题攻克进展", 60, 786);

  const topSubjects = report.subjects.slice(0, 4);
  topSubjects.forEach((s, idx) => {
    const y = 838 + idx * 72;
    ctx.fillStyle = "#111827";
    ctx.font = `700 22px ${fontSans}`;
    ctx.fillText(s.subject, 60, y);

    ctx.fillStyle = "#6b7280";
    ctx.font = `500 18px ${fontSans}`;
    ctx.fillText(`共 ${s.total} 题`, 132, y);

    const barX = 240;
    const barW = 420;
    ctx.fillStyle = "#eef0f3";
    ctx.fillRect(barX, y - 11, barW, 8);
    const mW = Math.round((s.mastered / Math.max(1, s.total)) * barW);
    const pW = Math.round((s.practicing / Math.max(1, s.total)) * barW);
    if (mW > 0) {
      ctx.fillStyle = "#059669";
      ctx.fillRect(barX, y - 11, mW, 8);
    }
    if (pW > 0) {
      ctx.fillStyle = "#111827";
      ctx.fillRect(barX + mW, y - 11, pW, 8);
    }

    ctx.fillStyle = "#111827";
    ctx.font = `700 22px ${fontSans}`;
    ctx.fillText(`${s.masteryRate}%`, 690, y);
    ctx.fillStyle = "#6b7280";
    ctx.font = `400 17px ${fontSans}`;
    ctx.fillText(`已攻克 ${s.mastered}`, 760, y);

    ctx.strokeStyle = "#f1f3f5";
    ctx.beginPath();
    ctx.moveTo(60, y + 26);
    ctx.lineTo(W - 60, y + 26);
    ctx.stroke();
  });

  // 03 周末家庭建议
  ctx.fillStyle = "#f8f9fa";
  ctx.fillRect(60, 1152, W - 120, 168);
  ctx.fillStyle = "#b45309";
  ctx.fillRect(60, 1152, 4, 168);

  ctx.fillStyle = "#92400e";
  ctx.font = `700 18px ${fontSans}`;
  ctx.fillText("03  周末家庭配合建议", 88, 1196);

  ctx.fillStyle = "#111827";
  ctx.font = `500 21px ${fontSans}`;
  const adv = report.familyAdvice;
  ctx.fillText(adv.slice(0, 35), 88, 1242);
  if (adv.length > 35) ctx.fillText(adv.slice(35, 70), 88, 1276);
  if (adv.length > 70) ctx.fillText(adv.slice(70, 105), 88, 1308);

  const link = document.createElement("a");
  link.download = `${studentName}-学情周报-${new Date().toISOString().slice(0, 10)}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

export function ParentApp() {
  const searchParams = useSearchParams();
  const urlCode = searchParams.get("code") || "";

  const [parentTheme, setParentTheme] = useState<"light" | "dark">("light");
  const [codeInput, setCodeInput] = useState(urlCode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [viewData, setViewData] = useState<ParentViewData | null>(null);
  const [selectedDayIdx, setSelectedDayIdx] = useState(13);
  const [expandedSubject, setExpandedSubject] = useState<string | null>(null);

  const [printItems, setPrintItems] = useState<MistakeItem[] | null>(null);
  const [printTitle, setPrintTitle] = useState("");

  const [selectedBadge, setSelectedBadge] = useState<string>(ENCOURAGE_BADGES[0].id);
  const [authorLabel, setAuthorLabel] = useState("妈妈");
  const [encourageText, setEncourageText] = useState("");
  const [sendingEncourage, setSendingEncourage] = useState(false);
  const [toast, setToast] = useState("");

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchByCode = useCallback(async (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/parent/view?code=${encodeURIComponent(clean)}`);
      const json = (await res.json()) as Partial<ParentViewData> & { error?: string };
      if (!res.ok || !json.workspace) {
        throw new Error(json.error || "查看码无效，请核对后重试");
      }
      const next: ParentViewData = {
        code: json.code || clean,
        isDemo: false,
        studentName: json.studentName || "同学",
        studentUsername: json.studentUsername || "",
        teacherCount: json.teacherCount || 0,
        updatedAt: json.updatedAt || new Date().toISOString(),
        workspace: json.workspace,
      };
      setViewData(next);
      setCodeInput(next.code);
      try {
        localStorage.setItem(LAST_CODE_STORAGE_KEY, next.code);
      } catch {
        // ignore
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载失败，请重试");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (urlCode.trim()) {
      void fetchByCode(urlCode);
      return;
    }
    try {
      const remembered = localStorage.getItem(LAST_CODE_STORAGE_KEY);
      if (remembered) {
        setCodeInput(remembered);
        void fetchByCode(remembered);
      }
    } catch {
      // ignore
    }
  }, [urlCode, fetchByCode]);

  function openDemoReport() {
    const demoWs = createRichDemoWorkspace();
    setViewData({
      code: "DEMO-2026",
      isDemo: true,
      studentName: "林明轩",
      studentUsername: "demo",
      teacherCount: 1,
      updatedAt: new Date().toISOString(),
      workspace: demoWs,
    });
    setSelectedDayIdx(13);
    setExpandedSubject("物理");
    setError("");
  }

  const report = useMemo(() => {
    if (!viewData) return null;
    return buildParentReportSummary(viewData.workspace);
  }, [viewData]);

  const studentProfileSummary = useMemo(() => {
    if (!viewData) return null;
    const ws = viewData.workspace;
    const hasProfileSignals = Boolean(
      ws.studentProfile ||
        (ws.essayReviews && ws.essayReviews.length > 0) ||
        (ws.paperAnalyses && ws.paperAnalyses.length > 0) ||
        (ws.englishErrorMemory && ws.englishErrorMemory.length > 0)
    );
    if (!hasProfileSignals) return null;
    return ws.studentProfile || buildLocalStudentProfile(ws);
  }, [viewData]);

  const momentumSeries = useMemo(() => {
    if (!report) return [];
    return buildMomentumSeries(report.days14);
  }, [report]);

  const masteryIndex = useMemo(() => {
    if (!report) return 0;
    return computeMasteryIndex(report);
  }, [report]);

  // 面积折线图坐标计算
  const chartModel = useMemo(() => {
    if (!report || momentumSeries.length === 0) return null;
    const W = 520;
    const H = 196;
    const padL = 16;
    const padR = 16;
    const padT = 22;
    const padB = 30;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const minVal = 15;
    const maxVal = 100;

    const pts = momentumSeries.map((val, idx) => {
      const x = padL + (idx / Math.max(1, momentumSeries.length - 1)) * innerW;
      const y = padT + (1 - (val - minVal) / (maxVal - minVal)) * innerH;
      return { x, y, val, day: report.days14[idx] };
    });

    const linePath = buildSmoothPath(pts);
    const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(H - padB).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(H - padB).toFixed(1)} Z`;

    return { W, H, padB, padT, pts, linePath, areaPath };
  }, [report, momentumSeries]);

  // 极细环形 Donut 图计算
  const donutModel = useMemo(() => {
    if (!report) return null;
    const total = report.errorGroups.reduce((acc, g) => acc + g.count, 0);
    const r = 64;
    const circ = 2 * Math.PI * r;
    let offset = 0;
    const colors: Record<string, string> = {
      foundation: "var(--inv-emerald)",
      method: "var(--inv-ink)",
      execution: "var(--inv-gold)",
    };

    const segs = report.errorGroups.map((g) => {
      const ratio = total > 0 ? g.count / total : 0;
      const len = ratio * circ;
      const seg = {
        ...g,
        color: colors[g.id] || "var(--inv-ink)",
        dashArray: `${Math.max(0, len - (total > 0 && g.count > 0 ? 3 : 0))} ${circ}`,
        dashOffset: -offset,
      };
      offset += len;
      return seg;
    });
    return { total, r, circ, segs };
  }, [report]);

  async function handleSendEncourage(e: React.FormEvent) {
    e.preventDefault();
    if (!viewData || !encourageText.trim() || sendingEncourage) return;
    setSendingEncourage(true);
    try {
      if (viewData.isDemo) {
        const fakeMsg: ParentEncouragement = {
          id: `demo-pm-${Date.now()}`,
          badge: selectedBadge,
          authorLabel,
          content: encourageText.trim(),
          createdAt: new Date().toISOString(),
        };
        setViewData((prev) =>
          prev
            ? {
                ...prev,
                workspace: {
                  ...prev.workspace,
                  parentMessages: [fakeMsg, ...(prev.workspace.parentMessages || [])],
                },
              }
            : prev
        );
        setEncourageText("");
        setToast("演示模式已寄出，绑定真实查看码后将直达孩子学习台顶部。");
        return;
      }

      const res = await fetch("/api/parent/encourage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: viewData.code,
          badge: selectedBadge,
          authorLabel,
          content: encourageText.trim(),
        }),
      });
      const json = (await res.json()) as { message?: ParentEncouragement; error?: string };
      if (!res.ok || !json.message) {
        throw new Error(json.error || "发送失败，请稍后重试");
      }
      setViewData((prev) =>
        prev
          ? {
              ...prev,
              workspace: {
                ...prev.workspace,
                parentMessages: [json.message!, ...(prev.workspace.parentMessages || [])],
              },
            }
          : prev
      );
      setEncourageText("");
      setToast("寄语已送达，孩子下次打开学习台即可看到。");
    } catch (err) {
      setToast(err instanceof Error ? err.message : "发送失败");
    } finally {
      setSendingEncourage(false);
    }
  }

  function openParentPrint(items: MistakeItem[], customTitle: string) {
    if (items.length === 0) {
      setToast("当前范围内暂无可打印的错题。");
      return;
    }
    setPrintTitle(customTitle);
    setPrintItems(items);
  }

  const activeDay = report?.days14[selectedDayIdx] || report?.days14[report.days14.length - 1];
  const recentMessages = (viewData?.workspace.parentMessages || []).slice(0, 3);
  const unmasteredMistakes = useMemo(
    () => (viewData?.workspace.mistakes || []).filter((m) => m.status !== "mastered"),
    [viewData]
  );
  const weekLabel = useMemo(() => getIsoWeekLabel(), []);

  // =========================================================================
  // 门禁视图：双栏黑曜石 × 象牙白私行邀请函
  // =========================================================================
  if (!viewData || !report) {
    return (
      <div className={`inv-root inv-theme-${parentTheme}`}>
        <div className="inv-gate-split">
          {/* 左侧：黑曜石品牌叙事面板 */}
          <aside className="inv-gate-aside">
            <div className="inv-gate-brand">
              <span className="inv-mark-dot" />
              <span>析点 · DOT</span>
              <em>家长学情季报</em>
            </div>

            <div className="inv-gate-manifesto">
              <span className="inv-mono-tag">{weekLabel} · PRIVATE BRIEFING</span>
              <h1>
                不必反复追问，
                <br />
                一分钟看懂本周真实进展。
              </h1>
              <p>
                将日常错题、复盘节奏、失分原因与老师跟进整理成一份简洁、透明、可执行的家庭周报。
              </p>
            </div>

            <div className="inv-gate-pillars">
              <div>
                <strong>01 · 严格只读</strong>
                <span>仅展示学情与打印试卷，不打扰孩子的学习自主权</span>
              </div>
              <div>
                <strong>02 · 清晰归因</strong>
                <span>先呈现稳定进步，再将 9 类学科错因归纳为 3 个清晰方向</span>
              </div>
              <div>
                <strong>03 · 周末可执行</strong>
                <span>一键生成 A4 纸笔重做卷，末页自动分离答案与解析</span>
              </div>
            </div>
          </aside>

          {/* 右侧：象牙白极简准入区 */}
          <main className="inv-gate-main">
            <div className="inv-gate-topbar">
              <Link href="/?switch=1" className="inv-nav-link">
                <ArrowLeft size={14} />
                切换客户端
              </Link>
              <button
                type="button"
                className="inv-nav-link"
                onClick={() => setParentTheme((t) => (t === "light" ? "dark" : "light"))}
              >
                {parentTheme === "light" ? <Moon size={14} /> : <Sun size={14} />}
                {parentTheme === "light" ? "暗曜模式" : "象牙白"}
              </button>
            </div>

            <div className="inv-gate-form-shell">
              <div className="inv-gate-kicker">
                <ShieldCheck size={14} />
                <span>免注册 · 专属 8 位查看码</span>
              </div>
              <h2>打开孩子的本周学情报告</h2>
              <p className="inv-gate-hint">
                查看码可在孩子学生端「右上角菜单 → 家长只读查看码」中获取，或直接点击老师转发的专属链接进入。
              </p>

              <form
                className="inv-gate-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void fetchByCode(codeInput);
                }}
              >
                <label className="inv-field-label" htmlFor="parent-code-input">
                  8 位家长查看码
                </label>
                <div className="inv-code-box">
                  <KeyRound size={16} />
                  <input
                    id="parent-code-input"
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                    placeholder="例如 K7M9-P3QX"
                    maxLength={12}
                    autoComplete="off"
                  />
                </div>
                <button
                  type="submit"
                  className="inv-btn-obsidian"
                  disabled={loading || !codeInput.trim()}
                >
                  {loading ? <LoaderCircle size={16} className="spin" /> : "查阅本周报告"}
                </button>
              </form>

              {error && <div className="inv-error">{error}</div>}
            </div>
          </main>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 报告主体：黑曜石全幅封面 × 象牙白金融画册章节
  // =========================================================================
  return (
    <div className={`inv-root inv-theme-${parentTheme}`}>
      {/* 全幅黑曜石封面舞台（Executive Masthead） */}
      <section className="inv-masthead">
        <div className="inv-masthead-glow" aria-hidden="true" />

        <header className="inv-topbar">
          <div className="inv-topbar-inner">
            <div className="inv-topbar-brand">
              <span className="inv-mark-dot" />
              <strong>析点 · DOT</strong>
              <span className="inv-topbar-sep">/</span>
              <span>家长学情简报</span>
            </div>

            <nav className="inv-topbar-actions">
              <button
                type="button"
                className="inv-dark-btn"
                onClick={() => {
                  exportParentWeeklyPoster(viewData.studentName, report);
                  setToast("已导出高定版「本周学情成长卡」PNG，可直接转发家庭群。");
                }}
              >
                <Download size={13} />
                <span>导出海报</span>
              </button>
              {!viewData.isDemo && (
                <button
                  type="button"
                  className="inv-dark-btn"
                  disabled={loading}
                  onClick={() => void fetchByCode(viewData.code)}
                >
                  <RefreshCw size={13} className={loading ? "spin" : ""} />
                  <span className="inv-hide-xs">同步</span>
                </button>
              )}
              <button
                type="button"
                className="inv-dark-btn"
                onClick={() => {
                  setViewData(null);
                  setError("");
                  try {
                    localStorage.removeItem(LAST_CODE_STORAGE_KEY);
                  } catch {
                    // ignore
                  }
                }}
              >
                切换码
              </button>
              <button
                type="button"
                className="inv-dark-btn icon-only"
                onClick={() => setParentTheme((t) => (t === "light" ? "dark" : "light"))}
                aria-label="切换正文浅色或暗曜阅读模式"
                title={parentTheme === "light" ? "切换暗曜阅读模式" : "切换象牙白阅读模式"}
              >
                {parentTheme === "light" ? <Moon size={14} /> : <Sun size={14} />}
              </button>
              <Link href="/?switch=1" className="inv-dark-btn">
                <ArrowLeft size={13} />
                <span className="inv-hide-xs">切换端</span>
              </Link>
            </nav>
          </div>
        </header>

        <div className="inv-masthead-body">
          <div className="inv-masthead-grid">
            {/* 封面左：高管摘要 + 雕塑级大数字 */}
            <div className="inv-masthead-copy">
              <div className="inv-edition-line">
                <span className="inv-edition-pill">
                  {weekLabel}
                </span>
                <span>{viewData.isDemo ? "演示样本 · 只读" : `查看码 ${viewData.code} · 严格只读`}</span>
                <span>更新于 {new Date(viewData.updatedAt).toLocaleDateString("zh-CN")}</span>
              </div>

              <h1 className="inv-cover-title">
                {viewData.studentName}的本周学情评估
              </h1>
              <p className="inv-cover-thesis">
                <strong>{report.headline}</strong> — {report.subheadline}
              </p>

              {/* 4 栏无框发丝分割雕塑数字带 */}
              <div className="inv-cover-kpis">
                <div className="inv-cover-kpi">
                  <span className="inv-kpi-tag">综合稳健指数</span>
                  <div className="inv-kpi-big accent">
                    {masteryIndex}
                    <small>/100</small>
                  </div>
                  <span className="inv-kpi-sub">节律与掌握度加权</span>
                </div>
                <div className="inv-cover-kpi">
                  <span className="inv-kpi-tag">近 7 天活跃</span>
                  <div className="inv-kpi-big">{report.rings.rhythm.valueText}</div>
                  <span className="inv-kpi-sub">连续打卡 {report.streakDays} 天</span>
                </div>
                <div className="inv-cover-kpi">
                  <span className="inv-kpi-tag">错题独立攻克</span>
                  <div className="inv-kpi-big">{report.rings.mastery.valueText}</div>
                  <span className="inv-kpi-sub">{report.rings.mastery.subText}</span>
                </div>
                <div className="inv-cover-kpi">
                  <span className="inv-kpi-tag">老师派题完成</span>
                  <div className="inv-kpi-big">{report.rings.teacherTask.valueText}</div>
                  <span className="inv-kpi-sub">{report.rings.teacherTask.subText}</span>
                </div>
              </div>
            </div>

            {/* 封面右：投行净值级 14 天学习动能平滑面积折线图 */}
            {chartModel && (
              <div className="inv-chart-stage">
                <div className="inv-chart-head">
                  <div>
                    <span className="inv-chart-eyebrow">14-DAY MOMENTUM CURVE</span>
                    <strong>近 14 天学习动能走势</strong>
                  </div>
                  {activeDay && (
                    <span className="inv-chart-selected-badge">
                      {activeDay.shortDate} · 周{activeDay.weekday}
                    </span>
                  )}
                </div>

                <div className="inv-svg-wrap">
                  <svg
                    viewBox={`0 0 ${chartModel.W} ${chartModel.H}`}
                    className="inv-area-svg"
                    role="img"
                    aria-label="近 14 天学习动能折线图"
                  >
                    <defs>
                      <linearGradient id="invEmeraldFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#34d399" stopOpacity="0.28" />
                        <stop offset="100%" stopColor="#34d399" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>

                    {/* 极细水平坐标辅助线 */}
                    {[0.25, 0.5, 0.75, 1].map((ratio) => {
                      const y = chartModel.padT + ratio * (chartModel.H - chartModel.padT - chartModel.padB);
                      return (
                        <line
                          key={ratio}
                          x1="16"
                          x2={chartModel.W - 16}
                          y1={y}
                          y2={y}
                          stroke="rgba(255,255,255,0.08)"
                          strokeDasharray="3 4"
                        />
                      );
                    })}

                    {/* 柔和面积填充与主曲线 */}
                    <path d={chartModel.areaPath} fill="url(#invEmeraldFill)" />
                    <path
                      d={chartModel.linePath}
                      fill="none"
                      stroke="#34d399"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                    />

                    {/* 选中日垂直标尺 */}
                    {chartModel.pts[selectedDayIdx] && (
                      <>
                        <line
                          x1={chartModel.pts[selectedDayIdx].x}
                          x2={chartModel.pts[selectedDayIdx].x}
                          y1={chartModel.padT}
                          y2={chartModel.H - chartModel.padB}
                          stroke="rgba(52, 211, 153, 0.45)"
                          strokeWidth="1"
                          strokeDasharray="3 3"
                        />
                        <circle
                          cx={chartModel.pts[selectedDayIdx].x}
                          cy={chartModel.pts[selectedDayIdx].y}
                          r="7"
                          fill="rgba(52, 211, 153, 0.22)"
                        />
                        <circle
                          cx={chartModel.pts[selectedDayIdx].x}
                          cy={chartModel.pts[selectedDayIdx].y}
                          r="3.8"
                          fill="#34d399"
                          stroke="#0b0d11"
                          strokeWidth="1.5"
                        />
                      </>
                    )}

                    {/* 14 天可点击热点列 + 底部日期标注 */}
                    {chartModel.pts.map((pt, idx) => (
                      <g
                        key={pt.day.dateKey}
                        className="inv-chart-hit"
                        onClick={() => setSelectedDayIdx(idx)}
                      >
                        <rect
                          x={pt.x - 16}
                          y={0}
                          width={32}
                          height={chartModel.H}
                          fill="transparent"
                        />
                        {pt.day.active && idx !== selectedDayIdx && (
                          <circle cx={pt.x} cy={pt.y} r="2.2" fill="rgba(255,255,255,0.72)" />
                        )}
                        <text
                          x={pt.x}
                          y={chartModel.H - 8}
                          textAnchor="middle"
                          className={`inv-chart-xlabel ${idx === selectedDayIdx ? "active" : ""}`}
                        >
                          {pt.day.weekday}
                        </text>
                      </g>
                    ))}
                  </svg>
                </div>

                {activeDay && (
                  <div className="inv-chart-ticker">
                    <span className="inv-ticker-date">
                      {activeDay.shortDate}（周{activeDay.weekday}）
                    </span>
                    <span className="inv-ticker-detail">
                      {activeDay.active
                        ? `复盘/收录 ${activeDay.reviewedCount} 题 · 完成练习 ${activeDay.practiceCount} 题${
                            activeDay.masteredCount > 0 ? ` · 独立攻克 ${activeDay.masteredCount} 题` : ""
                          }`
                        : "当日休整，无学习记录"}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* =====================================================================
          正文画册章节区：无卡片套娃，建筑发丝线 + 左索引右画布双栏精排
         ===================================================================== */}
      <main className="inv-paper">
        {/* SECTION 01：核心判断与家庭建议 */}
        <section className="inv-chapter">
            <div className="inv-chapter-rail">
              <span className="inv-chapter-num">01</span>
              <h2>本周核心判断</h2>
              <p>先看见已经稳住的好习惯，再附一条周末可配合的小建议。</p>
            </div>

          <div className="inv-chapter-body">
            <div className="inv-takeaways-grid">
              {report.highlights.map((item, idx) => (
                <article key={idx} className="inv-takeaway">
                  <span className="inv-takeaway-idx">亮点 0{idx + 1}</span>
                  <p>{item}</p>
                </article>
              ))}
            </div>

            <div className="inv-memo-callout">
              <div className="inv-memo-label">周末家庭配合建议 · ACTIONABLE NOTE</div>
              <p>{report.familyAdvice}</p>
            </div>

            {studentProfileSummary && (
              <div className="inv-memo-callout" style={{ marginTop: 14 }}>
                <div className="inv-memo-label">
                  动态全科学情画像与英语提分进展 · STUDENT PROFILE
                </div>
                <p style={{ marginBottom: 8 }}>{studentProfileSummary.overallSummary}</p>
                <p style={{ marginBottom: 8 }}>{studentProfileSummary.englishFocusSummary}</p>
                {studentProfileSummary.weaknesses.length > 0 && (
                  <p style={{ opacity: 0.85, fontSize: 13 }}>
                    当前重点聚焦：
                    {studentProfileSummary.weaknesses
                      .slice(0, 4)
                      .map((w) => `${w.subject}「${w.topic}」`)
                      .join("、")}
                  </p>
                )}
              </div>
            )}
          </div>
        </section>

        {/* SECTION 02：学科持仓账本 + 错因环形结构 + 老师跟进 */}
        <section className="inv-chapter">
          <div className="inv-chapter-rail">
            <span className="inv-chapter-num">02</span>
            <h2>学科进展与失分原因</h2>
            <p>看清各科错题消化进度、主要失分方向，以及老师的复核跟进。</p>
          </div>

          <div className="inv-chapter-body">
            {/* 投行级学科账本表 */}
            <div className="inv-subblock">
              <div className="inv-subhead">
                <h3>学科攻克矩阵</h3>
                <div className="inv-inline-legend">
                  <span><i className="inv-sq emerald" />已独立攻克</span>
                  <span><i className="inv-sq ink" />艾宾浩斯巩固中</span>
                  <span><i className="inv-sq mist" />待首次复盘</span>
                </div>
              </div>

              {report.subjects.length === 0 ? (
                <p className="inv-empty">暂未收录错题，日常拍搜后会自动按学科归档。</p>
              ) : (
                <div className="inv-ledger">
                  <div className="inv-ledger-head">
                    <span>学科</span>
                    <span>攻克进度分布</span>
                    <span className="align-right">攻克率</span>
                    <span className="align-right">明细</span>
                  </div>

                  {report.subjects.map((s) => {
                    const isOpen = expandedSubject === s.subject;
                    const mPct = (s.mastered / Math.max(1, s.total)) * 100;
                    const pPct = (s.practicing / Math.max(1, s.total)) * 100;
                    return (
                      <div key={s.subject} className={`inv-ledger-group ${isOpen ? "open" : ""}`}>
                        <button
                          type="button"
                          className="inv-ledger-row"
                          onClick={() => setExpandedSubject(isOpen ? null : s.subject)}
                        >
                          <div className="inv-ledger-subj">
                            <strong>{s.subject}</strong>
                            <span>{s.total} 题</span>
                          </div>

                          <div className="inv-ledger-bar-col">
                            <div className="inv-hair-bar" aria-hidden="true">
                              {mPct > 0 && <span className="seg-emerald" style={{ width: `${mPct}%` }} />}
                              {pPct > 0 && <span className="seg-ink" style={{ width: `${pPct}%` }} />}
                            </div>
                            <span className="inv-ledger-counts">
                              攻克 {s.mastered} · 巩固 {s.practicing} · 待复 {s.unreviewed}
                            </span>
                          </div>

                          <div className="inv-ledger-rate align-right">
                            <strong>{s.masteryRate}%</strong>
                          </div>

                          <div className="inv-ledger-toggle align-right">
                            <span>{isOpen ? "收起" : "知识点"}</span>
                            {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          </div>
                        </button>

                        {isOpen && (
                          <div className="inv-ledger-drill">
                            <span className="inv-drill-title">高频聚焦知识点</span>
                            <div className="inv-drill-tags">
                              {s.topWeakTopics.map((t) => (
                                <span key={t.topic} className="inv-drill-tag">
                                  {t.topic}
                                  <em>{t.unmastered > 0 ? `待攻克 ${t.unmastered}` : "已掌握"}</em>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 下半双栏：左侧极细环形 Donut 错因归因 + 右侧老师跟进账目 */}
            <div className="inv-dual-split">
              <div className="inv-donut-block">
                <div className="inv-subhead">
                  <h3>失分原因拆解</h3>
                  <span className="inv-meta-caption">9 类错因归并</span>
                </div>

                {donutModel && (
                  <div className="inv-donut-layout">
                    <div className="inv-donut-visual">
                      <svg viewBox="0 0 160 160" className="inv-donut-svg">
                        <circle cx="80" cy="80" r={donutModel.r} className="inv-donut-bg" />
                        {donutModel.segs.map((seg) =>
                          seg.count > 0 ? (
                            <circle
                              key={seg.id}
                              cx="80"
                              cy="80"
                              r={donutModel.r}
                              fill="none"
                              stroke={seg.color}
                              strokeWidth="9"
                              strokeDasharray={seg.dashArray}
                              strokeDashoffset={seg.dashOffset}
                            />
                          ) : null
                        )}
                      </svg>
                      <div className="inv-donut-center">
                        <strong>{donutModel.total}</strong>
                        <span>累计错题</span>
                      </div>
                    </div>

                    <div className="inv-donut-legend">
                      {donutModel.segs.map((g) => (
                        <div key={g.id} className="inv-donut-item">
                          <div className="inv-donut-row">
                            <span className="inv-donut-name">
                              <i style={{ background: g.color }} />
                              {g.label}
                            </span>
                            <strong>{g.percent}%</strong>
                          </div>
                          <p>{g.plainDesc}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="inv-teacher-block">
                <div className="inv-subhead">
                  <h3>老师教学跟进</h3>
                  <span className="inv-meta-caption">
                    {viewData.teacherCount > 0 ? `已绑定 ${viewData.teacherCount} 位老师` : "自主学习模式"}
                  </span>
                </div>

                <div className="inv-teacher-ledger">
                  <div className="inv-teacher-row">
                    <div>
                      <strong>老师已复核错题</strong>
                      <span>已逐题核对解题思路与归类</span>
                    </div>
                    <div className="inv-teacher-val">{report.teacherSync.reviewedCount} 题</div>
                  </div>
                  <div className="inv-teacher-row">
                    <div>
                      <strong>老师批注已看懂</strong>
                      <span>孩子确认消化老师手写建议</span>
                    </div>
                    <div className="inv-teacher-val">
                      {report.teacherSync.readNotes}
                      <small>/{report.teacherSync.totalNotes}</small>
                    </div>
                  </div>
                  <div className="inv-teacher-row">
                    <div>
                      <strong>老师派发变式题</strong>
                      <span>按时提交并完成针对性巩固</span>
                    </div>
                    <div className="inv-teacher-val">
                      {report.teacherSync.assignedDone}
                      <small>/{report.teacherSync.assignedTotal}</small>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 03：周末纸笔重做卷（实体 A4 微缩封面 + 一键打印） */}
        <section className="inv-chapter">
          <div className="inv-chapter-rail">
            <span className="inv-chapter-num">03</span>
            <h2>周末纸笔重做卷</h2>
            <p>脱离屏幕、纸笔重做是考前提分效率最高的环节。</p>
          </div>

          <div className="inv-chapter-body">
            <div className="inv-dossier-row">
              {/* 微缩 A4 印刷试卷实体预览 */}
              <div className="inv-a4-mockup" aria-hidden="true">
                <div className="inv-a4-stamp">答案末页分离</div>
                <div className="inv-a4-header">
                  <strong>{viewData.studentName} · 错题重做卷</strong>
                  <span>{weekLabel}</span>
                </div>
                <div className="inv-a4-lines">
                  <span className="w-85" />
                  <span className="w-65" />
                  <div className="inv-a4-blank" />
                  <span className="w-90" />
                  <span className="w-50" />
                  <div className="inv-a4-blank short" />
                </div>
                <div className="inv-a4-foot">
                  <span>共 {report.recommendedPrintMistakes.length} 题精选</span>
                  <span>A4 排版</span>
                </div>
              </div>

              <div className="inv-dossier-copy">
                <h3>周末 20 分钟，纸笔重做最有效</h3>
                <p>
                  系统自动排版为干净的 A4 试卷：前半部分仅保留纯题干与手写留白区，末页自动换页附标准答案、解析与老师批注，方便打印后分离核对。
                </p>

                <div className="inv-dossier-actions">
                  <button
                    type="button"
                    className="inv-btn-obsidian"
                    disabled={report.recommendedPrintMistakes.length === 0}
                    onClick={() =>
                      openParentPrint(
                        report.recommendedPrintMistakes,
                        `${viewData.studentName} · 本周精选错题重做卷`
                      )
                    }
                  >
                    <Printer size={15} />
                    预览并打印本周精选（{report.recommendedPrintMistakes.length} 题）
                  </button>

                  <div className="inv-dossier-links">
                    <button
                      type="button"
                      className="inv-outline-btn"
                      disabled={unmasteredMistakes.length === 0}
                      onClick={() =>
                        openParentPrint(
                          unmasteredMistakes,
                          `${viewData.studentName} · 全部未攻克错题重做卷`
                        )
                      }
                    >
                      打印全部未攻克（{unmasteredMistakes.length} 题）
                    </button>
                    <button
                      type="button"
                      className="inv-outline-btn"
                      disabled={viewData.workspace.mistakes.length === 0}
                      onClick={() =>
                        openParentPrint(
                          viewData.workspace.mistakes,
                          `${viewData.studentName} · 完整错题汇总卷`
                        )
                      }
                    >
                      打印全部错题（{viewData.workspace.mistakes.length} 题）
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 04：致孩子的一句话（高定信笺） */}
        <section className="inv-chapter last">
          <div className="inv-chapter-rail">
            <span className="inv-chapter-num">04</span>
            <h2>致孩子的一句话</h2>
            <p>具体的正向反馈比泛泛的催促更能建立学习内驱力，送出后将直达学生端顶部。</p>
          </div>

          <div className="inv-chapter-body">
            <form className="inv-note-form" onSubmit={handleSendEncourage}>
              <div className="inv-stamp-bar" role="radiogroup" aria-label="选择鼓励印章">
                {ENCOURAGE_BADGES.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    role="radio"
                    aria-checked={selectedBadge === b.id}
                    className={`inv-stamp-btn ${selectedBadge === b.id ? "active" : ""}`}
                    onClick={() => setSelectedBadge(b.id)}
                  >
                    {b.label}
                  </button>
                ))}
              </div>

              <div className="inv-compose-bar">
                <select
                  className="inv-role-select"
                  aria-label="家长称呼"
                  value={authorLabel}
                  onChange={(e) => setAuthorLabel(e.target.value)}
                >
                  <option value="妈妈">妈妈</option>
                  <option value="爸爸">爸爸</option>
                  <option value="家长">家长</option>
                </select>
                <input
                  className="inv-note-input"
                  value={encourageText}
                  onChange={(e) => setEncourageText(e.target.value)}
                  maxLength={120}
                  placeholder="写一句具体、安静的鼓励（120 字以内）"
                />
                <button
                  type="submit"
                  className="inv-btn-obsidian compact"
                  disabled={sendingEncourage || !encourageText.trim()}
                >
                  {sendingEncourage ? <LoaderCircle size={14} className="spin" /> : <Send size={14} />}
                  寄出
                </button>
              </div>

              <div className="inv-quick-list">
                {QUICK_ENCOURAGE_LINES.map((line) => (
                  <button
                    key={line}
                    type="button"
                    className="inv-quick-item"
                    onClick={() => setEncourageText(line)}
                  >
                    “{line}”
                  </button>
                ))}
              </div>
            </form>

            {recentMessages.length > 0 && (
              <div className="inv-timeline">
                {recentMessages.map((msg) => (
                  <div key={msg.id} className="inv-timeline-item">
                    <div className="inv-timeline-meta">
                      <strong>{msg.authorLabel}</strong>
                      {msg.badge && <span>{msg.badge}</span>}
                      <em className={msg.readAt ? "read" : ""}>
                        {msg.readAt ? "孩子已查收" : "待查收"}
                      </em>
                    </div>
                    <p>{msg.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>

      {printItems && (
        <MistakePrintModal
          mistakes={printItems}
          studentName={viewData.studentName}
          defaultTitle={printTitle}
          onClose={() => setPrintItems(null)}
        />
      )}

      {toast && (
        <div role="status" className="inv-toast">
          <Check size={15} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
