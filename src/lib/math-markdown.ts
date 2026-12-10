import katex from "katex";

export interface PlotSeries {
  label?: string;
  color?: string;
  points?: [number, number][];
  expr?: string;
  fillToZero?: boolean;
}

export interface PlotAnnotation {
  x: number;
  y: number;
  text: string;
}

export interface PlotSpec {
  title?: string;
  xLabel?: string;
  yLabel?: string;
  xRange: [number, number];
  yRange: [number, number];
  series: PlotSeries[];
  annotations?: PlotAnnotation[];
}

export type ContentSegment =
  | { type: "markdown"; content: string }
  | { type: "svg"; content: string }
  | { type: "plot"; spec: PlotSpec };

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderLatex(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return `<code>${escapeHtml(expr)}</code>`;
  }
}

/**
 * 安全的无 eval 数学表达式求值器，用于坐标系连续函数曲线采样
 */
export function evalMathExpr(rawExpr: string, xVal: number): number | null {
  const normalized = rawExpr
    .replace(/\s+/g, "")
    .replace(/−/g, "-")
    .replace(/×/g, "*")
    .replace(/÷/g, "/");
  if (!normalized || normalized.length > 160) return null;

  let pos = 0;

  const peek = () => normalized[pos] || "";
  const consume = () => normalized[pos++] || "";

  const isAlpha = (c: string) => /[a-zA-Z]/.test(c);
  const isDigit = (c: string) => /[0-9.]/.test(c);

  function parseExpression(): number {
    let val = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const rhs = parseTerm();
      val = op === "+" ? val + rhs : val - rhs;
    }
    return val;
  }

  function parseTerm(): number {
    let val = parsePower();
    while (true) {
      const next = peek();
      if (next === "*" || next === "/") {
        const op = consume();
        const rhs = parsePower();
        val = op === "*" ? val * rhs : val / rhs;
      } else if (next === "(" || isAlpha(next)) {
        // 支持隐式乘法：2x, 3(x+1), x(x-1)
        const rhs = parsePower();
        val *= rhs;
      } else {
        break;
      }
    }
    return val;
  }

  function parsePower(): number {
    let base = parseUnary();
    if (peek() === "^") {
      consume();
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek() === "+") {
      consume();
      return parseUnary();
    }
    if (peek() === "-") {
      consume();
      return -parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    if (peek() === "(") {
      consume();
      const inner = parseExpression();
      if (peek() !== ")") throw new Error("missing )");
      consume();
      return inner;
    }

    if (isDigit(peek())) {
      let numStr = "";
      while (isDigit(peek())) numStr += consume();
      const n = Number(numStr);
      if (Number.isNaN(n)) throw new Error("bad number");
      return n;
    }

    if (isAlpha(peek())) {
      let ident = "";
      while (isAlpha(peek())) ident += consume();
      const lower = ident.toLowerCase();

      if (peek() === "(") {
        consume();
        const arg = parseExpression();
        if (peek() !== ")") throw new Error("missing )");
        consume();
        switch (lower) {
          case "sin":
            return Math.sin(arg);
          case "cos":
            return Math.cos(arg);
          case "tan":
            return Math.tan(arg);
          case "abs":
            return Math.abs(arg);
          case "sqrt":
            return Math.sqrt(arg);
          case "ln":
            return Math.log(arg);
          case "log":
            return Math.log10(arg);
          case "exp":
            return Math.exp(arg);
          default:
            throw new Error("unknown fn");
        }
      }

      if (lower === "x" || lower === "t") return xVal;
      if (lower === "pi") return Math.PI;
      if (lower === "e") return Math.E;
      throw new Error("unknown ident");
    }

    throw new Error("unexpected token");
  }

  try {
    const result = parseExpression();
    if (pos !== normalized.length || !Number.isFinite(result)) return null;
    return result;
  } catch {
    return null;
  }
}

/**
 * 清理模型输出的 SVG，剔除任何脚本、事件属性与不安全外链
 */
export function sanitizeSvgMarkup(raw: string): string {
  const match = raw.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return "";
  let svg = match[0];

  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/<object[\s\S]*?<\/object>/gi, "")
    .replace(/<embed[\s\S]*?>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "");

  if (!/\bviewBox\s*=/i.test(svg)) {
    svg = svg.replace(/<svg/i, '<svg viewBox="0 0 560 280"');
  }
  return svg;
}

