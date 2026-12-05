import type {
  Difficulty,
  ErrorType,
  PenConvention,
  ScanScope,
  Subject,
  TutorMode,
} from "@/types/study";

export const VALID_SUBJECTS: Subject[] = ["物理", "数学", "化学", "生物", "英语", "其他"];

export const VALID_ERROR_TYPES: ErrorType[] = [
  "概念原理误解",
  "知识/词汇记忆模糊",
  "语法/固定搭配失误",
  "思路方法缺失",
  "审题/条件遗漏",
  "计算/推导失误",
  "图表/实验解读偏差",
  "表达/书写不规范",
  "粗心笔误",
  "待确认",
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

export function normalizeErrorType(input: unknown, subject?: Subject): ErrorType {
  const s = String(input || "").trim();
  if (VALID_ERROR_TYPES.includes(s as ErrorType)) return s as ErrorType;

  // 平滑兼容旧版 5 分类
  if (s === "概念误解") return "概念原理误解";
  if (s === "思路缺失") return "思路方法缺失";
  if (s === "计算失误") return "计算/推导失误";
  if (s === "审题偏差") return "审题/条件遗漏";
  if (s === "未知") return "待确认";

  if (/语法|搭配|介词|时态|语态|从句|冠词|词性|固定/.test(s)) return "语法/固定搭配失误";
  if (/词汇|拼写|记忆|背诵|遗忘|默写|单词|概念不清|记混/.test(s)) return "知识/词汇记忆模糊";
  if (/图表|图像|曲线|实验|装置|坐标|读图|表格/.test(s)) return "图表/实验解读偏差";
  if (/书写|格式|单位|规范|配平|化学式|步骤不完整/.test(s)) return "表达/书写不规范";
  if (/粗心|笔误|抄错|漏写|看漏小数/.test(s)) return "粗心笔误";
  if (/概念|原理|理解|定义|规律/.test(s)) return "概念原理误解";
  if (/思路|方法|不会|空白|切入/.test(s)) return "思路方法缺失";
  if (/算|符号|正负|推导|化简/.test(s)) return "计算/推导失误";
  if (/审题|看错|条件|范围|遗漏|题意/.test(s)) return "审题/条件遗漏";

  // 尽量不随意落入「待确认」：有明确学科但无法识别字眼时，优先归到合理大类
  if (!s || /未知|其他|待定|待确认/.test(s)) {
    if (subject === "英语") return "语法/固定搭配失误";
    return "待确认";
  }
  return "概念原理误解";
}

// 这些命令以 \f / \t / \r / \b / \n 开头，若在 JSON 字符串中只写了单反斜杠，原生 JSON.parse 会将其静默吞成控制字符
const LATEX_DANGEROUS_ESCAPE_CMDS = [
  "frac",
  "forall",
  "frown",
  "text",
  "textbf",
  "textit",
  "textrm",
  "times",
  "theta",
  "tan",
  "to",
  "top",
  "triangle",
  "tau",
  "tilde",
  "rightarrow",
  "Rightarrow",
  "rho",
  "right",
  "rceil",
  "rfloor",
  "beta",
  "bar",
  "begin",
  "binom",
  "boxed",
  "bullet",
  "bot",
  "neq",
  "ne",
  "nu",
  "nabla",
  "not",
  "natural",
  "nrightarrow",
];

const LATEX_RAW_DETECT_RE = new RegExp(
  `(?<!\\\\)\\\\(?:${LATEX_DANGEROUS_ESCAPE_CMDS.join("|")})(?![a-zA-Z])`
);

/**
 * 状态机级 JSON 修复器：
 * 1. 修复 JSON 字符串内未双写反斜杠的 LaTeX 命令（如 \alpha, \cdot, \, , \rightarrow, \text, \frac）
 * 2. 转义字符串内的裸换行/制表符
 * 3. 清理对象或数组末尾多余的逗号
 */
export function repairJsonString(raw: string): string {
  let out = "";
  let inString = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];

    if (!inString) {
      if (ch === '"') {
        inString = true;
      }
      out += ch;
      continue;
    }

    // 在字符串内部
    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }

    if (ch === "\n") {
      out += "\\n";
      continue;
    }
    if (ch === "\r") {
      out += "\\r";
      continue;
    }
    if (ch === "\t") {
      out += "\\t";
      continue;
    }

    if (ch === "\\") {
      const next = raw[i + 1];
      if (next === undefined) {
        out += "\\\\";
        continue;
      }

      if (next === '"' || next === "\\" || next === "/") {
        out += "\\" + next;
        i++;
        continue;
      }

      if (next === "u") {
        const hex = raw.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += "\\u" + hex;
          i += 5;
          continue;
        }
        out += "\\\\u";
        i++;
        continue;
      }

      if (next === "b" || next === "f" || next === "n" || next === "r" || next === "t") {
        const rest = raw.slice(i + 1);
        const matchedLatex = LATEX_DANGEROUS_ESCAPE_CMDS.find(
          (cmd) =>
            rest.startsWith(cmd) &&
            !/[a-zA-Z]/.test(rest[cmd.length] || "")
        );
        if (matchedLatex) {
          // 例如 \text / \frac / \rightarrow -> 补成双反斜杠，避免被吞成制表/换页/回车
          out += "\\\\" + next;
          i++;
          continue;
        }
        out += "\\" + next;
        i++;
        continue;
      }

      // 任何其他非法 JSON 转义（\alpha, \cdot, \,, \[, \(, \%, \_ 等）全部安全补齐为 \\
      out += "\\\\" + next;
      i++;
      continue;
    }

    out += ch;
  }

  // 清除对象或数组闭合前的尾随逗号（仅在引号外做安全匹配）
  return out.replace(/,\s*([}\]])/g, "$1");
}

