import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDetectRegionsSystemPrompt,
  buildGenerateSystemPrompt,
  buildScanSystemPrompt,
  buildTutorSystemPrompt,
  enforceBlankAnswerErrorType,
  extractJsonPayload,
  isBlankStudentAnswer,
  normalizeErrorType,
  normalizeSubject,
  repairJsonString,
  shouldShowTutorBubbleActions,
} from "../src/lib/ai-prompts.ts";
import { normalizeUpstreamPayload } from "../src/lib/deepseek-client.ts";
import {
  consolidateDetectedRegions,
  expandRegionBoxesSafely,
} from "../src/lib/region-utils.ts";
import {
  getOrderedErrorTypes,
  getQuickSymbolsForSubject,
  insertTextAtCursor,
} from "../src/types/study.ts";

test("extractJsonPayload repairs unescaped LaTeX backslashes without losing \\t/\\f/\\r commands", () => {
  // 模拟真实 DeepSeek 返回的单反斜杠 LaTeX JSON（正是在原生 JSON.parse 下报 Bad escaped character 的典型场景）
  const raw = `{
    "items": [
      {
        "subject": "生物",
        "topic": "物质跨膜运输",
        "stem": "水分子通过半透膜的方向为 $\\text{低浓度} \\rightarrow \\text{高浓度}$，速率比 $\\frac{1}{2}$、$v\\,\\alpha$ 与 $\\left(A\\right)$",
        "studentAnswer": "黑笔原答：$A \\to B$",
        "correctionNote": "红笔订正：$\\Rightarrow$ 应写双箭头",
        "errorType": "知识记忆模糊",
        "isWrong": true
      }
    ]
  }`;
  // 故意构造单反斜杠版本（真实模型漏双转义）
  const singleSlashRaw = raw.replaceAll("\\\\", "\\");

  const parsed = extractJsonPayload(singleSlashRaw);
  assert.equal(parsed.items.length, 1);
  assert.match(parsed.items[0].stem, /\\text\{低浓度\}/);
  assert.match(parsed.items[0].stem, /\\rightarrow/);
  assert.match(parsed.items[0].stem, /\\frac\{1\}\{2\}/);
  assert.match(parsed.items[0].stem, /\\alpha/);
  assert.match(parsed.items[0].stem, /\\left\(A\\right\)/);
  assert.match(parsed.items[0].correctionNote, /\\Rightarrow/);
});

test("repairJsonString handles raw newlines, trailing commas, and fenced markdown", () => {
  const dirty = '识别如下：\n```json\n{\n  "items": [\n    {"stem": "第1行\n第2行 \\, \\beta", "isWrong": true,},\n  ],\n}\n```';
  const parsed = extractJsonPayload(dirty);
  assert.equal(parsed.items.length, 1);
  assert.ok(parsed.items[0].stem.includes("第1行\n第2行"));
  assert.ok(parsed.items[0].stem.includes("\\beta"));
});

test("normalizeErrorType maps legacy 5 buckets and new 9 fine-grained buckets accurately", () => {
  assert.equal(normalizeErrorType("概念误解"), "概念原理误解");
  assert.equal(normalizeErrorType("思路缺失"), "思路方法缺失");
  assert.equal(normalizeErrorType("计算失误"), "计算/推导失误");
  assert.equal(normalizeErrorType("审题偏差"), "审题/条件遗漏");
  assert.equal(normalizeErrorType("未知"), "待确认");

  assert.equal(normalizeErrorType("介词固定搭配不对", "英语"), "语法/固定搭配失误");
  assert.equal(normalizeErrorType("单词拼写忘记", "英语"), "知识/词汇记忆模糊");
  assert.equal(normalizeErrorType("v-t图像面积看反", "物理"), "图表/实验解读偏差");
  assert.equal(normalizeErrorType("离子方程式拆分不规范", "化学"), "表达/书写不规范");
  assert.equal(normalizeErrorType("抄错小数点", "数学"), "粗心笔误");

  const englishOrder = getOrderedErrorTypes("英语");
  assert.equal(englishOrder[0], "语法/固定搭配失误");
});

