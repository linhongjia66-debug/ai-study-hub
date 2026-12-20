import type {
  ChatThread,
  DetectedQuestionRegion,
  GeneratedQuestion,
  MistakeItem,
  ScannedCandidate,
  StudyWorkspaceData,
} from "@/types/study";
import { DEFAULT_SETTINGS } from "@/types/study";

const now = Date.now();
const hoursAgo = (h: number) => new Date(now - h * 3600 * 1000).toISOString();

export const SEED_MISTAKES: MistakeItem[] = [
  {
    id: "m-demo-phy-1",
    subject: "物理",
    topic: "匀变速直线运动 · 换向与路程",
    stem: "一物体沿直线做匀变速运动，取向右为正。已知 $t=0\\,\\text{s}$ 时 $v_0=-4\\,\\text{m/s}$，$t=2\\,\\text{s}$ 时 $v=0$，$t=5\\,\\text{s}$ 时 $v=6\\,\\text{m/s}$。求前 $5\\,\\text{s}$ 内的位移、路程与平均速率。",
    studentAnswer: "位移 $5\\,\\text{m}$，路程 $5\\,\\text{m}$，平均速率 $1\\,\\text{m/s}$。",
    correctionNote: "红笔圈出“$t=2\\,\\text{s}$ 换向”，批注：分两段算三角形面积！",
    correctAnswer: "位移 $5\\,\\text{m}$，路程 $13\\,\\text{m}$，平均速率 $2.6\\,\\text{m/s}$。",
    analysis:
      "物体在 $t=2\\,\\text{s}$ 时速度由负变正发生换向。$0\\sim 2\\,\\text{s}$ 位移 $x_1=-4\\,\\text{m}$（路程 $4\\,\\text{m}$）；$2\\sim 5\\,\\text{s}$ 位移 $x_2=+9\\,\\text{m}$（路程 $9\\,\\text{m}$）。合位移 $x=x_1+x_2=5\\,\\text{m}$，总路程 $s=|x_1|+|x_2|=13\\,\\text{m}$，平均速率 $\\bar{v}_{\\text{率}}=\\frac{13}{5}=2.6\\,\\text{m/s}$。",
    errorType: "概念原理误解",
    errorReason: "未在速度为零处分段，直接把合位移当成了总路程。",
    sourceLabel: "高一物理周测（脱敏示例）第 6 题",
    status: "practicing",
    practiceCount: 1,
    correctCount: 0,
    createdAt: hoursAgo(42),
    lastReviewedAt: hoursAgo(18),
  },
  {
    id: "m-demo-math-1",
    subject: "数学",
    topic: "函数单调性与含参二次函数",
    stem: "已知函数 $f(x)=x^2-2ax+3$ 在区间 $[1,4]$ 上单调递增，求实数 $a$ 的取值范围。",
    studentAnswer: "对称轴 $x=a$，所以 $a \\ge 1$。",
    correctAnswer: "$a \\le 1$",
    analysis:
      "二次函数开口向上，对称轴为 $x=a$，其单调递增区间为 $[a,+\\infty)$。要使 $[1,4] \\subseteq [a,+\\infty)$，必须满足对称轴在区间左侧（或左端点），即 $a \\le 1$。",
    errorType: "思路方法缺失",
    errorReason: "把“在区间上递增”所需的包含关系方向写反，未画数轴辅助判断。",
    sourceLabel: "高一数学作业（脱敏示例）第 11 题",
    status: "unreviewed",
    practiceCount: 0,
    correctCount: 0,
    createdAt: hoursAgo(26),
  },
  {
    id: "m-demo-chem-1",
    subject: "化学",
    topic: "离子方程式书写与拆分规则",
    stem: "写出碳酸钙与稀盐酸反应的离子方程式。",
    studentAnswer: "$\\text{CO}_3^{2-} + 2\\text{H}^+ = \\text{H}_2\\text{O} + \\text{CO}_2\\uparrow$",
    correctAnswer: "$\\text{CaCO}_3 + 2\\text{H}^+ = \\text{Ca}^{2+} + \\text{H}_2\\text{O} + \\text{CO}_2\\uparrow$",
    analysis:
      "书写离子方程式时，只有易溶且易电离的强电解质才能拆成离子。$\\text{CaCO}_3$ 难溶于水，必须保留化学式，不能拆写成 $\\text{Ca}^{2+}$ 和 $\\text{CO}_3^{2-}$。",
    errorType: "表达/书写不规范",
    errorReason: "将难溶盐 $\\text{CaCO}_3$ 错误拆分为自由移动离子。",
    sourceLabel: "高一化学随堂小测（脱敏示例）第 4 题",
    status: "mastered",
    practiceCount: 2,
    correctCount: 2,
    createdAt: hoursAgo(72),
    lastReviewedAt: hoursAgo(6),
  },
];