function extractCandidateSlices(raw: string): string[] {
  const trimmed = raw.trim();
  const candidates: string[] = [trimmed];

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    candidates.unshift(fenced[1].trim());
  }

  const firstObj = trimmed.indexOf("{");
  const lastObj = trimmed.lastIndexOf("}");
  if (firstObj !== -1 && lastObj > firstObj) {
    candidates.push(trimmed.slice(firstObj, lastObj + 1));
  }

  const firstArr = trimmed.indexOf("[");
  const lastArr = trimmed.lastIndexOf("]");
  if (firstArr !== -1 && lastArr > firstArr) {
    candidates.push(trimmed.slice(firstArr, lastArr + 1));
  }

  return Array.from(new Set(candidates.filter(Boolean)));
}

/**
 * 容错提取模型返回的 JSON（兼容 markdown ```json 包裹、未转义 LaTeX 反斜杠与杂散前后文）
 */
export function extractJsonPayload<T = unknown>(raw: string): T {
  const slices = extractCandidateSlices(raw);

  for (const slice of slices) {
    const hasDangerLatex = LATEX_RAW_DETECT_RE.test(slice);
    if (!hasDangerLatex) {
      try {
        return JSON.parse(slice) as T;
      } catch {
        // 继续走 repairJsonString 修复
      }
    }
    try {
      const repaired = repairJsonString(slice);
      return JSON.parse(repaired) as T;
    } catch {
      // 尝试下一个候选片段
    }
  }

  throw new Error("AI 返回的数据格式解析异常，请点击重试或框选单道题再试。");
}

function describePenConvention(penConvention: PenConvention): string {
  if (penConvention === "blue_answer_red_correction") {
    return "笔迹颜色约定：蓝笔/深色手写为【学生原始作答】，红笔手写/圈叉为【订正或批改痕迹】，请严格区分，不要把红笔订正后的正确答案当作学生原答。";
  }
  if (penConvention === "no_color_distinction") {
    return "笔迹约定：图中未按颜色区分原答与订正，请结合涂改划线、批改红叉/对勾位置综合判断学生原答与订正痕迹。";
  }
  return "笔迹颜色约定（默认）：黑笔/铅笔手写为【学生原始作答】，红笔或蓝笔的改写、画叉、旁注为【订正或批改痕迹】。严禁把红笔订正后的正确词句/数值当作学生原始答案！";
}

