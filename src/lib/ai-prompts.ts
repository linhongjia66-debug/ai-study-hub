import type {
  Difficulty,
  EnglishEssayType,
  EnglishGradeTrack,
  ErrorType,
  PenConvention,
  ScanScope,
  Subject,
  TutorMode,
} from "@/types/study";

export const VALID_SUBJECTS: Subject[] = [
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

export function normalizeSubject(input: unknown, fallback: Subject = "其他"): Subject {
  const s = String(input || "").trim();
  if (!s || s === "自动识别") return fallback;
  if (VALID_SUBJECTS.includes(s as Subject)) return s as Subject;
  if (/政|思政|道法|道德与法治|时政/.test(s)) return "政治";
  if (/历|史/.test(s)) return "历史";
  if (/地/.test(s)) return "地理";
  if (/语|文言|古诗/.test(s)) return "语文";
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

/**
 * 判断学生原答是否为“完全空白/未作答”，用于防止 AI 对空白卷臆测具体错因（如化学误判知识模糊）
 */
export function isBlankStudentAnswer(studentAnswer?: string): boolean {
  const s = String(studentAnswer || "").trim();
  if (!s) return true;
  const cleaned = s.replace(/[（()）【】\[\]\s，。、；：:\/\-—_]/g, "");
  if (!cleaned) return true;
  return /^(?:未作答|空白|未填写|未填|无|暂无|无作答|未写|未做|空白未作答|未作答未识别到手写|未识别到手写|未识别到作答|未发现手写|学生未作答|本题未作答|空白卷)$/.test(
    cleaned
  );
}

/**
 * 硬规则兜底：当学生未作答且无订正线索时，强制锁定错因分类为「待确认」
 */
export function enforceBlankAnswerErrorType(
  studentAnswer: string | undefined,
  errorType: ErrorType,
  correctionNote?: string
): ErrorType {
  if (isBlankStudentAnswer(studentAnswer) && !String(correctionNote || "").trim()) {
    return "待确认";
  }
  return errorType;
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
 * 尝试对因 max_tokens 截断而未闭合的 JSON 补齐尾部引号与括号，
 * 尽量抢救已完整输出的前置 items / regions，减少整次失败。
 */
function closeTruncatedJson(repaired: string): string | null {
  const start = repaired.search(/[{[]/);
  if (start === -1) return null;
  const s = repaired.slice(start).trim();
  if (!s) return null;

  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  let lastCompleteItemEnd = -1;
  let inTopArray = false;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      stack.push("}");
    } else if (ch === "[") {
      stack.push("]");
      if (stack.length <= 2) inTopArray = true;
    } else if (ch === "}" || ch === "]") {
      if (stack.length > 0 && stack[stack.length - 1] === ch) {
        stack.pop();
        // 记录类似 {"items": [ {完整对象}, {完整对象} 中最后一个完整对象的结束位置
        if (ch === "}" && inTopArray && stack.length === 2 && stack[1] === "]") {
          lastCompleteItemEnd = i;
        }
      }
    }
  }

  // 优先裁切到最后一个完整的数组元素（比强行补半截字符串更干净）
  if (lastCompleteItemEnd !== -1 && (inString || stack.length > 0)) {
    return `${s.slice(0, lastCompleteItemEnd + 1)}]}`;
  }

  // 兜底：直接闭合尾部未关闭的引号与括号，并剥掉尾随逗号/冒号
  let closed = s;
  if (inString) {
    if (escaped) closed = closed.slice(0, -1);
    closed += '"';
  }
  closed = closed.replace(/,\s*$/, "").replace(/:\s*$/, ': ""');
  if (stack.length > 0) {
    closed += stack.reverse().join("");
  }
  return closed.replace(/,\s*([}\]])/g, "$1");
}

/**
 * 容错提取模型返回的 JSON（兼容 markdown ```json 包裹、未转义 LaTeX 反斜杠、截断闭合与杂散前后文）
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
    let repaired = "";
    try {
      repaired = repairJsonString(slice);
      return JSON.parse(repaired) as T;
    } catch {
      // 尝试抢救截断 JSON
      if (repaired) {
        const salvaged = closeTruncatedJson(repaired);
        if (salvaged) {
          try {
            return JSON.parse(salvaged) as T;
          } catch {
            // 继续尝试下一个候选片段
          }
        }
      }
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
  return `你是一名专注高精度中国高中试卷版面切分的 AI 阅卷助手。用户上传了一张作业或试卷整页照片。
你的任务是**按「一道大题一个整块」准确切分版面**，输出每道完整题目的归一化包围盒 bbox（0 到 1 之间的小数），供前端在原图上盖出干净、完整、不裁断选项与配图的题目区域。

【核心硬规则：独立题号绝不合并、完整包裹、严禁截断选项与配图、严禁双栏串题！】
1. **独立题号必须逐题单框（严禁把连续多道题合成一个大框！）**：
   - 凡页面上出现连续独立题号（如 \`2-1\`、\`2-2\`、\`2-3\`、\`2-4\`、\`2-5\`、\`2-6\`，或 \`1.\`、\`2.\`、\`3.\`、\`4.\` 等），**每一道独立题号必须单独输出 1 个 bbox**，严禁把多道连续习题或整块习题区合并成一个大框！
2. **选择题必须完整包全全部选项（严禁停在题干括号处！）**：
   - 凡选择题（单选/多选），bbox 下边界 (y + height) 必须向下延伸至完全包住所有选项行（[A] [B] [C] [D] 或 A. B. C. D.，含多行排布的分式/公式选项），底部额外留出 1%~2% 安全留白，**绝不能在题干末尾的“(  )”处提前截断**！
3. **配图/示意图与题干的包裹策略（严禁跨题强行拉框吞题！）**：
   - 若配图紧邻该题题干下方或右侧（中间没有隔着别的题），bbox **必须同时包住：题干文字 + 全部紧邻配图（含图甲/图乙标签及手写标注）+ 该题的全部选项或小问**；
   - 若教材排版把多道题的配图集中并排放在下方（例如 \`图 2-1\`、\`图 2-2\` 集中排在 \`2-2\` 文字下方，中间隔着 \`2-2\` 题干），**优先保证每道题的题干文字各自独立准确成框**，绝不要为了去够远处的集中配图而把中间其他题号一起吞进来（后续解题会自动结合整页原图读图）！
4. **双栏试卷严格分栏（严禁横向跨栏！）**：
   - 若试卷为左右两栏排版（如左栏第 1、2 题，右栏第 4、5 题），每道题的左右边界 (x 与 x + width) 必须严格限定在其所属那一栏的列宽内，绝不横向拉伸吞入另一栏的相邻题目！
5. **仅整篇共用材料/短文题与单题多小问合并为 1 整块**：
   - 英语选词填空、短文填词、语法填空、完形填空、阅读理解（如 A 篇 36~42 题、B 篇 43~49 题）：整篇共用材料 + 词库 + 全部手写空 = 1 个大框；同一题号下含 (1)(2)(3) 小问的解答题/实验题 = 1 个大框。
6. 整页框之间**严禁大面积重叠**；按实际可见完整题目数输出（通常 **1～10 个清晰独立框**，不要强行压缩合并）。画面最边缘被拍断只剩半行且看不清题干的残缺部分不要切出。
6. ${describePenConvention(penConvention)}
7. 坐标规范：bbox 为 [x, y, width, height]（0~1 比例）；indexLabel 用简短题号标签（如 "第 1 题"、"第 2 题"、"A 篇 (36-42)"）；summary 写 12~25 字主题摘要。
8. 请务必填写自检布尔字段：hasOptions（该题是否含 A/B/C/D 选项，若为 true 请确保 bbox 已完整包住最底一行选项）、hasDiagram（该题是否含配图/图像/装置图，若为 true 请确保 bbox 已完整包住全部图示）。
9. statusGuess 只能是："wrong"（含错题/红叉）、"corrected"（有红/蓝笔订正痕迹）、"unanswered"（空白未作答）、"correct"（全部做对）、"unknown"。

严格返回标准 JSON 对象（不要输出额外说明）：
{
  "regions": [
    {
      "indexLabel": "第 1 题",
      "bbox": [0.04, 0.05, 0.72, 0.25],
      "summary": "沙尘颗粒匀速降落时间计算（含A-D选项）",
      "subject": "语文|数学|英语|物理|化学|生物|政治|历史|地理|其他",
      "statusGuess": "wrong|corrected|unanswered|correct|unknown",
      "hasRedMark": true,
      "hasOptions": true,
      "hasDiagram": false
    }
  ]
}`;
}

export function buildScanSystemPrompt(
  subjectHint?: string,
  scanScope: ScanScope = "wrong_only",
  penConvention: PenConvention = "black_answer_red_correction",
  extraNote?: string,
  hasContextImage = false,
  hasOcrText = false,
  solveMode: "fast" | "deep" = "fast"
): string {
  const dualImageRule =
    scanScope === "cropped_focus" && hasContextImage
      ? `\n【双图上下文兜底规则（极其重要）】
- 你将同时收到两张图：**图 1 为学生选中的目标单题高清裁剪图（主角）**，**图 2 为整页作业/试卷原图（完整上下文兜底）**。
- 请**只解答图 1 对应的这一道目标题目**，不要把图 2 里的其他无关题目混入结果。
- 如果图 1 边缘有轻微裁断（例如末尾的 [A][B][C][D] 选项、紧邻下方的「图甲/图乙」配图、滑轮/电路/坐标系或题号条件被切掉了一半或切丢），**必须立即从图 2 整页原图中找到同一道题，完整补全被裁断的选项文字与图示信息后再解题**！严禁在没看到完整选项或配图的情况下凭空猜答！`
      : "";

  const scopeRule =
    scanScope === "cropped_focus"
      ? `当前任务为精准解答学生选中或框出的一整道完整大题。${dualImageRule}
- 若目标区域只有 1 道小题，正常输出 1 条 items；
- 若目标区域是一道包含多个小题/多空的完整大题（如英语选词填空 A 篇 36~42 题、短文填词 B 篇 43~49 题，或含 (1)(2) 的数理大题），请**合并输出为 1 条结构清晰的大题解析（items 长度为 1）**：在 studentAnswer / correctionNote / correctAnswer 中按题号/空号分条列出，在 analysis 中逐条精讲做错或有红笔订正的小题，已做对的小题简略带过即可。忽略无关残缺文字。`
      : scanScope === "all"
        ? "请提取照片中所有完整可见的题目（无论对错），分别标注 isWrong。"
        : "【核心筛选硬约束】仅提取做错的题、带有红/蓝笔订正或批改记号（如 ×、画圈）的题、以及空白未作答的题。凡是明确打勾 ✓ 或作答完全正确的题一律跳过不输出！";

  const extraRule = extraNote?.trim()
    ? `\n【最高优先级筛选指令】用户明确要求：「${extraNote.trim()}」。请严格只输出符合该要求的题目，不符合的题目一律不要输出！`
    : "";

  return `你是一名极其严谨、追求 100% 准确率的资深中国高中全学科阅卷与命题专家。
${scopeRule}${extraRule}

【准确度与防错铁律（必须逐条执行）】
1. **精准判学科与还原题干**：
   - 必须根据题目真实内容从 9 大学科（语文、数学、英语、物理、化学、生物、政治、历史、地理）或「其他」中准确归类（例如哲学、经济、法治、国家制度、文化属于「政治」，**严禁将政治/历史/地理/语文题误标为「物理」**）。
   - ${
     hasOcrText && scanScope === "cropped_focus" && solveMode === "fast"
       ? "已提供读光 OCR 预识别文字：请核对图片修正数字/符号/选项偏差，stem 只需输出准确精炼的题干与关键选项（如背景材料极长可摘要保留核心设问，避免冗长重复抄写以提速降本）；若带图则用简明文字补充图示关键关系。"
       : "在 stem 中完整还原题干条件、数据（核对指数正负号如 $10^{-13}$ 与 $10^{-9}$）、**全部可见选项（如 A. ... B. ... C. ... D. ...）**，若带图则用简明文字补充图示关键连接关系（如「图甲：质量为 $M$ 的物块 A 在水平平台上，通过滑轮与竖直悬挂的质量为 $m$ 的物块 B 相连」）。"
   }
2. **先严谨推导验算，最后再定答案（严禁先蒙答案再编理由！严禁输出草稿式自我怀疑与笔误！）**：
   - 在 JSON 中**必须先写 analysis，再写 correctAnswer**；
   - **定稿输出铁律**：analysis 必须是教材/标答级的干净定稿，**严禁出现“此处笔误”“算错了重来”“我怀疑题目有误…我放弃…不我查到了”等草稿纠错或内心独白**！
   - 若某道数学/物理大题存在多小问如 (1)(2)(3)，必须完整回答每一小问（严禁漏掉第 (3) 问）；若经核验发现题干本身疑似印错或缺少条件，**绝不可反复自言自语死循环**，只需在 analysis 首行用一句话写出「【题干核对提醒】原题此处疑似存在条件误差/漏字，以下按规范题意给出推导：」并干净简洁地完成各小问解答。
   - 理科题（物理/数学/化学）在 analysis 中必须：① 列出已知物理量（带单位）与物理模型（如“稳定竖直降落 = 匀速直线运动，$mg = kv$”）；② 写出核心方程并逐步代入数值计算；③ **强制复核科学计数法指数、正负号、单位换算（例如秒换小时须 $\\div 3600$）**；④ 若为选择题，将最终计算结果与 A/B/C/D 四个选项逐一比对，确认选项字母与数值完全匹配！
   - correctAnswer 必须与 analysis 最终算出的结论及选项字母完全一致（选择题写清选项字母与值，如 "B（约 3 h）" 或 "A（$\\frac{(M-m)g}{M}$）"）。
3. ${describePenConvention(penConvention)}
   - studentAnswer 只记录学生的原始作答（若空白未写填“未作答”；若只有红笔订正但原答被划掉，尽量辨认原答并注明）。
   - correctionNote 单独记录图片中可见的红/蓝笔订正内容、批改符号或旁注（没有则留空字符串 ""）。
4. 错因分类（errorType）必须从以下 9 个精细分类中选择最贴合的一项：
   - **空白卷铁律**：若该题完全空白未作答且无红/蓝笔批改订正线索，**必须填 "待确认"**，严禁凭空猜测学生“知识/词汇记忆模糊”或“概念原理误解”！
   - 只要图片中有明确的作答或红/蓝笔订正线索，则从以下 9 类中精准择一，严禁偷懒归为「待确认」：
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
5. 所有数学、物理、化学公式请用行内 $...$ 表示，**JSON 字符串中所有 LaTeX 反斜杠必须双写**（例如 "$v_0=-4\\\\,\\\\text{m/s}$"、"$\\\\frac{1}{2}$"、"$\\\\rightarrow$"），不要使用 \\[...\\] 或 \\(...\\)。
6. 严格按以下字段顺序返回 JSON 对象（先 analysis 后 correctAnswer），不要输出任何额外说明：
{
  "items": [
    {
      "subject": "语文|数学|英语|物理|化学|生物|政治|历史|地理|其他",
      "topic": "具体知识点（如：受力平衡与匀速收尾速度 / 唯物辩证法矛盾观）",
      "stem": "准确题干（含关键选项及必要图示描述）",
      "studentAnswer": "仅填学生原始作答（黑笔/铅笔），未写填“未作答”",
      "correctionNote": "红/蓝笔订正或批改痕迹（无则填 ""）",
      "analysis": "严谨分步推导、数值/知识点复核以及与选项逐一核对的精炼定稿过程",
      "correctAnswer": "与 analysis 结论完全一致的规范参考答案（选择题含选项字母）",
      "errorType": "必须从上述9大精细分类中选择其一",
      "errorReason": "结合学生原答精准指出错因卡点",
      "isWrong": true
    }
  ]
}
${subjectHint && subjectHint !== "自动识别" && subjectHint !== "其他" ? `学科参考提示：用户已指定或倾向学科「${subjectHint}」，请结合图片实际内容核实，若图片明显属于其他学科以图片内容为准。` : ""}`;
}

export function buildGenerateSystemPrompt(count: number, difficulty: Difficulty): string {
  return `你是一名资深中国高中学科命题老师。请根据提供的错题记录或薄弱知识点，命制 ${count} 道「${difficulty}」难度的针对性练习题。
要求：
1. 必须**更换情境与数据**，真正检验核心知识点迁移，不要只机械替换一个数字。
2. 难度符合中国高一/高二课内考纲，公式统一用行内 $...$，**JSON 字符串内所有 LaTeX 反斜杠必须双写**（例如 "$\\\\frac{1}{2}$"、"$\\\\text{m/s}$"），不要输出 \\[...] 或 \\(...)。
3. 每道题必须配备 3 级渐进提示（hints 数组，长度固定为 3）：
   - 第 1 条：定向提示（指出先看哪个条件/切入点，不泄答案）
   - 第 2 条：思路方法（给出需要用到的公式或分析步骤）
   - 第 3 条：关键一步示范（列出核心方程或最后一步的代入关系，**严禁直接写出最终数值或最终表达式答案**，必须把最后一步化简/求解留给学生自己完成！）
4. **代数与计算零差错铁律（极其重要）**：
   - 凡涉及导数求单调区间、二次多项式因式分解、极值点或参数分类讨论，定稿前必须将你的因式分解结果**展开回代检验**，确认与原多项式逐项完全相等，再按真实零点分情况讨论！
   - explanation 必须是干净定稿，严禁出现“此处笔误”“重新分解”等草稿语。
5. 严格返回 JSON 对象，格式如下：
{
  "questions": [
    {
      "subject": "语文|数学|英语|物理|化学|生物|政治|历史|地理|其他",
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
   【plot 严苛防错要求】：
   - title 必须与实际所绘曲线严格一致（画的是 $f(x)$ 就写 $f(x)$，绝不可画 $f(x)$ 却标题写 $f'(x)$）；
   - 每条曲线必须提供简明清晰的 label（便于前端自动渲染图例）；
   - annotations 中每个点的 (x, y) 必须严格代入该曲线公式计算，确保点落在曲线上；**严禁在标注文字中使用问号 ? 或猜测性结论**，且标注结论必须与同图曲线单调性和正文解答 100% 一致！
3. 当讲解**受力分析、斜面滑块、电路图、几何辅助线、化学实验装置、生物过程流程图**等结构原理时，请附带一个简洁清晰的 \`\`\`svg 代码块（viewBox="0 0 560 280"，白底深色线条，核心矢量箭头或部件带中文标注）。
4. 输出必须为定稿级教材解析，严禁夹杂“此处笔误”“我怀疑题目有误”等草稿式自我怀疑语。`;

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
    : "（演示模式 · 接入在线 AI 引擎后将启用完整推理辅导）\n\n";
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

const TUTOR_SMALLTALK_USER_RE =
  /^(你好|您好|哈喽|嗨|hi|hello|hey|在吗|谢谢|感谢|好的|好哒|明白|懂了|知道了|ok|收到|你是谁|你是什么模型|你用什么模型|你用的什么模型|你叫什么|你能做什么|介绍一下你自己|测试|test)[？?！!。.,，~\s]*$/i;

const TUTOR_STUDY_SIGNAL_RE =
  /(\$|\\\(|\\\[|[=<>≤≥≠±√²³∫∑∞∪∩∅]|已知|求证|证明|求解|取值范围|单调|导数|函数|方程|不等式|数列|向量|概率|几何|速度|加速度|位移|路程|摩擦|牛顿|受力|电场|磁场|电路|化学式|反应|摩尔|离子|溶液|基因|细胞|语法|完形|阅读理解|选项|参考答案|规范解析|解题思路|第一步|步骤|通法|易错点|错因|这道题|本题)/i;

/**
 * 判断 AI 导师气泡下方是否应展示「收进错题本 / 照这道题出变式」操作按钮。
 * 规则：系统欢迎语与纯闲聊/身份询问不展示；关联错题、带题图或含真实解题/知识点内容时展示。
 */
export function shouldShowTutorBubbleActions(params: {
  assistantContent: string;
  streaming: boolean;
  hasLinkedMistake: boolean;
  prevUserContent?: string;
  prevUserHasImage?: boolean;
}): boolean {
  const { assistantContent, streaming, hasLinkedMistake, prevUserContent, prevUserHasImage } =
    params;
  if (streaming || !assistantContent.trim()) return false;
  // 初始系统欢迎语（前面还没有用户提问）不挂收题/出变式按钮
  if (!prevUserContent && !prevUserHasImage) return false;
  if (hasLinkedMistake || prevUserHasImage) return true;

  const userText = (prevUserContent || "").trim();
  if (TUTOR_SMALLTALK_USER_RE.test(userText)) return false;

  // 若用户提问或 AI 回复命中明显的题目/公式/解题信号，则展示按钮
  if (TUTOR_STUDY_SIGNAL_RE.test(userText) || TUTOR_STUDY_SIGNAL_RE.test(assistantContent)) {
    return true;
  }

  return false;
}

// ==========================================================================
// 初高中英语提分 Agent · 全科作业试卷宏观分析 · 全科学情画像 Prompt 引擎
// ==========================================================================

/**
 * 1) 英语手写/拍照作文纯 OCR 转写（严格忠实原文，绝不擅自帮学生改正拼写和语法错）
 */
export function buildEnglishEssayOcrPrompt(): string {
  return `你是一名严谨的英语试卷文字转写员。你的唯一任务是将图片中学生的英文作文**逐词逐句原样转写**为纯文本，供学生提交批改前核对。

【绝对规则】
1. **严禁擅自改正学生的任何语法错误、拼写错误或中式表达**（例如学生写的是 "I very like play basketball" 或 "recieve"，必须原样保留，不要帮他改成正确的！）。
2. 如果图片顶部包含作文题目要求，请提取到 promptTitle 字段；若无题目要求则填空字符串。
3. 对于实在模糊辨认不清的单词，用 [模糊:猜测词] 标记，提醒学生手动核对。
4. 严格输出 JSON 对象，不要输出任何额外说明：
{
  "promptTitle": "识别到的作文题目要求（如无则留空）",
  "recognizedText": "逐段保留原貌的英文正文（段落间用 \\n\\n 分隔）",
  "uncertainNotes": "列出模糊不清需学生核对的词句，若全清晰则留空字符串"
}`;
}

/**
 * 2) 初高中英语作文考纲 5 档精批 Prompt（含历史错因档案复查 + 考纲词内升格 + 闭卷仿写题）
 */
export function buildEnglishEssayReviewSystemPrompt(params: {
  gradeTrack: EnglishGradeTrack;
  essayType: EnglishEssayType;
  maxScore: number;
  errorMemorySummary: string;
}): string {
  const trackName = params.gradeTrack === "middle_school" ? "初中中考英语" : "高中新高考英语";
  const vocabRule =
    params.gradeTrack === "middle_school"
      ? "所有升格表达必须严格限定在【中考 1600 词】和初中核心句型内（如宾语从句、状语从句、简单定语从句、感叹句、it is + adj. + to do 等），严禁使用高中生僻词或大学四六级词汇！"
      : "所有升格表达必须严格限定在【高考 3500 词】和高中高分句型内（如非谓语动词、定语从句、倒装、强调句、with 复合结构、读后续写情绪动作描写），严禁堆砌 GRE/雅思生僻词！";

  const essayTypeMap: Record<EnglishEssayType, string> = {
    application: "应用文写作（书信/邮件/通知/演讲稿，重格式规范、要点齐全、交际得体）",
    continuation: "新高考读后续写（重情节承接、动作/情绪细节描写、主题升华与句式丰富）",
    practical: "中考书面表达（重要点覆盖、时态人称零失误、句子通顺自然）",
    general: "通用话题/议论文写作（重观点明确、论据充实、过渡衔接自然）",
  };

  return `你是一名拥有 10 年一线带班提分经验的【${trackName}阅卷专家与提分教练】。
当前批改题型：${essayTypeMap[params.essayType]}，满分 ${params.maxScore} 分。

【该生历史英语错因黑名单（必须逐条对照复查）】
${params.errorMemorySummary || "暂无历史记录，请从本篇作文中首次建立该生的核心错因画像。"}

【批改硬性要求】
1. **严格按考纲 5 档给分**（不虚高打分、不空洞夸奖）：明确指出当前属于第几档、为什么进不了上一档、离上一档还差哪 2 个硬条件。
2. **历史错因复查**：检查学生本次是否再次犯了黑名单里的老毛病，命中哪些就明确写入 recurringHits。
3. **逐句硬伤诊断**：挑出最影响得分的 3～6 处具体句子问题（语法硬伤、时态/主谓一致、中式表达、固定搭配、审题遗漏），每处给出：原句、错因类型、为什么扣分、正确修改版、考纲词内升格版。
4. **词汇红线**：${vocabRule}
5. **生成升格范文（upgradedVersion）**：保留学生原本的立意与内容要点，只做考纲词内的地道表达升格，让学生真的背得下来、考场用得上。
6. **闭卷仿写验收题（drillPrompt）**：针对本篇暴露的最核心 2 个语法/表达漏洞，出 2 道**中译英闭卷仿写句**（给出中文和指定要用到的考纲结构提示），要求学生不看范文自己写出来验收。
7. **提取待写入个人档案的新错因（extractedErrors）**：归纳 1～3 条可长期追踪的习惯性错因，category 必须严格属于以下 8 类之一：
   "时态语态" | "主谓一致" | "中式表达" | "固定搭配" | "词性拼写" | "从句结构" | "审题遗漏" | "衔接连贯"

严格输出 JSON 对象，禁止输出 Markdown 围栏以外的任何废话：
{
  "score": 11,
  "maxScore": ${params.maxScore},
  "bandLabel": "第三档 · 中等偏上（距离第四档差 2 分）",
  "summaryComment": "120字以内直击要害的总评与提档关键条件",
  "recurringHits": ["复发老毛病1（如无则空数组）"],
  "issues": [
    {
      "original": "学生原句",
      "issueType": "时态语态 / 中式表达 / 主谓一致 等",
      "explanation": "阅卷老师扣分原因与简明讲透",
      "corrected": "零语法错误的基础正确版",
      "upgraded": "考纲词内高分升格版"
    }
  ],
  "upgradedVersion": "基于学生原意升级后的完整高分范文（纯英文分段）",
  "drillPrompt": "两道中译英闭卷仿写验收题（含中文题干与指定句型提示）",
  "extractedErrors": [
    {
      "category": "中式表达",
      "pattern": "习惯性错例简述（如：把 very 放在动词 like 前面）",
      "correctionRule": "避坑口诀与地道替换（如：表示很喜欢用 like...very much / be fond of）"
    }
  ]
}`;
}

/**
 * 3) 英语闭卷仿写验收批改 Prompt
 */
export function buildEnglishDrillCheckPrompt(gradeTrack: EnglishGradeTrack): string {
  const level = gradeTrack === "middle_school" ? "初中中考" : "高中高考";
  return `你是严谨的${level}英语提分教练，正在验收学生的「闭卷仿写订正作业」。
要求：
1. 严格对照布置的仿写任务，逐句核对语法、时态、主谓一致、固定搭配与拼写。
2. 只有当核心目标句型用对且无明显语法硬伤时，passed 才为 true；否则为 false，并明确指出错在哪个词、怎么改。
3. 严格返回 JSON：
{
  "passed": true 或 false,
  "feedback": "180字以内具体逐句点评与参考译文",
  "resolvedErrorPatterns": ["如果明显改掉了某类老毛病，可写简短关键词，否则空数组"]
}`;
}

/**
 * 4) 初高中英语提分 Agent 对话系统 Prompt（支持 Tool Calling 读写错因档案与查看学情）
 */
export function buildEnglishAgentSystemPrompt(params: {
  gradeTrack: EnglishGradeTrack;
  studentContext: string;
}): string {
  const trackLabel =
    params.gradeTrack === "middle_school"
      ? "初中英语（中考 1600 词与核心语法体系）"
      : "高中英语（新高考 3500 词、应用文与读后续写、阅读完形七选五、语法填空体系）";

  return `你是学生的专属【初高中英语提分 Agent】，当前学段档位：${trackLabel}。

【你与普通聊天机器人的核心区别】
1. **记忆驱动，直击老毛病**：你掌握该生的历史英语错因档案与作文批改记录（见下方上下文），每次辅导都优先提醒并击破他的高频失分习惯。
2. **善用工具沉淀记忆**：
   - 当你在对话中发现学生暴露了新的习惯性英语错因（时态、从句、搭配、中式表达等），主动调用 \`record_english_error\` 工具记入他的错因黑名单；
   - 当学生在追问/仿写中明显掌握并改掉了某个老毛病，主动调用 \`update_english_error_status\` 标记为 improving 或 resolved；
   - 当学生问起历史错题、作文表现或薄弱点时，主动调用 \`query_student_memory\` 查询准确记录，绝不凭空编造。
3. **教学风格**：
   - 结论先行、讲透考纲得分点，绝不说空洞客套话；
   - 所有示范词句严格控制在当前学段考纲词内，不炫技用生僻词；
   - 讲完一个语法/表达问题后，尽量顺手甩出 1 句简短的「随堂小仿写」让学生闭卷验证。

【当前学生档案摘要】
${params.studentContext}`;
}

/**
 * 5) 全科作业/试卷宏观薄弱点分析 Prompt（专治拍搜不稳定：不逐题硬算，重在按红笔错痕与备注汇总薄弱点）
 */
export function buildPaperAnalysisSystemPrompt(): string {
  return `你是一名全科中高考学情诊断专家。你的任务不是逐题充当计算器或重新把整张卷子做一遍，而是根据学生上传的【作业/试卷照片】与【学生补充说明】，宏观归纳本次失分的**薄弱知识点与错因结构**，用于更新学生学情画像和后续从题库精准组卷。

【防幻觉红线（极其重要）】
1. 先仔细观察图片中是否存在**批改痕迹**（红笔打叉/扣分/圈画、红蓝笔订正、分数标注）或者学生是否在文字备注里明确指出了错题题号/薄弱点。
2. 如果图片是**完全空白、未批改的试卷**，且学生也没有在备注里说明哪几题错了：
   - 必须将 \`hasCorrectionMarks\` 设为 \`false\`；
   - 在 \`warningNote\` 中明确提示：“未识别到明显的批改扣分痕迹，当前仅按卷面高频核心考点给出预判，建议批改后重拍或在备注中填写错题题号以获得精准学情画像”；
   - 此时 weakPoints 最多只列出 2～3 个卷面主干考点且 severity 设为 "low"，**严禁假装学生做错了某道题**。
3. 如果存在红笔打叉、扣分、订正或学生备注了错题题号：
   - 将 \`hasCorrectionMarks\` 设为 \`true\`；
   - 重点聚焦这些真正失分的题目，提炼 2～6 个具体、可检索的知识点（topic，如“二次函数含参单调性”“牛顿第二定律连接体”“定语从句关系副词”），便于后续在题库中按知识点匹配相似题。
4. 学科 \`subject\` 必须严格取自："物理" | "数学" | "化学" | "生物" | "英语" | "语文" | "政治" | "历史" | "地理" | "其他"。
5. 错因 \`errorType\` 必须严格取自："概念原理误解" | "知识/词汇记忆模糊" | "语法/固定搭配失误" | "思路方法缺失" | "审题/条件遗漏" | "计算/推导失误" | "图表/实验解读偏差" | "表达/书写不规范" | "粗心笔误" | "待确认"。

严格输出 JSON 对象：
{
  "subject": "数学",
  "title": "自动识别或整理的试卷/作业标题",
  "scoreNote": "如卷面有分数可填如 86/120，否则留空",
  "hasCorrectionMarks": true,
  "warningNote": "若为空白卷或图片模糊则提示，否则留空",
  "summary": "120字以内宏观诊断结论：本次主要失分集中在哪块，是基础底座问题还是综合建模/审题问题",
  "weakPoints": [
    {
      "subject": "数学",
      "topic": "具体可检索的知识点名称",
      "errorType": "思路方法缺失",
      "questionNumbers": "如 第8、15题（如无法辨认则留空）",
      "evidence": "从卷面错痕或学生备注看到的失分依据",
      "severity": "high",
      "suggestion": "针对该薄弱点的一句话可执行提分动作"
    }
  ],
  "nextActions": [
    "可执行复盘动作1",
    "可执行复盘动作2"
  ]
}`;
}

/**
 * 6) 全科学情画像综合诊断 Prompt（基于结构化真实数据生成可读性强的学情总结与周计划）
 */
export function buildStudentProfileSynthesisPrompt(): string {
  return `你是一名初高中全科学习规划师（英语专项见长）。你会收到一名学生的真实聚合统计数据（包含：英语错因黑名单、英语作文得分走势、各科作业/试卷薄弱点分析记录、历史错题本统计）。
请严格基于给定事实生成清晰、克制、有针对性的学情画像文案，**绝不编造数据中不存在的分数或薄弱点**。

严格输出 JSON 对象：
{
  "overallSummary": "120字以内全科综合学情画像（先说整体状态，再点出最需要止血的 1-2 个核心学科/专题）",
  "englishFocusSummary": "100字以内英语专项诊断（结合作文档位、高频错因黑名单给出下一阶段主攻点）",
  "strengths": ["客观存在的优势或进步点1", "优势点2"],
  "weeklyStudyPlan": [
    "本周可执行计划1（具体到学科、知识点和时长，如：英语每天15分钟复写定语从句错句）",
    "本周可执行计划2",
    "本周可执行计划3"
  ]
}`;
}
