import assert from "node:assert/strict";
import test from "node:test";
import {
  applyReviewRating,
  buildTodayQueue,
  calculateStreakDays,
  findMatchingMistake,
  isDuplicateMistakeStem,
  isMistakeDueForReview,
  partitionNewMistakes,
  recordStudyActivityDate,
  toLocalDateKey,
  withInitialReviewSchedule,
} from "../src/lib/review-scheduler.ts";
import { getNextRotationDeg, normalizeRotationDeg } from "../src/lib/image-utils.ts";

function makeMistake(overrides = {}) {
  return {
    id: "m-1",
    subject: "物理",
    topic: "匀变速直线运动",
    stem: "物体从静止开始做匀加速直线运动，第 1 s 内位移为 2 m，求第 3 s 内的位移。",
    studentAnswer: "18 m",
    correctAnswer: "10 m",
    analysis: "第 3 s 内位移为前 3 s 与前 2 s 位移之差。",
    errorType: "审题/条件遗漏",
    errorReason: "混淆了前 3 s 与第 3 s",
    sourceLabel: "高一物理周测",
    status: "unreviewed",
    practiceCount: 0,
    correctCount: 0,
    createdAt: "2026-12-08T08:00:00.000Z",
    ...overrides,
  };
}

test("艾宾浩斯默认间隔 1 -> 3 -> 7 -> 15 天并最终晋级已攻克", () => {
  const day0 = new Date("2026-12-10T10:00:00.000Z");
  let item = withInitialReviewSchedule(makeMistake({ createdAt: day0.toISOString() }), day0);
  assert.equal(item.reviewStage, 0);
  assert.equal(isMistakeDueForReview(item, day0), false);

  // 第 1 天到期，自评独立会做 -> 进入 Stage 1，间隔 3 天
  const day1 = new Date("2026-12-11T10:00:00.000Z");
  assert.equal(isMistakeDueForReview(item, day1), true);
  let res = applyReviewRating(item, "independent", day1);
  item = res.updated;
  assert.equal(item.reviewStage, 1);
  assert.equal(item.status, "practicing");
  assert.equal(toLocalDateKey(new Date(item.nextReviewAt)), toLocalDateKey(new Date("2026-12-14T10:00:00.000Z")));

  // Stage 1 -> Stage 2（7 天）
  const day4 = new Date("2026-12-14T10:00:00.000Z");
  res = applyReviewRating(item, "independent", day4);
  item = res.updated;
  assert.equal(item.reviewStage, 2);
  assert.equal(toLocalDateKey(new Date(item.nextReviewAt)), toLocalDateKey(new Date("2026-12-21T10:00:00.000Z")));

  // Stage 2 -> Stage 3（15 天）
  const day11 = new Date("2026-12-21T10:00:00.000Z");
  res = applyReviewRating(item, "independent", day11);
  item = res.updated;
  assert.equal(item.reviewStage, 3);
  assert.equal(toLocalDateKey(new Date(item.nextReviewAt)), toLocalDateKey(new Date("2027-01-05T10:00:00.000Z")));

  // Stage 3 -> 已攻克
  const day26 = new Date("2027-01-05T10:00:00.000Z");
  res = applyReviewRating(item, "independent", day26);
  item = res.updated;
  assert.equal(item.status, "mastered");
  assert.equal(item.nextReviewAt, undefined);
  assert.equal(item.correctCount, 4);
});

test("自评有点卡与不会时正确回退或重置记忆节点", () => {
  const now = new Date("2026-12-10T10:00:00.000Z");
  const item = makeMistake({ reviewStage: 2, status: "practicing" });

  const hinted = applyReviewRating(item, "hinted", now).updated;
  assert.equal(hinted.reviewStage, 1);
  assert.equal(toLocalDateKey(new Date(hinted.nextReviewAt)), toLocalDateKey(new Date("2026-12-12T10:00:00.000Z")));

  const stuck = applyReviewRating(item, "stuck", now).updated;
  assert.equal(stuck.reviewStage, 0);
  assert.equal(toLocalDateKey(new Date(stuck.nextReviewAt)), toLocalDateKey(new Date("2026-12-11T10:00:00.000Z")));
});

test("老数据无 nextReviewAt 时自动按 createdAt + 1 天平滑兼容", () => {
  const now = new Date("2026-12-10T10:00:00.000Z");
  const legacyOld = makeMistake({ createdAt: "2026-12-08T08:00:00.000Z", nextReviewAt: undefined });
  const legacyMastered = makeMistake({
    createdAt: "2026-12-08T08:00:00.000Z",
    status: "mastered",
    nextReviewAt: undefined,
  });
  assert.equal(isMistakeDueForReview(legacyOld, now), true);
  assert.equal(isMistakeDueForReview(legacyMastered, now), false);
});

