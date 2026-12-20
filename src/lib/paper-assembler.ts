import type {
  AssembledPaper,
  AssembledPaperQuestion,
  EnglishGradeTrack,
  ErrorType,
  ProfileSubjectSummary,
  ProfileWeaknessStat,
  QuestionBankItem,
  StudentProfile,
  StudyWorkspaceData,
  Subject,
} from "@/types/study";

const ALL_SUBJECTS: Subject[] = [
  "英语",
  "数学",
  "物理",
  "化学",
  "生物",
  "语文",
  "政治",
  "历史",
  "地理",
  "其他",
];

/**
 * 将中英文知识点/标签切分为可比较的词片集合（支持中文 2-gram + 英文词元）
 */
export function tokenizeText(raw: string): Set<string> {
  const normalized = String(raw || "")
    .toLowerCase()
    .replace(/[·•\-—_/\\,，。.;；:：()（）\[\]【】!?！？'"“”‘’]/g, " ")
    .trim();
  const tokens = new Set<string>();
  if (!normalized) return tokens;

  const segments = normalized.split(/\s+/).filter(Boolean);
  for (const seg of segments) {
    if (/^[a-z0-9]+$/.test(seg)) {
      if (seg.length >= 2) tokens.add(seg);
      continue;
    }
    tokens.add(seg);
    // 中文/混合短语提取 2-gram，提升“二次函数单调性”与“含参二次函数”的匹配召回率
    const chars = [...seg];
    for (let i = 0; i < chars.length - 1; i++) {
      tokens.add(chars[i] + chars[i + 1]);
    }
  }
  return tokens;
}

export function computeTokenSimilarity(a: string, b: string): number {
  const setA = tokenizeText(a);
  const setB = tokenizeText(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let overlap = 0;
  for (const tok of setA) {
    if (setB.has(tok)) overlap += 1;
  }
  if (overlap === 0) return 0;
  // 使用 Dice 系数对长短不一的知识点名称更友好
  return (2 * overlap) / (setA.size + setB.size);
}

/**
 * 纯确定性聚合：把「英语错因黑名单 + 英语作文记录 + 全科试卷薄弱点 + 错题本」汇总为标准全科学情画像。
 * 可独立运行（无 AI Key 时直接可用），也可作为 AI 综合诊断的结构化底座。
 */
export function buildLocalStudentProfile(
  workspace: Pick<
    StudyWorkspaceData,
    | "mistakes"
    | "englishGradeTrack"
    | "englishErrorMemory"
    | "essayReviews"
    | "paperAnalyses"
  >,
  now: Date = new Date()
): StudentProfile {
  const gradeTrack: EnglishGradeTrack = workspace.englishGradeTrack || "high_school";
  const mistakes = Array.isArray(workspace.mistakes) ? workspace.mistakes : [];
  const englishErrors = Array.isArray(workspace.englishErrorMemory)
    ? workspace.englishErrorMemory
    : [];
  const essayReviews = Array.isArray(workspace.essayReviews) ? workspace.essayReviews : [];
  const paperAnalyses = Array.isArray(workspace.paperAnalyses) ? workspace.paperAnalyses : [];

  const weaknessMap = new Map<
    string,
    {
      subject: Subject;
      topic: string;
      errorType: ErrorType;
      weight: number;
      sources: Set<string>;
      recommendation: string;
    }
  >();

  const upsertWeakness = (item: {
    subject: Subject;
    topic: string;
    errorType: ErrorType;
    deltaWeight: number;
    source: string;
    recommendation: string;
  }) => {
    const cleanTopic = item.topic.trim().slice(0, 60) || "综合知识点";
    const key = `${item.subject}::${cleanTopic.toLowerCase()}`;
    const existing = weaknessMap.get(key);
    if (existing) {
      existing.weight = Math.min(100, existing.weight + item.deltaWeight);
      existing.sources.add(item.source);
      if (!existing.recommendation && item.recommendation) {
        existing.recommendation = item.recommendation;
      }
      return;
    }
    weaknessMap.set(key, {
      subject: item.subject,
      topic: cleanTopic,
      errorType: item.errorType,
      weight: Math.min(100, item.deltaWeight),
      sources: new Set([item.source]),
      recommendation: item.recommendation,
    });
  };

  // 1) 来自英语错因黑名单（权重高，代表反复出现的英语核心漏洞）
  for (const err of englishErrors) {
    if (err.status === "resolved") continue;
    const base = err.status === "active" ? 28 : 16;
    const bonus = Math.min(35, (err.occurrences || 1) * 12);
    upsertWeakness({
      subject: "英语",
      topic: `${err.category} · ${err.pattern.slice(0, 24)}`,
      errorType:
        err.category === "词性拼写"
          ? "知识/词汇记忆模糊"
          : err.category === "审题遗漏"
            ? "审题/条件遗漏"
            : "语法/固定搭配失误",
      deltaWeight: base + bonus,
      source: "英语错因记忆",
      recommendation: err.correctionRule || "在英语作文和句型仿写中重点复查该类表达。",
    });
  }

  // 2) 来自全科作业/试卷宏观分析
  for (const paper of paperAnalyses) {
    const recencyFactor = paper.hasCorrectionMarks ? 1 : 0.45;
    for (const wp of paper.weakPoints || []) {
      const sevWeight = wp.severity === "high" ? 36 : wp.severity === "medium" ? 24 : 12;
      upsertWeakness({
        subject: wp.subject || paper.subject,
        topic: wp.topic,
        errorType: wp.errorType,
        deltaWeight: Math.round(sevWeight * recencyFactor),
        source: `试卷分析(${paper.title.slice(0, 14)})`,
        recommendation: wp.suggestion || "结合卷面错因做同类题专项巩固。",
      });
    }
  }

  // 3) 来自错题本（未掌握错题贡献薄弱权重）
  for (const m of mistakes) {
    if (m.status === "mastered") continue;
    const delta = m.status === "unreviewed" ? 24 : 16;
    upsertWeakness({
      subject: m.subject,
      topic: m.topic,
      errorType: m.errorType,
      deltaWeight: delta,
      source: "错题档案",
      recommendation: m.errorReason || "重做该知识点同类题并复述易错点。",
    });
  }

  const weaknesses: ProfileWeaknessStat[] = [...weaknessMap.values()]
    .map((w) => ({
      subject: w.subject,
      topic: w.topic,
      errorType: w.errorType,
      weight: Math.max(1, Math.min(100, Math.round(w.weight))),
      sources: [...w.sources],
      recommendation: w.recommendation,
    }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 15);

  // 分学科汇总
  const subjectScores: ProfileSubjectSummary[] = ALL_SUBJECTS.map((subject) => {
    const subjMistakes = mistakes.filter((m) => m.subject === subject);
    const mastered = subjMistakes.filter((m) => m.status === "mastered").length;
    const subjWeaknesses = weaknesses.filter((w) => w.subject === subject);
    const hasEnglishActivity =
      subject === "英语" && (englishErrors.length > 0 || essayReviews.length > 0);
    const hasPaperActivity = paperAnalyses.some((p) => p.subject === subject);

    if (
      subjMistakes.length === 0 &&
      subjWeaknesses.length === 0 &&
      !hasEnglishActivity &&
      !hasPaperActivity
    ) {
      return null;
    }

    const masteryRate =
      subjMistakes.length > 0
        ? Math.round((mastered / subjMistakes.length) * 100)
        : subjWeaknesses.length === 0
          ? 100
          : Math.max(20, 85 - subjWeaknesses.length * 12);

    return {
      subject,
      weaknessCount: subjWeaknesses.length,
      masteryRate,
      topTopics: subjWeaknesses.slice(0, 3).map((w) => w.topic),
    };
  }).filter((x): x is ProfileSubjectSummary => x !== null);

  // 英语专项汇总
  const activeEnglishErrors = englishErrors.filter((e) => e.status !== "resolved");
  const latestEssay = essayReviews[0];
  let englishFocusSummary =
    "尚未提交英语作文精批，建议先在「英语提分 Agent」提交 1 篇近期作文建立个人错因黑名单。";
  if (latestEssay || activeEnglishErrors.length > 0) {
    const scorePart = latestEssay
      ? `最近一篇作文得分 ${latestEssay.score}/${latestEssay.maxScore}（${latestEssay.bandLabel}）`
      : "已建立个人英语错因记忆";
    const errPart =
      activeEnglishErrors.length > 0
        ? `当前重点止血项：${activeEnglishErrors
            .slice(0, 3)
            .map((e) => e.category)
            .join("、")}`
        : "当前暂无未解决的高频英语错因";
    englishFocusSummary = `${scorePart}；${errPart}。`;
  }

  // 全科综合摘要
  let overallSummary =
    "已汇总你的英语档案与各科作业试卷记录。建议继续上传已批改试卷，画像会越来越精准。";
  if (weaknesses.length > 0) {
    const topTwo = weaknesses.slice(0, 2).map((w) => `${w.subject}「${w.topic}」`);
    overallSummary = `当前共定位 ${weaknesses.length} 个重点薄弱知识点，优先止血方向为 ${topTwo.join("、")}。建议围绕高权重薄弱点优先做专项复盘与题库组卷。`;
  }

  const strengths: string[] = [];
  const masteredCount = mistakes.filter((m) => m.status === "mastered").length;
  if (masteredCount > 0) {
    strengths.push(`错题档案中已独立攻克 ${masteredCount} 道往期错题`);
  }
  const passedDrills = essayReviews.filter((r) => r.drillPassed).length;
  if (passedDrills > 0) {
    strengths.push(`已完成 ${passedDrills} 次英语作文闭卷仿写验收`);
  }
  const resolvedEng = englishErrors.filter((e) => e.status === "resolved").length;
  if (resolvedEng > 0) {
    strengths.push(`已改掉 ${resolvedEng} 类英语高频扣分老毛病`);
  }
  if (strengths.length === 0) {
    strengths.push("已开启系统化薄弱点追踪，正在从盲目刷题转向精准提分");
  }

  const weeklyStudyPlan: string[] = [];
  if (activeEnglishErrors.length > 0) {
    weeklyStudyPlan.push(
      `英语专项（每日 15 分钟）：围绕「${activeEnglishErrors[0].category}」完成 2 句闭卷仿写并由英语 Agent 验收。`
    );
  } else {
    weeklyStudyPlan.push(
      `英语专项（本周 1 篇）：在「英语提分 Agent」提交 1 篇${gradeTrack === "middle_school" ? "中考书面表达" : "高考应用文或读后续写"}，建立个人错因黑名单。`
    );
  }
  const nonEngWeak = weaknesses.find((w) => w.subject !== "英语");
  if (nonEngWeak) {
    weeklyStudyPlan.push(
      `${nonEngWeak.subject}止血（本周 30 分钟）：针对「${nonEngWeak.topic}」复盘卷面错因，并从题库匹配同类题限时重做。`
    );
  }
  weeklyStudyPlan.push(
    "周末复盘（20 分钟）：上传本周已批改作业/试卷刷新学情画像，核对高频薄弱项是否下降。"
  );

  return {
    updatedAt: now.toISOString(),
    gradeTrack,
    overallSummary,
    englishFocusSummary,
    strengths,
    weaknesses,
    subjectScores,
    weeklyStudyPlan,
  };
}

export interface AssemblePaperParams {
  bank: QuestionBankItem[];
  weaknesses: ProfileWeaknessStat[];
  targetSubject?: Subject | "全科";
  gradeTrack: EnglishGradeTrack;
  customTopics?: string[];
  count?: number;
  title?: string;
}

/**
 * 基于学生学情画像薄弱点，从标准题库中按相似度精准匹配并组卷。
 * 当题库为空或匹配不足时，不编造假题，如实返回空态与缺口提示。
 */
export function assembleSimilarPaper(params: AssemblePaperParams): AssembledPaper {
  const {
    bank,
    weaknesses,
    targetSubject = "全科",
    gradeTrack,
    customTopics = [],
    count = 6,
  } = params;

  const safeCount = Math.max(1, Math.min(20, Math.round(count)));
  const nowIso = new Date().toISOString();
  const baseTitle =
    params.title?.trim() ||
    `${targetSubject === "全科" ? "全科薄弱点" : `${targetSubject}专项`}相似题组卷`;

  const effectiveWeaknesses: ProfileWeaknessStat[] = [
    ...customTopics
      .map((t) => t.trim())
      .filter(Boolean)
      .map((topic) => ({
        subject: targetSubject === "全科" ? ("英语" as Subject) : targetSubject,
        topic,
        errorType: "思路方法缺失" as ErrorType,
        weight: 95,
        sources: ["手动指定"],
        recommendation: "",
      })),
    ...weaknesses.filter(
      (w) => targetSubject === "全科" || w.subject === targetSubject
    ),
  ];

  const targetWeakTopics = Array.from(
    new Set(effectiveWeaknesses.map((w) => w.topic))
  ).slice(0, 8);

  if (!Array.isArray(bank) || bank.length === 0) {
    return {
      id: `ap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: baseTitle,
      targetSubject,
      gradeTrack,
      targetWeakTopics,
      questions: [],
      bankEmptyOrInsufficient: true,
      notice:
        "当前题库为空（0 题），暂无法匹配相似题。请老师在教师端「题库管理」中导入标准题库 JSON 或录入题目后，即可一键按学情画像精准组卷。",
      createdAt: nowIso,
    };
  }

  // 先按学科与学段做硬过滤
  const candidates = bank.filter((q) => {
    if (targetSubject !== "全科" && q.subject !== targetSubject) return false;
    if (q.gradeTrack !== "all" && q.gradeTrack !== gradeTrack) return false;
    return true;
  });

  if (candidates.length === 0) {
    return {
      id: `ap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: baseTitle,
      targetSubject,
      gradeTrack,
      targetWeakTopics,
      questions: [],
      bankEmptyOrInsufficient: true,
      notice: `题库共有 ${bank.length} 题，但暂无符合「${targetSubject} / ${
        gradeTrack === "middle_school" ? "初中" : "高中"
      }」条件的题目，请补充对应学科题库。`,
      createdAt: nowIso,
    };
  }

  // 对每道候选题目计算与学生薄弱点的最高相似度分值
  const scored: AssembledPaperQuestion[] = candidates.map((q) => {
    const qText = `${q.topic} ${(q.tags || []).join(" ")} ${q.stem.slice(0, 120)}`;
    let bestScore = 0;
    let bestWeaknessLabel = q.topic;

    if (effectiveWeaknesses.length === 0) {
      // 学生尚无明确薄弱点时，按基础匹配分给题
      bestScore = 50;
      bestWeaknessLabel = `${q.subject} · ${q.topic}`;
    } else {
      for (const w of effectiveWeaknesses) {
        let score = 0;
        if (q.subject === w.subject) {
          score += 32;
        } else if (targetSubject === "全科") {
          // 跨科不强行拉高分
          continue;
        }

        const topicSim = computeTokenSimilarity(q.topic, w.topic);
        const fullSim = computeTokenSimilarity(qText, w.topic);
        score += Math.round(Math.max(topicSim * 48, fullSim * 38));

        if (
          Array.isArray(q.errorTypes) &&
          q.errorTypes.includes(w.errorType)
        ) {
          score += 12;
        }

        // 高权重薄弱点额外加权
        score += Math.round((w.weight / 100) * 10);

        if (score > bestScore) {
          bestScore = score;
          bestWeaknessLabel = `${w.subject} · ${w.topic}`;
        }
      }
    }

    return {
      questionId: q.id,
      subject: q.subject,
      topic: q.topic,
      difficulty: q.difficulty,
      questionType: q.questionType,
      stem: q.stem,
      options: q.options,
      referenceAnswer: q.referenceAnswer,
      explanation: q.explanation,
      matchScore: Math.min(100, Math.max(0, bestScore)),
      matchedWeakness: bestWeaknessLabel,
    };
  });

  // 按匹配分降序，尽量覆盖多个不同薄弱点（轮询去重）
  scored.sort((a, b) => b.matchScore - a.matchScore);
  const selected: AssembledPaperQuestion[] = [];
  const usedIds = new Set<string>();
  const weaknessBucketCount = new Map<string, number>();

  // 第一轮：优先保证每个薄弱点先选出最匹配的题目
  for (const item of scored) {
    if (selected.length >= safeCount) break;
    if (effectiveWeaknesses.length > 0 && item.matchScore < 32) continue;
    const countForWeakness = weaknessBucketCount.get(item.matchedWeakness) || 0;
    if (countForWeakness < 2) {
      selected.push(item);
      usedIds.add(item.questionId);
      weaknessBucketCount.set(item.matchedWeakness, countForWeakness + 1);
    }
  }

  // 第二轮：如果题量还不够，补充剩余高分题
  for (const item of scored) {
    if (selected.length >= safeCount) break;
    if (usedIds.has(item.questionId)) continue;
    if (effectiveWeaknesses.length > 0 && item.matchScore < 20) continue;
    selected.push(item);
    usedIds.add(item.questionId);
  }

  const insufficient = selected.length < safeCount;
  let notice: string | undefined;
  if (selected.length === 0) {
    notice = `题库现有 ${candidates.length} 道同科题，但与当前薄弱知识点「${targetWeakTopics.join(
      "、"
    )}」相似度偏低，建议补充对应考点的标准题。`;
  } else if (insufficient) {
    notice = `已从题库精准匹配出 ${selected.length} 道相似题（目标 ${safeCount} 题），当前题库对应考点题量有限，可继续在教师端补充。`;
  }

  return {
    id: `ap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: baseTitle,
    targetSubject,
    gradeTrack,
    targetWeakTopics,
    questions: selected,
    bankEmptyOrInsufficient: insufficient,
    notice,
    createdAt: nowIso,
  };
}