function tryParsePlotSpec(rawJson: string): PlotSpec | null {
  try {
    const obj = JSON.parse(rawJson) as Partial<PlotSpec>;
    if (
      !obj ||
      !Array.isArray(obj.xRange) ||
      obj.xRange.length !== 2 ||
      !Array.isArray(obj.yRange) ||
      obj.yRange.length !== 2 ||
      !Array.isArray(obj.series) ||
      obj.series.length === 0
    ) {
      return null;
    }
    const x0 = Number(obj.xRange[0]);
    const x1 = Number(obj.xRange[1]);
    const y0 = Number(obj.yRange[0]);
    const y1 = Number(obj.yRange[1]);
    if (![x0, x1, y0, y1].every(Number.isFinite) || x1 <= x0 || y1 <= y0) return null;

    const validSeries: PlotSeries[] = obj.series
      .filter((s) => s && (Array.isArray(s.points) || typeof s.expr === "string"))
      .map((s) => ({
        label: s.label ? String(s.label) : undefined,
        color: s.color && /^#[0-9a-fA-F]{3,8}$/.test(s.color) ? s.color : "#007aff",
        points: Array.isArray(s.points)
          ? s.points
              .filter((p) => Array.isArray(p) && p.length >= 2)
              .map((p): [number, number] => [Number(p[0]), Number(p[1])])
              .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
          : undefined,
        expr: typeof s.expr === "string" ? s.expr : undefined,
        fillToZero: !!s.fillToZero,
      }));

    if (validSeries.length === 0) return null;

    return {
      title: obj.title ? String(obj.title) : undefined,
      xLabel: obj.xLabel ? String(obj.xLabel) : "x",
      yLabel: obj.yLabel ? String(obj.yLabel) : "y",
      xRange: [x0, x1],
      yRange: [y0, y1],
      series: validSeries,
      annotations: Array.isArray(obj.annotations)
        ? obj.annotations
            .filter((a) => a && Number.isFinite(Number(a.x)) && Number.isFinite(Number(a.y)))
            .map((a) => ({
              x: Number(a.x),
              y: Number(a.y),
              text: String(a.text || ""),
            }))
        : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * 分离文本中的普通 Markdown、```svg 示意图与 ```plot 函数/运动坐标系块
 */
export function parseRichSegments(source: string): ContentSegment[] {
  if (!source) return [];
  const segments: ContentSegment[] = [];
  const fenceRegex = /```(svg|plot)\s*\r?\n([\s\S]*?)```/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(source)) !== null) {
    if (match.index > lastIndex) {
      const before = source.slice(lastIndex, match.index);
      if (before.trim()) segments.push({ type: "markdown", content: before });
    }
    const lang = match[1].toLowerCase();
    const body = match[2];

    if (lang === "svg") {
      const safeSvg = sanitizeSvgMarkup(body);
      if (safeSvg) {
        segments.push({ type: "svg", content: safeSvg });
      } else {
        segments.push({ type: "markdown", content: match[0] });
      }
    } else if (lang === "plot") {
      const spec = tryParsePlotSpec(body.trim());
      if (spec) {
        segments.push({ type: "plot", spec });
      } else {
        segments.push({ type: "markdown", content: match[0] });
      }
    }

    lastIndex = fenceRegex.lastIndex;
  }

  if (lastIndex < source.length) {
    const rest = source.slice(lastIndex);
    if (rest.trim()) segments.push({ type: "markdown", content: rest });
  }

  return segments;
}

function renderInline(line: string): string {
  const tokens: { html: string; isShortMath?: boolean }[] = [];
  const placeholder = (html: string, kind: "code" | "math" = "code", isShortMath = false) => {
    const idx = tokens.length;
    tokens.push({ html, isShortMath });
    return kind === "math" ? `@@MATH_${idx}@@` : `@@TOKEN_${idx}@@`;
  };
  const isCompactInlineExpr = (expr: string) =>
    expr.trim().length <= 36 && !/\\sqrt|\\frac/.test(expr);

  // 1. 先保护行内代码 `...`，防止反引号里的 $ 被误当成公式
  let work = line.replace(/`([^`]+)`/g, (_, code: string) =>
    placeholder(`<code>${escapeHtml(code)}</code>`, "code")
  );

  // 2. 支持 \( ... \) 行内 LaTeX 公式
  work = work.replace(/\\\(([^\n]+?)\\\)/g, (_, expr: string) =>
    placeholder(renderLatex(expr, false), "math", isCompactInlineExpr(expr))
  );

  // 3. 支持 $ ... $ 行内 LaTeX 公式（忽略 \$）
  work = work.replace(/(?<!\\)\$([^\n$]+?)(?<!\\)\$/g, (_, expr: string) =>
    placeholder(renderLatex(expr, false), "math", isCompactInlineExpr(expr))
  );

  // 4. 还原转义的 \$ 为普通美元符占位
  work = work.replace(/\\\$/g, () => placeholder("$", "code"));

  // 5. 转义普通文本，防止 HTML 注入
  work = escapeHtml(work);

  // 6. 加粗与斜体
  work = work.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  work = work.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, "<em>$1</em>");

  // 7. 还原公式与行内代码占位符：将紧贴行内公式末尾的标点与公式粘合，防止 Safari 把 `)`、`、`、`:` 甩到下一行行首
  work = work.replace(
    /@@MATH_(\d+)@@([，。、；：！？,.;:!?）)》】\]」』])?/g,
    (_, idx: string, trailingPunct?: string) => {
      const entry = tokens[Number(idx)];
      if (!entry) return "";
      if (!trailingPunct) return entry.html;
      if (entry.isShortMath) {
        return `<span class="katex-punct-group">${entry.html}${trailingPunct}</span>`;
      }
      return `${entry.html}\u2060${trailingPunct}`;
    }
  );
  work = work.replace(/@@TOKEN_(\d+)@@/g, (_, idx: string) => tokens[Number(idx)]?.html || "");
  return work;
}

function isTableDivider(line: string): boolean {
  return /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(line.trim());
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((c) => c.trim());
}

export function renderMathMarkdown(source: string): string {
  if (!source) return "";

  const blockTokens: string[] = [];
  const pushBlock = (html: string) => {
    const idx = blockTokens.length;
    blockTokens.push(html);
    return `\n@@BLOCK_${idx}@@\n`;
  };

  // 1. 先保护普通代码块 ```...```
  let work = source.replace(/```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g, (_, lang: string, code: string) => {
    const safeLang = lang ? ` data-lang="${escapeHtml(lang)}"` : "";
    return pushBlock(`<pre class="md-pre"${safeLang}><code>${escapeHtml(code.trimEnd())}</code></pre>`);
  });

  // 2. 保护块级 $$...$$ 公式
  work = work.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr: string) =>
    pushBlock(`<div class="math-block">${renderLatex(expr, true)}</div>`)
  );

  // 3. 保护块级 \[...\] 公式（ChatGPT/DeepSeek 常用格式）
  work = work.replace(/\\\[([\s\S]+?)\\\]/g, (_, expr: string) =>
    pushBlock(`<div class="math-block">${renderLatex(expr, true)}</div>`)
  );

  const lines = work.split("\n");
  const out: string[] = [];
  let listType: "ul" | "ol" | null = null;

  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      closeList();
      continue;
    }

    const blockMatch = line.match(/^@@BLOCK_(\d+)@@$/);
    if (blockMatch) {
      closeList();
      out.push(blockTokens[Number(blockMatch[1])] || "");
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      closeList();
      out.push('<hr class="md-hr" />');
      continue;
    }

    // Markdown 表格检测
    if (line.includes("|") && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      closeList();
      const headers = splitTableRow(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|")) {
        bodyRows.push(splitTableRow(lines[i]));
        i++;
      }
      i--;
      const thHtml = headers.map((h) => `<th>${renderInline(h)}</th>`).join("");
      const trHtml = bodyRows
        .map(
          (row) =>
            `<tr>${headers
              .map((_, ci) => `<td>${renderInline(row[ci] ?? "")}</td>`)
              .join("")}</tr>`
        )
        .join("");
      out.push(
        `<div class="md-table-wrap"><table class="md-table"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table></div>`
      );
      continue;
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      closeList();
      const level = Math.min(4, headingMatch[1].length + 1);
      out.push(`<h${level} class="md-h">${renderInline(headingMatch[2])}</h${level}>`);
      continue;
    }

    if (line.startsWith("> ")) {
      closeList();
      out.push(`<blockquote class="md-quote">${renderInline(line.slice(2))}</blockquote>`);
      continue;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (listType !== "ul") {
        closeList();
        out.push('<ul class="md-list">');
        listType = "ul";
      }
      out.push(`<li>${renderInline(bulletMatch[1])}</li>`);
      continue;
    }

    const orderedMatch = line.match(/^\d+\.\s+(.+)$/);
    if (orderedMatch) {
      if (listType !== "ol") {
        closeList();
        out.push('<ol class="md-list ordered">');
        listType = "ol";
      }
      out.push(`<li>${renderInline(orderedMatch[1])}</li>`);
      continue;
    }

    closeList();
    out.push(`<p class="md-p">${renderInline(line)}</p>`);
  }
  closeList();

  return out.join("");
}