test("scan & detect prompts enforce pen color separation and scope constraints", () => {
  const wrongPrompt = buildScanSystemPrompt(
    "英语",
    "wrong_only",
    "black_answer_red_correction",
    "只看红笔订正的题"
  );
  assert.match(wrongPrompt, /黑笔\/铅笔手写为【学生原始作答】/);
  assert.match(wrongPrompt, /红笔或蓝笔/);
  assert.match(wrongPrompt, /只看红笔订正的题/);
  assert.match(wrongPrompt, /严禁偷懒归为「待确认」/);

  const detectPrompt = buildDetectRegionsSystemPrompt("black_answer_red_correction");
  assert.match(detectPrompt, /bbox/);
  assert.match(detectPrompt, /statusGuess/);
  assert.match(detectPrompt, /一道大题一个整块/);
  assert.match(detectPrompt, /严禁停在题干括号处/);
  assert.match(detectPrompt, /双栏试卷严格分栏/);

  const dualScanPrompt = buildScanSystemPrompt(
    "物理",
    "cropped_focus",
    "black_answer_red_correction",
    undefined,
    true
  );
  assert.match(dualScanPrompt, /双图上下文兜底规则/);
  assert.ok(
    dualScanPrompt.indexOf('"analysis"') < dualScanPrompt.indexOf('"correctAnswer"'),
    "analysis must precede correctAnswer in schema to prevent guess-then-rationalize"
  );
});

test("consolidateDetectedRegions merges overlapping/adjacent blank strips into whole-passage blocks without merging distinct physics questions", () => {
  const fragmentRows = [
    // 模拟英语 A 篇 4 个扁长碎片空（y=0.14..0.33）
    { id: "a1", indexLabel: "36", bbox: { x: 0.08, y: 0.14, width: 0.84, height: 0.045 }, summary: "36空", subject: "英语", statusGuess: "correct", hasRedMark: false },
    { id: "a2", indexLabel: "37", bbox: { x: 0.08, y: 0.18, width: 0.84, height: 0.05 }, summary: "37空", subject: "英语", statusGuess: "wrong", hasRedMark: true },
    { id: "a3", indexLabel: "38", bbox: { x: 0.08, y: 0.23, width: 0.84, height: 0.048 }, summary: "38空", subject: "英语", statusGuess: "corrected", hasRedMark: true },
    { id: "a4", indexLabel: "39", bbox: { x: 0.08, y: 0.28, width: 0.84, height: 0.046 }, summary: "39空", subject: "英语", statusGuess: "correct", hasRedMark: false },
    // 中间隔了一段标题留白，模拟英语 B 篇 3 个扁长碎片空（y=0.52..0.67）
    { id: "b1", indexLabel: "43", bbox: { x: 0.08, y: 0.52, width: 0.84, height: 0.05 }, summary: "43空", subject: "英语", statusGuess: "wrong", hasRedMark: true },
    { id: "b2", indexLabel: "44", bbox: { x: 0.08, y: 0.57, width: 0.84, height: 0.048 }, summary: "44空", subject: "英语", statusGuess: "correct", hasRedMark: false },
    { id: "b3", indexLabel: "45", bbox: { x: 0.08, y: 0.62, width: 0.84, height: 0.048 }, summary: "45空", subject: "英语", statusGuess: "wrong", hasRedMark: true },
  ];

  const mergedEnglish = consolidateDetectedRegions(fragmentRows);
  assert.equal(mergedEnglish.length, 2);
  assert.equal(mergedEnglish[0].statusGuess, "wrong");
  assert.ok(mergedEnglish[0].bbox.height > 0.18);
  assert.ok(mergedEnglish[1].bbox.y >= 0.52);

  // 两道独立物理大题（高度正常、互不重叠）应保持 2 块
  const distinctPhysics = [
    { id: "p1", indexLabel: "第1题", bbox: { x: 0.04, y: 0.21, width: 0.92, height: 0.25 }, summary: "静摩擦力", subject: "物理", statusGuess: "wrong", hasRedMark: true },
    { id: "p2", indexLabel: "第2题", bbox: { x: 0.04, y: 0.49, width: 0.92, height: 0.25 }, summary: "匀加速位移", subject: "物理", statusGuess: "corrected", hasRedMark: true },
  ];
  const mergedPhysics = consolidateDetectedRegions(distinctPhysics);
  assert.equal(mergedPhysics.length, 2);
});

