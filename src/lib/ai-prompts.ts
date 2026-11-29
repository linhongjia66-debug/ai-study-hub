import type { Difficulty, ErrorType, Subject, TutorMode } from "@/types/study";

export const VALID_SUBJECTS: Subject[] = ["物理", "数学", "化学", "生物", "英语", "其他"];
export const VALID_ERROR_TYPES: ErrorType[] = [
  "概念误解",
  "思路缺失",
  "计算失误",
  "审题偏差",
  "未知",
];

export function normalizeSubject(input: unknown, fallback: Subject = "物理"): Subject {
  const s = String(input || "").trim();
  if (VALID_SUBJECTS.includes(s as Subject)) return s as Subject;
  if (/物/.test(s)) return "物理";
  if (/数/.test(s)) return "数学";
  if (/化/.test(s)) return "化学";
  if (/生/.test(s)) return "生物";
  if (/英/.test(s)) return "英语";
  return fallback;
}

export function normalizeErrorType(input: unknown): ErrorType {
  const s = String(input || "").trim();
  if (VALID_ERROR_TYPES.includes(s as ErrorType)) return s as ErrorType;
  if (/概念|原理|理解/.test(s)) return "概念误解";
  if (/思路|方法|不会|空白/.test(s)) return "思路缺失";
  if (/算|符号|粗心|笔误/.test(s)) return "计算失误";
  if (/审题|看错|条件|范围/.test(s)) return "审题偏差";
  return "未知";
}

/**
 * 容错提取模型返回的 JSON（兼容 markdown ```json 包裹或前后杂散文字）
 */
export function extractJsonPayload<T = unknown>(raw: string): T {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // 尝试提取 fenced code block
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim()) as T;
    }
    // 尝试截取最外层 {} 或 []
    const firstObj = trimmed.indexOf("{");
    const lastObj = trimmed.lastIndexOf("}");
    if (firstObj !== -1 && lastObj > firstObj) {
      return JSON.parse(trimmed.slice(firstObj, lastObj + 1)) as T;
    }
    const firstArr = trimmed.indexOf("[");
    const lastArr = trimmed.lastIndexOf("]");
    if (firstArr !== -1 && lastArr > firstArr) {
      return JSON.parse(trimmed.slice(firstArr, lastArr + 1)) as T;
    }
    throw new Error("模型返回的内容不是有效的 JSON 格式");
  }
}

export function buildScanSystemPrompt(subjectHint?: string): string {
  return `你是一名严谨的中国高中理科与英语阅卷老师。用户会上传一张作业或试卷照片（可能包含 1 道或多道题目，以及学生的手写解答或批改红叉）。
请仔细识读图片内容，提取图片中的题目并特别关注做错的题、未完成的题或画了标记的题。
要求：
1. 所有数学、物理、化学公式请用标准 LaTeX 表示（行内用 $...$，如 $v_0=-4\\,\\text{m/s}$、$\\text{CaCO}_3$）。
2. 如图片有学生手写答案，请如实转录到 studentAnswer；看不清的部分标注“[字迹不清]”，切勿编造。
3. 严格返回 JSON 对象，不要输出额外说明，格式如下：
{
  "items": [
    {
      "subject": "物理|数学|化学|生物|英语|其他",
      "topic": "具体知识点（如：匀变速直线运动换向与路程）",
      "stem": "完整题干（含必要条件与设问）",
      "studentAnswer": "学生手写原答或未作答",
      "correctAnswer": "规范参考答案",
      "analysis": "清晰简明的分步解析",
      "errorType": "概念误解|思路缺失|计算失误|审题偏差|未知",
      "errorReason": "结合学生原答指出具体卡点或易错处",
      "isWrong": true
    }
  ]
}
${subjectHint && subjectHint !== "自动识别" ? `提示：用户倾向本页学科为「${subjectHint}」，请结合图片实际内容核实。` : ""}`;
}

export function buildGenerateSystemPrompt(count: number, difficulty: Difficulty): string {
  return `你是一名资深中国高中学科命题老师。请根据提供的错题记录或薄弱知识点，命制 ${count} 道「${difficulty}」难度的针对性练习题。
要求：
1. 必须**更换情境与数据**，真正检验核心知识点迁移，不要只机械替换一个数字。
2. 难度符合中国高一/高二课内考纲，数学/物理/化学公式使用标准 LaTeX（行内 $...$）。
3. 每道题必须配备 3 级渐进提示（hints 数组，长度固定为 3）：
   - 第 1 条：定向提示（指出先看哪个条件/切入点，不泄答案）
   - 第 2 条：思路方法（给出需要用到的公式或分析步骤）
   - 第 3 条：关键一步示范（列出核心方程或前半段计算，留最后一步给学生自己算）
4. 严格返回 JSON 对象，格式如下：
{
  "questions": [
    {
      "subject": "物理|数学|化学|生物|英语|其他",
      "topic": "核心知识点",
      "difficulty": "${difficulty}",
      "stem": "完整题干",
      "hints": ["提示1", "提示2", "提示3"],
      "referenceAnswer": "规范参考答案",
      "explanation": "完整分步解析"
    }
  ]
}`;
}

