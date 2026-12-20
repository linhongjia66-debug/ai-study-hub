import assert from "node:assert/strict";
import test from "node:test";
import {
  buildEnglishEssayOcrPrompt,
  buildEnglishEssayReviewSystemPrompt,
  buildPaperAnalysisSystemPrompt,
} from "../src/lib/ai-prompts.ts";
import {
  assembleSimilarPaper,
  buildLocalStudentProfile,
  computeTokenSimilarity,
} from "../src/lib/paper-assembler.ts";

test("空题库调用 assembleSimilarPaper 时如实返回空态与引导提示，不编造假题", () => {
  const paper = assembleSimilarPaper({
    bank: [],
    weaknesses: [
      {
        subject: "英语",
        topic: "定语从句关系副词",
        errorType: "语法/固定搭配失误",
        weight: 80,
        sources: ["英语错因记忆"],
        recommendation: "先判断从句成分是否完整",
      },
    ],
    targetSubject: "全科",
    gradeTrack: "high_school",
    count: 5,
  });

  assert.equal(paper.questions.length, 0);
  assert.equal(paper.bankEmptyOrInsufficient, true);
  assert.match(paper.notice || "", /题库为空/);
  assert.deepEqual(paper.targetWeakTopics, ["定语从句关系副词"]);
});

test("assembleSimilarPaper 按学情画像薄弱点与学段计算相似度并精准抽题", () => {
  const bank = [
    {
      id: "q-eng-1",
      subject: "英语",
      gradeTrack: "high_school",
      topic: "定语从句 · 介词加关系代词",
      tags: ["定语从句", "语法填空"],
      errorTypes: ["语法/固定搭配失误"],
      difficulty: "同类变式",
      questionType: "语法填空",
      stem: "The lab ___ the experiment was done is closed.",
      referenceAnswer: "where / in which",
      explanation: "地点状语用 where",
      createdAt: "2026-12-01T00:00:00.000Z",
    },
    {
      id: "q-eng-mid",
      subject: "英语",
      gradeTrack: "middle_school",
      topic: "定语从句基础",
      tags: ["定语从句"],
      errorTypes: ["语法/固定搭配失误"],
      difficulty: "基础巩固",
      questionType: "选择题",
      stem: "The boy ___ is running is Tom.",
      referenceAnswer: "who",
      explanation: "初中定语从句",
      createdAt: "2026-12-01T00:00:00.000Z",
    },
    {
      id: "q-math-1",
      subject: "数学",
      gradeTrack: "all",
      topic: "含参二次函数单调性",
      tags: ["二次函数", "单调性"],
      errorTypes: ["思路方法缺失"],
      difficulty: "同类变式",
      questionType: "解答题",
      stem: "已知 f(x)=x^2-2ax+1 在 [1,3] 上单调递增，求 a 范围。",
      referenceAnswer: "a <= 1",
      explanation: "对称轴在区间左侧",
      createdAt: "2026-12-01T00:00:00.000Z",
    },
  ];

  const paper = assembleSimilarPaper({
    bank,
    weaknesses: [
      {
        subject: "英语",
        topic: "定语从句 · 介词+关系代词",
        errorType: "语法/固定搭配失误",
        weight: 85,
        sources: ["英语错因记忆"],
        recommendation: "",
      },
      {
        subject: "数学",
        topic: "含参二次函数单调性区间",
        errorType: "思路方法缺失",
        weight: 70,
        sources: ["试卷分析"],
        recommendation: "",
      },
    ],
    targetSubject: "全科",
    gradeTrack: "high_school",
    count: 2,
  });

  // 高中学段应过滤掉 middle_school 专属题 q-eng-mid
  assert.equal(paper.questions.length, 2);
  const ids = paper.questions.map((q) => q.questionId);
  assert.ok(ids.includes("q-eng-1"));
  assert.ok(ids.includes("q-math-1"));
  assert.ok(!ids.includes("q-eng-mid"));
  assert.ok(paper.questions[0].matchScore >= 60);
});

