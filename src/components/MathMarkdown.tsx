"use client";

import { useMemo } from "react";
import { parseRichSegments, renderMathMarkdown } from "@/lib/math-markdown";
import { PlotDiagramCard, SvgDiagramCard } from "./ScienceDiagram";

export { renderMathMarkdown };

export function MathMarkdown({
  content,
  className = "",
}: {
  content: string;
  className?: string;
}) {
  const segments = useMemo(() => parseRichSegments(content), [content]);

  if (segments.length === 0) {
    return <div className={`math-md ${className}`} />;
  }

  return (
    <div className={`math-md ${className}`}>
      {segments.map((seg, idx) => {
        if (seg.type === "svg") {
          return <SvgDiagramCard key={`svg-${idx}`} svgMarkup={seg.content} />;
        }
        if (seg.type === "plot") {
          return <PlotDiagramCard key={`plot-${idx}`} spec={seg.spec} />;
        }
        return (
          <div
            key={`md-${idx}`}
            className="md-segment"
            dangerouslySetInnerHTML={{ __html: renderMathMarkdown(seg.content) }}
          />
        );
      })}
    </div>
  );
}
