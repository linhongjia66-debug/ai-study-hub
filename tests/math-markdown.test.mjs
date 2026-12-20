import assert from "node:assert/strict";
import test from "node:test";
import {
  evalMathExpr,
  latexToReadablePreview,
  parseRichSegments,
  renderMathMarkdown,
  sanitizeSvgMarkup,
  sanitizeTruncatedLatex,
} from "../src/lib/math-markdown.ts";

test("renderMathMarkdown renders \\[...\\], \\(...\\), $$...$$, $...$, and Markdown tables", () => {
  const input = [
    "所以：",
    "\\[",
    "\\text{big} \\rightarrow \\text{biggest}",
    "\\]",
    "行内写法 \\(v_0 = -4\\,\\text{m/s}\\) 以及 $a \\le 1$。",
    "",
    "| 项目 | 原答 | 订正 |",
    "| --- | --- | --- |",
    "| 形容词 | big | biggest |",
  ].join("\n");

  const html = renderMathMarkdown(input);
  assert.ok(html.includes('class="katex"'));
  assert.ok(!html.includes("\\["));
  assert.ok(!html.includes("\\]"));
  assert.ok(!html.includes("\\("));
  assert.ok(!html.includes("\\)"));
  assert.ok(html.includes('<table class="md-table">'));
  assert.ok(html.includes("<th>原答</th>"));
});

test("sanitizeSvgMarkup strips dangerous scripts and event attributes", () => {
  const dirty =
    '<div><svg viewBox="0 0 100 100" onload="alert(1)"><script>evil()</script><circle cx="50" cy="50" r="20" onclick="hack()" /></svg></div>';
  const clean = sanitizeSvgMarkup(dirty);
  assert.ok(clean.startsWith("<svg"));
  assert.ok(!clean.includes("<script"));
  assert.ok(!clean.includes("onload"));
  assert.ok(!clean.includes("onclick"));
});

test("parseRichSegments separates plot and svg blocks from markdown", () => {
  const md = [
    "先看图：",
    "```plot",
    '{"title":"测试图像","xRange":[0,4],"yRange":[-2,6],"series":[{"points":[[0,-2],[2,0],[4,4]],"fillToZero":true}]}',
    "```",
    "再看受力图：",
    "```svg",
    '<svg viewBox="0 0 200 100"><rect x="10" y="10" width="50" height="30" /></svg>',
    "```",
    "结论：$x=2$。",
  ].join("\n");

  const segs = parseRichSegments(md);
  assert.equal(segs.length, 5);
  assert.equal(segs[0].type, "markdown");
  assert.equal(segs[1].type, "plot");
  assert.equal(segs[2].type, "markdown");
  assert.equal(segs[3].type, "svg");
  assert.equal(segs[4].type, "markdown");
});

test("evalMathExpr evaluates quadratic and trigonometric formulas safely", () => {
  assert.equal(evalMathExpr("x^2 - 2x + 3", 3), 6);
  assert.ok(Math.abs((evalMathExpr("sin(pi/2) + 1", 0) ?? 0) - 2) < 1e-9);
  assert.equal(evalMathExpr("alert(1)", 1), null);
});

test("renderMathMarkdown keeps trailing punctuation attached to inline KaTeX formulas", () => {
  const html = renderMathMarkdown(
    "合力约 $5.00\\,\\text{kN}$)，分别为 $2000\\,\\text{N}$、$2500\\,\\text{N}$：根式 $R=\\sqrt{(-3915.1)^2+(-3107.0)^2}$。"
  );
  assert.ok(html.includes('<span class="katex-punct-group">'));
  assert.ok(html.includes(")</span>"));
  assert.ok(html.includes("、</span>"));
  assert.ok(html.includes("：</span>"));
  // 带 \sqrt 的长公式不强行包裹 nowrap，改用 word joiner 避免撑破窄屏
  assert.ok(html.includes("\u2060。"));
});

test("renderMathMarkdown preserves custom start and item values for ordered lists (e.g., 56-65)", () => {
  const input = [
    "56. was",
    "57. rich",
    "58. to see",
  ].join("\n");
  const html = renderMathMarkdown(input);
  assert.ok(html.includes('<ol class="md-list ordered" start="56">'));
  assert.ok(html.includes('<li value="56">was</li>'));
  assert.ok(html.includes('<li value="57">rich</li>'));
  assert.ok(html.includes('<li value="58">to see</li>'));
});

test("latexToReadablePreview strips raw LaTeX delimiters and commands into clean single-line text", () => {
  const s1 = latexToReadablePreview("已知函数 $f(x) = \\ln x + ax + b(x-1)^2$");
  assert.ok(!s1.includes("\\ln"));
  assert.ok(!s1.includes("$"));
  assert.ok(s1.includes("ln x"));
  assert.ok(s1.includes("(x-1)²"));

  const s2 = latexToReadablePreview("$5\\,\\text{m}$ 和 $\\frac{1}{2}gt^2$");
  assert.ok(!s2.includes("\\text"));
  assert.ok(!s2.includes("\\frac"));
  assert.ok(s2.includes("5 m"));
  assert.ok(s2.includes("1/2"));
});

test("sanitizeTruncatedLatex cleans dangling unclosed LaTeX fragments at end of truncated responses", () => {
  const truncatedInline = "第 (2) 问化简可得 $f'(x)=\\frac{1}{x}+a+2b(x-1";
  const cleanInline = sanitizeTruncatedLatex(truncatedInline);
  assert.ok(!cleanInline.includes("\\frac{1}{x}"));
  assert.ok(cleanInline.endsWith("…"));

  const truncatedBlock = "推导过程：\n$$\n\\int_0^1 (x^2 + ax) dx = ";
  const cleanBlock = sanitizeTruncatedLatex(truncatedBlock);
  assert.ok(!cleanBlock.includes("\\int_0^1"));
  assert.ok(cleanBlock.includes("深度推理重解"));

  const valid = "完整公式 $x^2 + 1 = 0$ 与 $$a + b = c$$";
  assert.equal(sanitizeTruncatedLatex(valid), valid);
});