test("buildLocalStudentProfile 融合英语错因黑名单、试卷分析与错题本且排除已掌握项", () => {
  const profile = buildLocalStudentProfile({
    englishGradeTrack: "middle_school",
    englishErrorMemory: [
      {
        id: "e1",
        category: "中式表达",
        pattern: "because 与 so 连用",
        correctionRule: "二者只留其一",
        occurrences: 3,
        status: "active",
        lastSeenAt: "2026-12-10T00:00:00.000Z",
        createdAt: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "e2",
        category: "词性拼写",
        pattern: "recieve 拼错",
        correctionRule: "receive",
        occurrences: 1,
        status: "resolved",
        lastSeenAt: "2026-12-10T00:00:00.000Z",
        createdAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    essayReviews: [
      {
        id: "er1",
        gradeTrack: "middle_school",
        essayType: "practical",
        promptTitle: "我的周末计划",
        originalText: "I very like...",
        score: 11,
        maxScore: 15,
        bandLabel: "第三档",
        summaryComment: "需改掉中式表达",
        recurringHits: [],
        issues: [],
        upgradedVersion: "",
        drillPrompt: "",
        drillPassed: true,
        createdAt: "2026-12-10T00:00:00.000Z",
      },
    ],
    paperAnalyses: [
      {
        id: "pa1",
        title: "初三物理电学测验",
        subject: "物理",
        summary: "欧姆定律动态电路薄弱",
        hasCorrectionMarks: true,
        weakPoints: [
          {
            subject: "物理",
            topic: "动态电路与欧姆定律",
            errorType: "思路方法缺失",
            evidence: "第 14 题红叉",
            severity: "high",
            suggestion: "画等效电路图",
          },
        ],
        nextActions: [],
        createdAt: "2026-12-10T00:00:00.000Z",
      },
    ],
    mistakes: [
      {
        id: "m-mastered",
        subject: "化学",
        topic: "化学方程式配平",
        stem: "...",
        studentAnswer: "...",
        correctAnswer: "...",
        analysis: "...",
        errorType: "表达/书写不规范",
        errorReason: "...",
        sourceLabel: "测试",
        status: "mastered",
        practiceCount: 2,
        correctCount: 2,
        createdAt: "2026-12-01T00:00:00.000Z",
      },
    ],
  });

  assert.equal(profile.gradeTrack, "middle_school");
  assert.ok(profile.weaknesses.some((w) => w.subject === "英语" && w.topic.includes("中式表达")));
  assert.ok(profile.weaknesses.some((w) => w.subject === "物理" && w.topic.includes("动态电路")));
  // 已解决的英语错因与已攻克化学错题不应再进入薄弱列表
  assert.ok(!profile.weaknesses.some((w) => w.topic.includes("recieve")));
  assert.ok(!profile.weaknesses.some((w) => w.subject === "化学"));
  assert.match(profile.englishFocusSummary, /11\/15/);
});

test("computeTokenSimilarity 对中文相近知识点具备良好区分度", () => {
  const high = computeTokenSimilarity("含参二次函数单调性", "二次函数单调性区间");
  const low = computeTokenSimilarity("含参二次函数单调性", "化学氧化还原配平");
  assert.ok(high > 0.45);
  assert.equal(low, 0);
});

test("英语精批、OCR与全科试卷分析 Prompt 包含核心防幻觉与考纲约束", () => {
  const ocr = buildEnglishEssayOcrPrompt();
  assert.match(ocr, /严禁擅自改正/);

  const middleReview = buildEnglishEssayReviewSystemPrompt({
    gradeTrack: "middle_school",
    essayType: "practical",
    maxScore: 15,
    errorMemorySummary: "1. 中式表达",
  });
  assert.match(middleReview, /中考 1600 词/);

  const highReview = buildEnglishEssayReviewSystemPrompt({
    gradeTrack: "high_school",
    essayType: "continuation",
    maxScore: 25,
    errorMemorySummary: "",
  });
  assert.match(highReview, /高考 3500 词/);

  const paperPrompt = buildPaperAnalysisSystemPrompt();
  assert.match(paperPrompt, /hasCorrectionMarks/);
  assert.match(paperPrompt, /严禁假装学生做错了某道题/);
});
