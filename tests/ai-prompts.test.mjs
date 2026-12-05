import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDetectRegionsSystemPrompt,
  buildScanSystemPrompt,
  extractJsonPayload,
  normalizeErrorType,
  repairJsonString,
} from "../src/lib/ai-prompts.ts";
import { consolidateDetectedRegions } from "../src/lib/region-utils.ts";
import { getOrderedErrorTypes } from "../src/types/study.ts";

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