test("连续打卡天数计算正确且今日未打时保留昨日延续天数", () => {
  const now = new Date(2026, 11, 10, 12, 0, 0); // 2026-12-10
  const datesYesterday = ["2026-12-09", "2026-12-08", "2026-12-07"];
  const beforeToday = calculateStreakDays(datesYesterday, now);
  assert.equal(beforeToday.streakDays, 3);
  assert.equal(beforeToday.studiedToday, false);

  const afterToday = recordStudyActivityDate(datesYesterday, now);
  const res = calculateStreakDays(afterToday, now);
  assert.equal(res.streakDays, 4);
  assert.equal(res.studiedToday, true);
});

test("今日待办队列准确聚合老师批注、派题、到期错题与家长鼓励", () => {
  const now = new Date("2026-12-10T12:00:00.000Z");
  const summary = buildTodayQueue(
    {
      mistakes: [
        makeMistake({
          id: "m-due",
          teacherNote: "先画 v-t 图像再列式",
          createdAt: "2026-12-08T08:00:00.000Z",
        }),
        makeMistake({
          id: "m-future",
          nextReviewAt: "2026-12-18T08:00:00.000Z",
        }),
      ],
      practices: [
        {
          id: "p-1",
          subject: "物理",
          topic: "斜面受力",
          difficulty: "同类变式",
          stem: "求静摩擦力",
          hints: ["画受力图"],
          referenceAnswer: "mgsinθ",
          explanation: "平衡方程",
          hintsUsed: 0,
          assignedByTeacher: true,
          createdAt: "2026-12-10T08:00:00.000Z",
        },
      ],
      studyActivityDates: ["2026-12-09"],
      parentMessages: [
        {
          id: "pm-1",
          badge: "坚持打卡奖",
          content: "加油！",
          authorLabel: "妈妈",
          createdAt: "2026-12-10T09:00:00.000Z",
        },
      ],
    },
    now
  );

  assert.equal(summary.unreadTeacherNotes.length, 1);
  assert.equal(summary.pendingTeacherPractices.length, 1);
  assert.equal(summary.dueMistakes.length, 1);
  assert.equal(summary.unreadParentMessages.length, 1);
  assert.equal(summary.totalPendingCount, 3);
  assert.equal(summary.streakDays, 1);
});

test("拍搜收录题干去重能识别空格/标点差异的相同题目", () => {
  const existing = [makeMistake()];
  assert.equal(
    isDuplicateMistakeStem(
      existing,
      "物体从静止开始做匀加速直线运动,第1s内位移为2m,求第3s内的位移"
    ),
    true
  );
  assert.equal(
    isDuplicateMistakeStem(existing, "已知函数 f(x)=x^2-2ax+3 在闭区间 [0,2] 上的最小值"),
    false
  );
});

test("partitionNewMistakes 同步准确统计新增与跳过数量（彻底杜绝收录首题报 0 道）", () => {
  const now = new Date("2026-12-11T10:00:00.000Z");
  const existing = [];
  const item1 = makeMistake({ id: "m-new-1" });
  const r1 = partitionNewMistakes(existing, [item1], now);
  assert.equal(r1.fresh.length, 1);
  assert.equal(r1.skippedCount, 0);

  // 再次收录同题 + 一道新题
  const item2 = makeMistake({
    id: "m-new-2",
    stem: "已知函数 f(x)=ln x + ax + b(x-1)^2，讨论其单调区间与极值。",
  });
  const r2 = partitionNewMistakes(r1.fresh, [item1, item2], now);
  assert.equal(r2.fresh.length, 1);
  assert.equal(r2.skippedCount, 1);
  assert.equal(r2.fresh[0].id, "m-new-2");

  // findMatchingMistake 能找到对应错题 ID 以便模块一修改错因双向同步
  const matched = findMatchingMistake(
    [...r1.fresh, ...r2.fresh],
    "已知函数f(x)=lnx+ax+b(x-1)^2,讨论其单调区间与极值"
  );
  assert.equal(matched?.id, "m-new-2");
});

test("图片旋转角度累加与 360° 归零归一化正确", () => {
  let deg = normalizeRotationDeg(0);
  deg = getNextRotationDeg(deg, 90);
  assert.equal(deg, 90);
  deg = getNextRotationDeg(deg, 90);
  assert.equal(deg, 180);
  deg = getNextRotationDeg(deg, 90);
  assert.equal(deg, 270);
  deg = getNextRotationDeg(deg, 90);
  assert.equal(deg, 0);
});