export function buildDetectRegionsSystemPrompt(penConvention: PenConvention): string {
  return `你是一名专注高精度试卷版面切分的高中 AI 阅卷助手。用户上传了一张作业或试卷整页照片。
你的任务是**按「一道大题一个整块」的粗粒度切分版面**，输出每道完整大题的归一化包围盒 bbox（0 到 1 之间的小数），供前端在原图上盖出干净、不重叠、可点击的大题区域。

【核心硬规则：一道大题一块，严禁切碎！】
1. **整篇共用材料/短文题必须合并为 1 整块**：
   - 英语选词填空、短文填词、语法填空、完形填空、阅读理解（例如「A. 将方框中词语填入短文」含 36~42 题、「B. 根据汉语提示填词」含 43~49 题）：**整篇 A 题（含方框词库、短文全文与所有手写空）= 1 个大框；整篇 B 题 = 1 个大框**！绝对禁止把第 36、37、38…每个空拆成单独的小框！
2. **多小问/配图大题必须合并为 1 整块**：
   - 数理化生解答题、实验题、带 (1)(2)(3) 小问的综合题、带几何图/电路图/图表的题：必须把题干、配图、全部小问及对应解答批改区**合并为 1 个大框**，不要把 (1) 和 (2) 拆开！
3. 只有彼此完全独立、互不共享题干材料的单题（如独立单选第 3 题、第 7 题、第 13 题）才各自成 1 框。
4. 整页框之间**严禁大面积重叠**；一般一页试卷只需输出 **1～6 个清晰整块**。边缘被拍断只剩半行的残缺部分不要切出。
5. ${describePenConvention(penConvention)}
6. 坐标规范：bbox 为 [x, y, width, height]（0~1 比例），干净包裹该大题完整区域；indexLabel 用简短大题标签（如 "A 篇 (36-42)"、"B 篇 (43-49)"、"第 20 题"）；summary 写 12~25 字大题主题摘要。
7. statusGuess 只能是："wrong"（含错题/红叉）、"corrected"（有红/蓝笔订正痕迹）、"unanswered"（空白未作答）、"correct"（全部做对）、"unknown"。

严格返回标准 JSON 对象（不要输出额外说明）：
{
  "regions": [
    {
      "indexLabel": "A 篇 (36-42)",
      "bbox": [0.05, 0.12, 0.90, 0.36],
      "summary": "词汇运用短文填空（共7空）",
      "subject": "物理|数学|化学|生物|英语|其他",
      "statusGuess": "wrong|corrected|unanswered|correct|unknown",
      "hasRedMark": true
    }
  ]
}`;
}