test("expandRegionBoxesSafely pads option rows without crossing columns and extends bottom diagram questions", () => {
  // 复刻真实双栏物理试卷场景：左栏第1题 + 左栏栏底第2题(漏了下方图甲/图乙和选项) + 右栏第4题
  const sample = [
    {
      id: "q1",
      indexLabel: "第1题",
      bbox: { x: 0.05, y: 0.05, width: 0.65, height: 0.24 },
      summary: "沙尘颗粒匀速降落时间计算（含A-D选项）",
      subject: "物理",
      statusGuess: "wrong",
      hasRedMark: true,
      hasOptions: true,
      hasDiagram: false,
    },
    {
      id: "q2",
      indexLabel: "第2题",
      bbox: { x: 0.05, y: 0.34, width: 0.65, height: 0.24 },
      summary: "如图所示滑轮连接体加速度（图甲图乙）",
      subject: "物理",
      statusGuess: "wrong",
      hasRedMark: true,
      hasOptions: true,
      hasDiagram: true,
    },
    {
      id: "q4",
      indexLabel: "第4题",
      bbox: { x: 0.74, y: 0.05, width: 0.22, height: 0.32 },
      summary: "右栏摩擦力计算",
      subject: "物理",
      statusGuess: "unanswered",
      hasRedMark: false,
      hasOptions: true,
      hasDiagram: true,
    },
  ];

  const expanded = expandRegionBoxesSafely(sample);
  const q1 = expanded.find((r) => r.id === "q1");
  const q2 = expanded.find((r) => r.id === "q2");
  const q4 = expanded.find((r) => r.id === "q4");

  // 第 1 题底部应略微外扩以包全选项，但绝不侵入第 2 题顶部，且不侵入右栏第 4 题
  assert.ok(q1.bbox.y + q1.bbox.height > 0.29);
  assert.ok(q1.bbox.y + q1.bbox.height < q2.bbox.y);
  assert.ok(q1.bbox.x + q1.bbox.width < q4.bbox.x);

  // 第 2 题在栏底且带配图/选项信号、下方留白大，应自动向下延伸以兜底包住图甲/图乙与选项
  assert.ok(q2.bbox.y + q2.bbox.height >= 0.8);
  assert.ok(q2.bbox.x + q2.bbox.width < q4.bbox.x);
});

test("consolidateDetectedRegions never snowball-merges compact numbered physics/math textbook problems", () => {
  // 复刻《理论力学》教材紧凑单栏习题 2-1 ~ 2-6（每题高度 0.06~0.09、行距极窄）
  const compactTextbook = [
    { id: "t1", indexLabel: "2-1", bbox: { x: 0.2, y: 0.35, width: 0.66, height: 0.07 }, summary: "2-1 圆环受三条绳索拉力求合力", subject: "物理", statusGuess: "unanswered", hasRedMark: false },
    { id: "t2", indexLabel: "2-2", bbox: { x: 0.2, y: 0.428, width: 0.66, height: 0.075 }, summary: "2-2 支架滑轮平衡求杆受力", subject: "物理", statusGuess: "unanswered", hasRedMark: false },
    { id: "t3", indexLabel: "2-3", bbox: { x: 0.2, y: 0.59, width: 0.66, height: 0.065 }, summary: "2-3 火箭匀速直线运动求空气动力", subject: "物理", statusGuess: "unanswered", hasRedMark: false },
    { id: "t4", indexLabel: "2-4", bbox: { x: 0.2, y: 0.662, width: 0.66, height: 0.055 }, summary: "2-4 钢架支座约束力", subject: "物理", statusGuess: "unanswered", hasRedMark: false },
    { id: "t5", indexLabel: "2-5", bbox: { x: 0.2, y: 0.725, width: 0.66, height: 0.068 }, summary: "2-5 输电线垂曲线中点与两端拉力", subject: "物理", statusGuess: "unanswered", hasRedMark: false },
    { id: "t6", indexLabel: "2-6", bbox: { x: 0.2, y: 0.80, width: 0.66, height: 0.07 }, summary: "2-6 拔桩装置受力", subject: "物理", statusGuess: "unanswered", hasRedMark: false },
  ];

  const merged = consolidateDetectedRegions(compactTextbook);
  assert.equal(merged.length, 6);
  assert.deepEqual(
    merged.map((r) => r.indexLabel),
    ["2-1", "2-2", "2-3", "2-4", "2-5", "2-6"]
  );
});

test("enforceBlankAnswerErrorType locks blank exam answers to 待确认 while preserving answered mistakes", () => {
  assert.equal(isBlankStudentAnswer(""), true);
  assert.equal(isBlankStudentAnswer("未作答"), true);
  assert.equal(isBlankStudentAnswer("未作答 / 未识别到手写"), true);
  assert.equal(isBlankStudentAnswer("C"), false);

  assert.equal(
    enforceBlankAnswerErrorType("未作答", "知识/词汇记忆模糊", ""),
    "待确认"
  );
  // 若存在红笔订正痕迹或实质作答，则保留精细错因
  assert.equal(
    enforceBlankAnswerErrorType("未作答", "知识/词汇记忆模糊", "红笔订正：选 B"),
    "知识/词汇记忆模糊"
  );
  assert.equal(
    enforceBlankAnswerErrorType("选 A", "概念原理误解", ""),
    "概念原理误解"
  );
});

test("generate & tutor prompts guard against hint spoiler, draft hesitation, and guessed plot annotations", () => {
  const genPrompt = buildGenerateSystemPrompt(2, "同类变式");
  assert.match(genPrompt, /严禁直接写出最终数值或最终表达式答案/);
  assert.match(genPrompt, /展开回代检验/);

  const tutorPrompt = buildTutorSystemPrompt("direct_answer");
  assert.match(tutorPrompt, /严禁在标注文字中使用问号/);
  assert.match(tutorPrompt, /严禁夹杂“此处笔误”/);
});