export const SEED_PRACTICES: GeneratedQuestion[] = [
  {
    id: "p-demo-1",
    fromMistakeId: "m-demo-phy-1",
    subject: "物理",
    topic: "匀变速直线运动 · 换向与路程",
    difficulty: "同类变式",
    stem: "一辆小车先向东以 $2\\,\\text{m/s}$ 匀速运动 $3\\,\\text{s}$，随后立刻改为向西以 $1\\,\\text{m/s}$ 匀速运动 $2\\,\\text{s}$。取向东为正方向，求全过程小车的：① 位移；② 路程；③ 平均速度；④ 平均速率。",
    hints: [
      "先把运动拆成“向东 3 秒”和“向西 2 秒”两段，分别算出每段走了多少米。",
      "取向东为正，向西那一段的位移是负值（$-2\\,\\text{m}$），而路程永远取正值相加。",
      "第一段位移 $+6\\,\\text{m}$，第二段位移 $-2\\,\\text{m}$，总时间是 $3+2=5\\,\\text{s}$。试着分别算出总位移和总路程再除以总时间。",
    ],
    referenceAnswer: "位移 $4\\,\\text{m}$，路程 $8\\,\\text{m}$，平均速度 $0.8\\,\\text{m/s}$，平均速率 $1.6\\,\\text{m/s}$。",
    explanation:
      "向东段位移 $x_1=+6\\,\\text{m}$，向西段位移 $x_2=-2\\,\\text{m}$。合位移 $x=6-2=4\\,\\text{m}$，总路程 $s=6+2=8\\,\\text{m}$；总时间 $t=5\\,\\text{s}$，平均速度 $0.8\\,\\text{m/s}$，平均速率 $1.6\\,\\text{m/s}$。",
    hintsUsed: 0,
    createdAt: hoursAgo(12),
  },
];

export const SEED_THREADS: ChatThread[] = [
  {
    id: "thread-welcome",
    title: "物理 · 为什么换向时路程不等于位移？",
    mode: "step_by_step",
    linkedMistakeId: "m-demo-phy-1",
    subject: "物理",
    updatedAt: hoursAgo(5),
    messages: [
      {
        id: "msg-init-1",
        role: "assistant",
        mode: "step_by_step",
        content:
          "你好！现在是 **「一步一步教」** 模式。你可以直接把不会的题拍给我，或者点下方模式开关随时切换 **「一键解答」**。\n\n我们来看关联的物理错题：物体 $t=0$ 时速度为 $-4\\,\\text{m/s}$，$t=2\\,\\text{s}$ 时速度为 $0$，$t=5\\,\\text{s}$ 时速度为 $+6\\,\\text{m/s}$。\n\n**第一步先别急着套公式**：你能先告诉我，前 $2\\,\\text{s}$ 物体是往左走还是往右走？$2\\,\\text{s}$ 之后呢？",
        createdAt: hoursAgo(5),
      },
    ],
  },
];