export function buildScanSystemPrompt(
  subjectHint?: string,
  scanScope: ScanScope = "wrong_only",
  penConvention: PenConvention = "black_answer_red_correction",
  extraNote?: string
): string {
  const scopeRule =
    scanScope === "cropped_focus"
      ? `当前图片为学生选中或框出的一整道完整大题。
- 若图中只有 1 道小题，正常输出 1 条 items；
- 若图中是一道包含多个小题/多空的完整大题（如英语选词填空 A 篇 36~42 题、短文填词 B 篇 43~49 题，或含 (1)(2) 的数理大题），请**合并输出为 1 条结构清晰的大题解析（items 长度为 1）**：在 studentAnswer / correctionNote / correctAnswer 中按题号/空号分条列出，在 analysis 中逐条精讲做错或有红笔订正的小题，已做对的小题简略带过即可。忽略图片边缘被裁断的无关残缺文字。`
      : scanScope === "all"
        ? "请提取照片中所有完整可见的题目（无论对错），分别标注 isWrong。"
        : "【核心筛选硬约束】仅提取做错的题、带有红/蓝笔订正或批改记号（如 ×、画圈）的题、以及空白未作答的题。凡是明确打勾 ✓ 或作答完全正确的题一律跳过不输出！";

  const extraRule = extraNote?.trim()
    ? `\n【最高优先级筛选指令】用户明确要求：「${extraNote.trim()}」。请严格只输出符合该要求的题目，不符合的题目一律不要输出！`
    : "";

  return `你是一名严谨的中国高中全学科阅卷老师。用户会上传作业或试卷照片。
${scopeRule}${extraRule}

要求：
1. ${describePenConvention(penConvention)}
   - studentAnswer 只记录学生的原始作答（若空白未写填“未作答”；若只有红笔订正但原答被划掉，尽量辨认原答并注明）。
   - correctionNote 单独记录图片中可见的红/蓝笔订正内容、批改符号或旁注（没有则留空字符串 ""）。
2. 错因分类（errorType）必须从以下 9 个精细分类中选择最贴合的一项，**只要图片中有题目与作答/订正线索，严禁偷懒归为「待确认」**：
   - "概念原理误解"（物理规律、数学定义、化学/生物核心概念理解错）
   - "知识/词汇记忆模糊"（单词拼写、古诗文/生物化学知识点记忆混淆遗忘）
   - "语法/固定搭配失误"（英语介词搭配、时态语态、非谓语、从句引导词等）
   - "思路方法缺失"（完全不会切入、辅助线/临界点/解题模型没想到）
   - "审题/条件遗漏"（漏看隐含条件、区间端点、单位、提问方式如“第3s内”看成“前3s”）
   - "计算/推导失误"（代数变形、正负号、四则运算、移项解方程算错）
   - "图表/实验解读偏差"（函数图像、v-t图、电路图、实验装置或数据表格读错）
   - "表达/书写不规范"（离子方程式拆分错、单位漏写、英语大小写/词形变化、步骤格式丢分）
   - "粗心笔误"（思路全对但抄错数、字母笔误、选项涂错）
   - "待确认"（仅当图片完全空白无字且无法判断任何错因线索时使用）
3. 所有数学、物理、化学公式请用行内 $...$ 表示，**JSON 字符串中所有 LaTeX 反斜杠必须双写**（例如 "$v_0=-4\\\\,\\\\text{m/s}$"、"$\\\\frac{1}{2}$"、"$\\\\rightarrow$"），不要使用 \\[...\\] 或 \\(...\\)。
4. 严格返回 JSON 对象，不要输出任何额外说明：
{
  "items": [
    {
      "subject": "物理|数学|化学|生物|英语|其他",
      "topic": "具体知识点（如：动词短语与介词搭配 / 匀变速直线运动换向）",
      "stem": "完整题干（含必要条件与设问）",
      "studentAnswer": "仅填学生原始作答（黑笔/铅笔），未写填“未作答”",
      "correctionNote": "红/蓝笔订正或批改痕迹（无则填 ""）",
      "correctAnswer": "规范参考答案",
      "analysis": "清晰简明的分步解析",
      "errorType": "必须从上述9大精细分类中选择其一",
      "errorReason": "结合学生原答精准指出错因卡点",
      "isWrong": true
    }
  ]
}
${subjectHint && subjectHint !== "自动识别" ? `学科参考提示：本页学科倾向为「${subjectHint}」，请结合图片实际内容核实。` : ""}`;
}

