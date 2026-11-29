"use client";

import katex from "katex";
import { useMemo } from "react";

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

function renderInline(line: string): string {
  const tokens: string[] = [];
  const placeholder = (html: string) => {
    const idx = tokens.length;
    tokens.push(html);
    return `@@TOKEN_${idx}@@`;
  };

  // 先提取行内 $...$ 公式（忽略 \$）
  let work = line.replace(/(?<!\\)\$([^\n$]+?)(?<!\\)\$/g, (_, expr: string) =>
    placeholder(renderLatex(expr, false))
  );

  // 转义普通文本，防止 HTML 注入
  work = escapeHtml(work);

  // 行内代码
  work = work.replace(/`([^`]+)`/g, "<code>$1</code>");
  // 加粗
  work = work.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

  // 还原公式占位符
  work = work.replace(/@@TOKEN_(\d+)@@/g, (_, idx: string) => tokens[Number(idx)] || "");
  return work;
}

export function renderMathMarkdown(source: string): string {
  if (!source) return "";

  // 先提取块级 $$...$$ 公式
  const blockTokens: string[] = [];
  const withBlockPlaceholders = source.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr: string) => {
    const idx = blockTokens.length;
    blockTokens.push(`<div class="math-block">${renderLatex(expr, true)}</div>`);
    return `\n@@BLOCK_${idx}@@\n`;
  });

  const lines = withBlockPlaceholders.split("\n");
  const out: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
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
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      closeList();
      const level = Math.min(4, headingMatch[1].length + 1);
      out.push(`<h${level} class="md-h">${renderInline(headingMatch[2])}</h${level}>`);
      continue;
    }
    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (!inList) {
        out.push('<ul class="md-list">');
        inList = true;
      }
      out.push(`<li>${renderInline(bulletMatch[1])}</li>`);
      continue;
    }
    closeList();
    out.push(`<p class="md-p">${renderInline(line)}</p>`);
  }
  closeList();

  return out.join("");
}

export function MathMarkdown({
  content,
  className = "",
}: {
  content: string;
  className?: string;
}) {
  const html = useMemo(() => renderMathMarkdown(content), [content]);
  return <div className={`math-md ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}