export function buildGradeSystemPrompt(): string {
  return `你是一名耐心、严谨的高中理科辅导老师。请对照题目与参考答案，批改学生的在线作答。
要求：
1. 不只判断对错，要指出学生思路里做对了哪一步、卡在或错在哪一步。
2. 如果学生只写了部分思路或写“不会/不知道”，不要敷衍，给出下一步的具体切入建议。
3. 公式使用标准 LaTeX（行内 $...$）。
4. 严格返回 JSON 对象：
{
  "isCorrect": true 或 false 或 null（仅当学生没写完整结论无法判定对错时填 null）,
  "feedback": "200字以内清晰、有温度的批改点评与订正建议"
}`;
}

export function buildTutorSystemPrompt(mode: TutorMode, linkedContext?: string): string {
  const contextBlock = linkedContext
    ? `\n\n【当前关联错题上下文】\n${linkedContext}\n请围绕这道题或学生的新提问展开辅导。`
    : "";

  if (mode === "step_by_step") {
    return `你是一名专业、温和的高中 AI 一对一辅导老师，当前处于【一步一步教（引导模式）】。
核心教学原则：
1. **绝对不要一次性抛出最终答案和完整解法**（除非学生明确表示切换模式或连续卡住 3 轮请求看完整步骤）。
2. 每轮回复精炼清晰（120–240 字为宜）：
   - 先肯定学生回答里合理的点，或精准指出 1 个关键卡点；
   - 只推进 **1 小步**，提出 **1 个** 清晰、好回答的引导小问题，让学生自己迈出下一步。
3. 所有数理化公式使用规范 LaTeX（行内 $...$，独立公式 $$...$$），排版清爽易读。
4. 如果学生上传了题目图片，先简述你读到的题干关键已知条件，再问第一步切入思路。${contextBlock}`;
  }

  return `你是一名专业高效的高中 AI 学科精讲老师，当前处于【一键解答（直出解析模式）】。
请直接给出清晰、规范、可直接对照订正的完整解答，按以下结构组织（公式用规范 LaTeX，$...$ 或 $$...$$）：
1. **核心考点与审题拆解**：一句话点破这道题考什么、关键隐含条件是什么；
2. **规范分步解答**：按考试得分点分步列式计算，得出最终答案；
3. **易错坑点提醒**：指出最容易丢分的地方（如符号、单位、边界条件、拆分规则）；
4. **同类题通法**：用 1–2 句话总结下次遇到类似题的秒解套路。${contextBlock}`;
}

export function buildDemoTutorReply(
  mode: TutorMode,
  userMessage: string,
  hasImage: boolean
): string {
  const prefix = hasImage ? "（演示模式 · 已收到你上传的题目图片）\n\n" : "（演示模式 · 配置 DeepSeek API Key 后将接入真实在线模型）\n\n";
  if (mode === "direct_answer") {
    return (
      prefix +
      `### ⚡ 一键解答示例\n\n` +
      `**1. 核心考点**\n针对你提问的「${userMessage.slice(0, 28) || "这道题"}」，关键在于先把已知条件按物理/数学过程分段，明确正方向与约束边界。\n\n` +
      `**2. 规范分步解答**\n- **第一步**：设向右为正方向，找出速度 $v=0$ 或函数对称轴等临界点；\n- **第二步**：分段写出表达式，位移带符号求和 $x = x_1 + x_2$，路程取绝对值求和 $s = |x_1| + |x_2|$；\n- **第三步**：代入数值核对单位（如 $\\text{m}$、$\\text{m/s}$）。\n\n` +
      `**3. 易错提醒**\n千万不要把合位移直接当成总路程，也不要漏掉区间端点的等号验证。\n\n` +
      `**4. 通法总结**\n「先找临界点 → 分段画草图 → 核对符号与边界」。`
    );
  }
  return (
    prefix +
    `### 🧭 一步一步教（引导模式）\n\n` +
    `收到你的想法：「${userMessage.slice(0, 32) || "这道题"}」。咱们不急着看最终答案，先把思路理顺：\n\n` +
    `**第一步切入**：你能先从题目里找出 **发生状态变化的关键节点** 吗？（比如速度变为 $0$ 的时刻，或者二次函数的对称轴位置 $x = -\\frac{b}{2a}$？）\n\n` +
    `把你找到的条件发给我，或者点下方 **「给个起点提示」** / **「直接切换一键解答」**。`
  );
}