export function buildGenerateSystemPrompt(count: number, difficulty: Difficulty): string {
  return `你是一名资深中国高中学科命题老师。请根据提供的错题记录或薄弱知识点，命制 ${count} 道「${difficulty}」难度的针对性练习题。
要求：
1. 必须**更换情境与数据**，真正检验核心知识点迁移，不要只机械替换一个数字。
2. 难度符合中国高一/高二课内考纲，公式统一用行内 $...$，**JSON 字符串内所有 LaTeX 反斜杠必须双写**（例如 "$\\\\frac{1}{2}$"、"$\\\\text{m/s}$"），不要输出 \\[...] 或 \\(...)。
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
  return `你是一名耐心、严谨的高中理科与英语辅导老师。请对照题目与参考答案，批改学生的在线作答。
要求：
1. 不只判断对错，要指出学生思路里做对了哪一步、卡在或错在哪一步。
2. 如果学生只写了部分思路或写“不会/不知道”，不要敷衍，给出下一步的具体切入建议。
3. 公式用行内 $...$，**JSON 字符串内所有 LaTeX 反斜杠必须双写**（如 "$\\\\text{m/s}$"）。
4. 严格返回 JSON 对象：
{
  "isCorrect": true 或 false 或 null（仅当学生没写完整结论无法判定对错时填 null）,
  "feedback": "200字以内清晰、有温度的批改点评与订正建议"
}`;
}

const DIAGRAM_PROMPT_BLOCK = `
【公式与理科原理示意图输出规范】
1. 数学/物理/化学公式统一优先使用 $...$（行内）与 $$...$$（独立公式）。
2. 当讲解**数学函数/导数图像、物理 v-t / x-t / a-t 运动图像**等需要精确坐标系的题目时，请附带一个 \`\`\`plot 代码块（纯 JSON，前端会自动绘制高清可放大坐标系与阴影面积）：
\`\`\`plot
{
  "title": "标题，如：v-t 速度-时间图像",
  "xLabel": "t / s",
  "yLabel": "v / (m/s)",
  "xRange": [0, 5],
  "yRange": [-4, 6],
  "series": [
    { "label": "v(t)", "color": "#007aff", "points": [[0, -4], [2, 0], [5, 6]], "fillToZero": true }
  ],
  "annotations": [{ "x": 2, "y": 0, "text": "换向 t=2s" }]
}
\`\`\`
（若为连续函数曲线，可在 series 中使用 "expr": "x^2 - 2*x + 3" 代替 points。）
3. 当讲解**受力分析、斜面滑块、电路图、几何辅助线、化学实验装置、生物过程流程图**等结构原理时，请附带一个简洁清晰的 \`\`\`svg 代码块（viewBox="0 0 560 280"，白底深色线条，核心矢量箭头或部件带中文标注）。`;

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
3. 必要时可附带一张小巧的原理草图（svg 或 plot）帮助学生理解空间或运动关系，但图中不要剧透最终计算答案。
${DIAGRAM_PROMPT_BLOCK}${contextBlock}`;
  }

  return `你是一名专业高效的高中 AI 学科精讲老师，当前处于【一键解答（直出解析模式）】。
请直接给出清晰、规范、可直接对照订正的完整解答，按以下结构组织：
1. **核心考点与审题拆解**：一句话点破这道题考什么、关键隐含条件是什么；
2. **原理图解 / 过程可视化**（理科强烈建议附带 \`\`\`plot 或 \`\`\`svg 原理示意图）；
3. **规范分步解答**：按考试得分点分步列式计算，得出最终答案；
4. **易错坑点提醒**：指出最容易丢分的地方（如符号、单位、边界条件、固定搭配）；
5. **同类题通法**：用 1–2 句话总结下次遇到类似题的秒解套路。
${DIAGRAM_PROMPT_BLOCK}${contextBlock}`;
}

export function buildDemoTutorReply(
  mode: TutorMode,
  userMessage: string,
  hasImage: boolean
): string {
  const prefix = hasImage
    ? "（演示模式 · 已收到你上传的题目图片）\n\n"
    : "（演示模式 · 配置 DeepSeek API Key 后将接入真实在线模型）\n\n";
  if (mode === "direct_answer") {
    return (
      prefix +
      `### ⚡ 一键解答示例\n\n` +
      `**1. 核心考点**\n针对你提问的「${userMessage.slice(0, 28) || "这道题"}」，关键在于先把已知条件按物理/数学过程分段，明确正方向与临界换向点。\n\n` +
      `**2. 过程图像示意**\n\n` +
      "```plot\n" +
      JSON.stringify(
        {
          title: "匀变速直线运动 v-t 换向示意",
          xLabel: "t / s",
          yLabel: "v / (m/s)",
          xRange: [0, 5],
          yRange: [-5, 7],
          series: [
            {
              label: "v(t)",
              color: "#007aff",
              points: [
                [0, -4],
                [2, 0],
                [5, 6],
              ],
              fillToZero: true,
            },
          ],
          annotations: [{ x: 2, y: 0, text: "换向时刻 t=2s" }],
        },
        null,
        2
      ) +
      "\n```\n\n" +
      `**3. 规范分步解答**\n- **第一步**：找出速度 $v=0$ 的临界点（例如 $t=2\\,\\text{s}$）；\n- **第二步**：分段算面积，位移带符号求和 $x = x_1 + x_2$，路程取绝对值求和：\n\\[\ns = |x_1| + |x_2| = 4 + 9 = 13\\,\\text{m}\n\\]\n- **第三步**：代入数值核对单位（如 $\\text{m}$、$\\text{m/s}$）。\n\n` +
      `**4. 易错提醒**\n千万不要把合位移直接当成总路程，也不要漏掉区间端点的等号验证。\n\n` +
      `**5. 通法总结**\n「先找临界点 → 画 v-t 或草图 → 核对符号与边界」。`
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