test("getQuickSymbolsForSubject switches by subject and insertTextAtCursor inserts at caret position", () => {
  const mathSyms = getQuickSymbolsForSubject("数学").map((s) => s.label);
  assert.ok(mathSyms.includes("∞"));
  assert.ok(mathSyms.includes("∪"));
  assert.ok(mathSyms.includes("∅"));
  assert.ok(!mathSyms.includes("v₀"));

  const physSyms = getQuickSymbolsForSubject("物理").map((s) => s.label);
  assert.ok(physSyms.includes("v₀"));
  assert.ok(physSyms.includes("Δt"));

  const chemSyms = getQuickSymbolsForSubject("化学").map((s) => s.label);
  assert.ok(chemSyms.includes("⇌"));

  assert.equal(getQuickSymbolsForSubject("英语").length, 0);

  // 光标在中间插入，不拼接到末尾
  const res1 = insertTextAtCursor("x ∈ (-, +∞)", "∞", 6, 6);
  assert.equal(res1.nextValue, "x ∈ (-∞, +∞)");
  assert.equal(res1.nextCaret, 7);

  // 替换选中文本
  const res2 = insertTextAtCursor("a <= b", "≤", 2, 4);
  assert.equal(res2.nextValue, "a ≤ b");
  assert.equal(res2.nextCaret, 3);
});

test("extractJsonPayload salvages truncated multi-item JSON responses cleanly", () => {
  const truncated = `{"items":[{"subject":"物理","topic":"力的合成","stem":"2-1 求合力","analysis":"分步计算","correctAnswer":"5.00 kN","isWrong":true},{"subject":"物理","topic":"平衡","stem":"2-2 还没说完就被截断`;
  const parsed = extractJsonPayload(truncated);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].correctAnswer, "5.00 kN");
});

test("shouldShowTutorBubbleActions hides actions on welcome and small-talk replies, shows on real study Q&A", () => {
  // 系统欢迎语（无前置用户提问）不显示
  assert.equal(
    shouldShowTutorBubbleActions({
      assistantContent: "已进入一步一步教模式，我们一步步来把这道题彻底理顺。",
      streaming: false,
      hasLinkedMistake: false,
    }),
    false
  );
  // 纯身份询问/闲聊不显示
  assert.equal(
    shouldShowTutorBubbleActions({
      assistantContent: "我是你的高中 AI 一对一辅导老师，专注于理科学习和题目讲解。",
      streaming: false,
      hasLinkedMistake: false,
      prevUserContent: "你是什么模型",
    }),
    false
  );
  // 含题目/公式的正常问答显示
  assert.equal(
    shouldShowTutorBubbleActions({
      assistantContent: "第一步：对 $f(x)=x^2-2ax+3$ 求导得 $f'(x)=2x-2a$。",
      streaming: false,
      hasLinkedMistake: false,
      prevUserContent: "已知函数 f(x)=x^2-2ax+3 求单调区间",
    }),
    true
  );
  // 关联错题或附图提问显示
  assert.equal(
    shouldShowTutorBubbleActions({
      assistantContent: "我们先看题目给出的已知条件。",
      streaming: false,
      hasLinkedMistake: true,
      prevUserContent: "看不懂",
    }),
    true
  );
});

test("normalizeSubject supports all 9 high-school subjects including 政治 and never defaults unknown to 物理", () => {
  assert.equal(normalizeSubject("政治"), "政治");
  assert.equal(normalizeSubject("思想政治"), "政治");
  assert.equal(normalizeSubject("道德与法治"), "政治");
  assert.equal(normalizeSubject("历史"), "历史");
  assert.equal(normalizeSubject("地理"), "地理");
  assert.equal(normalizeSubject("语文"), "语文");
  assert.equal(normalizeSubject("自动识别"), "其他");
  assert.equal(normalizeSubject("未知学科"), "其他");
});

test("normalizeUpstreamPayload maps thinking.budget_tokens to DashScope thinking_budget and keeps seed", () => {
  const normalized = normalizeUpstreamPayload(
    {
      apiKey: "test-key",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      visionModel: "qwen3-vl-plus",
      chatModel: "qwen-plus",
      source: "env",
    },
    {
      model: "qwen3-vl-plus",
      temperature: 0,
      top_p: 0.01,
      seed: 42,
      response_format: { type: "json_object" },
      thinking: { type: "enabled", budget_tokens: 640 },
    }
  );
  assert.equal(normalized.enable_thinking, true);
  assert.equal(normalized.thinking_budget, 640);
  assert.equal(normalized.seed, 42);
  assert.equal("response_format" in normalized, false);
  assert.equal("thinking" in normalized, false);
});