export const DEMO_DETECTED_REGIONS: DetectedQuestionRegion[] = [
  {
    id: "region-demo-1",
    indexLabel: "第 1 题",
    bbox: { x: 0.04, y: 0.21, width: 0.92, height: 0.26 },
    summary: "木块静止在倾角为 θ 的粗糙斜面上，沿斜面向上拉力 F，判断静摩擦力方向",
    subject: "物理",
    statusGuess: "wrong",
    hasRedMark: true,
  },
  {
    id: "region-demo-2",
    indexLabel: "第 2 题",
    bbox: { x: 0.04, y: 0.49, width: 0.92, height: 0.25 },
    summary: "物体从静止开始做匀加速直线运动，第 1 s 内位移为 2 m，求第 3 s 内的位移",
    subject: "物理",
    statusGuess: "corrected",
    hasRedMark: true,
  },
];

export const DEMO_SCAN_CANDIDATES: ScannedCandidate[] = [
  {
    tempId: "scan-demo-1",
    regionId: "region-demo-1",
    selected: true,
    subject: "物理",
    topic: "受力分析 · 静摩擦力方向判断",
    stem: "木块静止在倾角为 $\\theta$ 的粗糙斜面上，若用一个沿斜面向上的较小拉力 $F$ 拉木块，木块仍保持静止，则木块所受静摩擦力的方向（ ）。",
    studentAnswer: "黑笔原答：一定沿斜面向下",
    correctionNote: "红笔打叉 [×]，未写订正说明",
    correctAnswer: "可能沿斜面向上、可能沿斜面向下，也可能为零。",
    analysis:
      "将重力沿斜面分解为 $G_1 = mg\\sin\\theta$。若 $F < mg\\sin\\theta$，静摩擦力沿斜面向上；若 $F = mg\\sin\\theta$，静摩擦力为 $0$；若 $F > mg\\sin\\theta$，静摩擦力沿斜面向下。",
    errorType: "概念原理误解",
    errorReason: "默认“加了向上拉力，摩擦力就一定向下”，忽略了 $F$ 与 $mg\\sin\\theta$ 的大小分类讨论。",
    isWrong: true,
  },
  {
    tempId: "scan-demo-2",
    regionId: "region-demo-2",
    selected: true,
    subject: "物理",
    topic: "自由落体与匀变速位移比例",
    stem: "物体从静止开始做匀加速直线运动，第 $1\\,\\text{s}$ 内位移为 $2\\,\\text{m}$，求第 $3\\,\\text{s}$ 内的位移。",
    studentAnswer: "黑笔原答：$x = 2 \\times 3^2 = 18\\,\\text{m}$",
    correctionNote: "红笔打叉 [×]，批注“前 3 s 与第 3 s 内混淆”",
    correctAnswer: "$10\\,\\text{m}$",
    analysis:
      "初速度为零的匀加速直线运动，连续相等时间内的位移比为 $1:3:5:\\dots:(2n-1)$。第 $1\\,\\text{s}$ 内为 $2\\,\\text{m}$，则第 $3\\,\\text{s}$ 内为 $5 \\times 2 = 10\\,\\text{m}$。$18\\,\\text{m}$ 是“前 $3\\,\\text{s}$”的总位移，而非“第 $3\\,\\text{s}$ 内”。",
    errorType: "审题/条件遗漏",
    errorReason: "混淆了“第 $3\\,\\text{s}$ 内”与“前 $3\\,\\text{s}$ 内”的时间区间表述。",
    isWrong: true,
  },
];

export function createInitialWorkspace(): StudyWorkspaceData {
  return {
    mistakes: SEED_MISTAKES,
    practices: SEED_PRACTICES,
    threads: SEED_THREADS,
    scanHistory: [],
    englishGradeTrack: "high_school",
    englishErrorMemory: [],
    essayReviews: [],
    englishAgentMessages: [],
    paperAnalyses: [],
    assembledPapers: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}
