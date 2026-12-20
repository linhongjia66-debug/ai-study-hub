import assert from "node:assert/strict";
import test from "node:test";
import { buildParentReportSummary } from "../src/lib/parent-report.ts";

test("buildParentReportSummary 计算三环指标、14天节律带与 9->3 错因翻译", () => {
  const now = new Date(2026, 11, 10, 18, 0, 0);
  const summary = buildParentReportSummary(
    {
      studyActivityDates: ["2026-12-10", "2026-12-09", "2026-12-08"],
      mistakes: [
        {
          id: "m1",
          subject: "物理",
          topic: "牛顿第二定律",
          stem: "斜面问题",
          studentAnswer: "A",
          correctAnswer: "B",
          analysis: "分析",
          errorType: "审题/条件遗漏",
          errorReason: "漏看光滑条件",
          sourceLabel: "周测",
          status: "mastered",
          practiceCount: 2,
          correctCount: 2,
          teacherReviewed: true,
          teacherNote: "画受力图",
          teacherNoteReadAt: "2026-12-10T10:00:00.000Z",
          createdAt: "2026-12-07T08:00:00.000Z",
          lastReviewedAt: "2026-12-10T09:00:00.000Z",
        },
        {
          id: "m2",
          subject: "数学",
          topic: "二次函数最值",
          stem: "含参二次函数",
          studentAnswer: "1",
          correctAnswer: "2",
          analysis: "分类讨论",
          errorType: "思路方法缺失",
          errorReason: "未讨论对称轴",
          sourceLabel: "作业",
          status: "practicing",
          practiceCount: 1,
          correctCount: 0,
          createdAt: "2026-12-08T08:00:00.000Z",
        },
        {
          id: "m3",
          subject: "物理",
          topic: "匀变速直线运动",
          stem: "位移计算",
          studentAnswer: "18",
          correctAnswer: "10",
          analysis: "分段",
          errorType: "计算/推导失误",
          errorReason: "代错时间",
          sourceLabel: "作业",
          status: "unreviewed",
          practiceCount: 0,
          correctCount: 0,
          createdAt: "2026-12-09T08:00:00.000Z",
        },
      ],
      practices: [
        {
          id: "p1",
          subject: "物理",
          topic: "牛顿第二定律",
          difficulty: "同类变式",
          stem: "变式1",
          hints: [],
          referenceAnswer: "B",
          explanation: "略",
          hintsUsed: 0,
          assignedByTeacher: true,
          isCorrect: true,
          gradedAt: "2026-12-10T11:00:00.000Z",
          createdAt: "2026-12-09T11:00:00.000Z",
        },
      ],
    },
    now
  );

  assert.equal(summary.streakDays, 3);
  assert.equal(summary.studiedToday, true);
  assert.equal(summary.days14.length, 14);
  assert.equal(summary.rings.mastery.valueText, "33%");
  assert.equal(summary.rings.teacherTask.valueText, "1/1");
  assert.equal(summary.errorGroups[0].id, "execution"); // 2 题审题/计算归入执行习惯
  assert.equal(summary.errorGroups[0].count, 2);
  assert.equal(summary.teacherSync.readNotes, 1);
  assert.equal(summary.recommendedPrintMistakes.length, 2);
  assert.ok(summary.highlights.length >= 1);
});
