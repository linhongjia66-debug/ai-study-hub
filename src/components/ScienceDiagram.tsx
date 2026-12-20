"use client";

import { useMemo, useState } from "react";
import { Maximize2, X } from "lucide-react";
import { evalMathExpr, type PlotSpec } from "@/lib/math-markdown";

function formatTick(n: number): string {
  if (Math.abs(n) < 1e-9) return "0";
  if (Number.isInteger(n)) return String(n);
  return Number(n.toFixed(2)).toString();
}

function buildLinearTicks(min: number, max: number, count = 5): number[] {
  const step = (max - min) / count;
  const ticks: number[] = [];
  for (let i = 0; i <= count; i++) {
    ticks.push(min + step * i);
  }
  return ticks;
}

const DEFAULT_SERIES_PALETTE = ["#007aff", "#34c759", "#ff9500", "#af52de", "#ff3b30"];

export interface SanitizedPlotAnnotation {
  x: number;
  y: number;
  text: string;
}

/**
 * 过滤带猜测问号/越界的标注，并在存在唯一解析曲线时修正轻微悬空误差
 */
export function sanitizePlotAnnotations(spec: PlotSpec): SanitizedPlotAnnotation[] {
  const raw = spec.annotations || [];
  if (raw.length === 0) return [];
  const [xMin, xMax] = spec.xRange;
  const [yMin, yMax] = spec.yRange;
  const ySpan = Math.max(1e-6, yMax - yMin);
  const exprSeries = spec.series.filter((s) => typeof s.expr === "string" && s.expr.trim());

  const cleaned: SanitizedPlotAnnotation[] = [];
  for (const a of raw) {
    const text = String(a.text || "").trim();
    // 禁止输出带问号猜测性或无意义标注（如 "a>0: 先减后增?"）
    if (!text || /[?？]/.test(text)) continue;
    if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) continue;
    if (a.x < xMin || a.x > xMax || a.y < yMin - ySpan * 0.1 || a.y > yMax + ySpan * 0.1) {
      continue;
    }

    let ay = a.y;
    // 若图中有解析式曲线，检查该标注点距离最近曲线的 y 偏差；若轻微偏差则贴合曲线，若严重悬空则直接贴合最近曲线（单曲线时）
    if (exprSeries.length > 0) {
      let bestY: number | null = null;
      let bestDist = Infinity;
      for (const s of exprSeries) {
        const ey = evalMathExpr(s.expr!, a.x);
        if (ey !== null && Number.isFinite(ey) && ey >= yMin && ey <= yMax) {
          const dist = Math.abs(ey - a.y);
          if (dist < bestDist) {
            bestDist = dist;
            bestY = ey;
          }
        }
      }
      if (bestY !== null) {
        if (bestDist <= ySpan * 0.14 || exprSeries.length === 1) {
          ay = bestY;
        }
      }
    }

    cleaned.push({ x: a.x, y: ay, text });
  }
  return cleaned;
}

function PlotSvg({ spec }: { spec: PlotSpec }) {
  const legendItems = useMemo(
    () =>
      spec.series
        .map((s, idx) => ({
          label: s.label?.trim() || (spec.series.length > 1 ? `曲线 ${idx + 1}` : ""),
          color: s.color || DEFAULT_SERIES_PALETTE[idx % DEFAULT_SERIES_PALETTE.length],
        }))
        .filter((item) => Boolean(item.label)),
    [spec.series]
  );

  const hasLegend = legendItems.length > 0;
  const W = 560;
  const H = hasLegend ? 324 : 300;
  const padL = 56;
  const padR = 26;
  const padT = hasLegend ? 46 : 26;
  const padB = 44;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const [xMin, xMax] = spec.xRange;
  const [yMin, yMax] = spec.yRange;

  const mapX = (x: number) => padL + ((x - xMin) / (xMax - xMin)) * plotW;
  const mapY = (y: number) => padT + ((yMax - y) / (yMax - yMin)) * plotH;

  const xTicks = buildLinearTicks(xMin, xMax, 5);
  const yTicks = buildLinearTicks(yMin, yMax, 5);

  const hasTrueYAxis = xMin <= 0 && xMax >= 0;
  const hasTrueXAxis = yMin <= 0 && yMax >= 0;
  const zeroX = hasTrueYAxis ? mapX(0) : padL;
  const zeroY = hasTrueXAxis ? mapY(0) : padT + plotH;

  const renderedSeries = useMemo(() => {
    return spec.series.map((s, sIdx) => {
      const strokeColor = s.color || DEFAULT_SERIES_PALETTE[sIdx % DEFAULT_SERIES_PALETTE.length];
      let pts: [number, number][] = s.points ? [...s.points] : [];
      if (pts.length === 0 && s.expr) {
        const samples = 160;
        for (let i = 0; i <= samples; i++) {
          const x = xMin + ((xMax - xMin) * i) / samples;
          const y = evalMathExpr(s.expr, x);
          if (y !== null && y >= yMin - (yMax - yMin) * 0.5 && y <= yMax + (yMax - yMin) * 0.5) {
            pts.push([x, y]);
          }
        }
      }
      pts = pts.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
      const linePath = pts
        .map(([x, y], idx) => `${idx === 0 ? "M" : "L"}${mapX(x).toFixed(1)},${mapY(y).toFixed(1)}`)
        .join(" ");

      let fillPath = "";
      if (s.fillToZero && pts.length >= 2) {
        const firstX = mapX(pts[0][0]).toFixed(1);
        const lastX = mapX(pts[pts.length - 1][0]).toFixed(1);
        const baseY = mapY(0).toFixed(1);
        fillPath = `${linePath} L${lastX},${baseY} L${firstX},${baseY} Z`;
      }

      return { ...s, color: strokeColor, pts, linePath, fillPath };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec, padT, plotH]);

  const placedAnnotations = useMemo(() => {
    const clean = sanitizePlotAnnotations(spec);
    const placed: Array<{ cx: number; cy: number; tx: number; ty: number; text: string }> = [];
    for (const a of clean) {
      const cx = mapX(a.x);
      const cy = mapY(a.y);
      const approxWidth = Math.min(180, Math.max(54, a.text.length * 8.5));
      const tx = cx + 10 + approxWidth > W - padR ? Math.max(padL + 8, cx - approxWidth - 8) : cx + 8;
      let ty = Math.max(padT + 14, cy - 10);
      // 防重叠：若与前序标注文字过近，错开垂直位置
      for (const prev of placed) {
        if (Math.abs(prev.tx - tx) < 110 && Math.abs(prev.ty - ty) < 18) {
          ty = prev.ty + 18;
          if (ty > padT + plotH - 8) {
            ty = Math.max(padT + 14, prev.ty - 18);
          }
        }
      }
      placed.push({ cx, cy, tx, ty, text: a.text });
    }
    return placed;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec, padT, plotH]);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="science-plot-svg" role="img" aria-label={spec.title || "理科函数图像"}>
      <rect x={0} y={0} width={W} height={H} fill="#ffffff" rx={10} />

      {/* 顶部图例（多条曲线或具名曲线自动展示） */}
      {hasLegend && (
        <g aria-label="图例">
          {legendItems.map((item, idx) => {
            const slotW = Math.min(165, Math.floor(plotW / Math.max(1, legendItems.length)));
            const lx = padL + idx * slotW;
            const ly = 18;
            return (
              <g key={`leg-${idx}`}>
                <line x1={lx} y1={ly} x2={lx + 16} y2={ly} stroke={item.color} strokeWidth={3} strokeLinecap="round" />
                <text x={lx + 22} y={ly + 4} fontSize={11.5} fontWeight={600} fill="#3a3a3c">
                  {item.label.slice(0, 18)}
                </text>
              </g>
            );
          })}
        </g>
      )}

      {/* 网格线 */}
      {xTicks.map((tx, i) => (
        <g key={`gx-${i}`}>
          <line
            x1={mapX(tx)}
            y1={padT}
            x2={mapX(tx)}
            y2={padT + plotH}
            stroke="#f0f0f2"
            strokeWidth={1}
          />
          <text
            x={mapX(tx)}
            y={padT + plotH + 16}
            textAnchor="middle"
            fontSize={11}
            fill="#86868b"
          >
            {formatTick(tx)}
          </text>
        </g>
      ))}
      {yTicks.map((ty, i) => (
        <g key={`gy-${i}`}>
          <line
            x1={padL}
            y1={mapY(ty)}
            x2={padL + plotW}
            y2={mapY(ty)}
            stroke="#f0f0f2"
            strokeWidth={1}
          />
          <text
            x={padL - 8}
            y={mapY(ty) + 4}
            textAnchor="end"
            fontSize={11}
            fill="#86868b"
          >
            {formatTick(ty)}
          </text>
        </g>
      ))}

      {/* 绘图边框标尺（当 x=0 或 y=0 不在视窗内时用边框标尺而非伪坐标轴） */}
      <rect
        x={padL}
        y={padT}
        width={plotW}
        height={plotH}
        fill="none"
        stroke="#d2d2d7"
        strokeWidth={1}
      />

      {/* 仅当 y=0 在 yRange 内才画真正的 x 轴主线 */}
      {hasTrueXAxis && (
        <line
          x1={padL}
          y1={zeroY}
          x2={padL + plotW + 6}
          y2={zeroY}
          stroke="#515154"
          strokeWidth={1.5}
        />
      )}

      {/* 仅当 x=0 在 xRange 内才画真正的 y 轴主线 */}
      {hasTrueYAxis && (
        <line
          x1={zeroX}
          y1={padT + plotH}
          x2={zeroX}
          y2={padT - 8}
          stroke="#515154"
          strokeWidth={1.5}
        />
      )}

      {/* 轴名称 */}
      <text
        x={padL + plotW}
        y={hasTrueXAxis ? zeroY - 8 : padT + plotH + 34}
        textAnchor="end"
        fontSize={12}
        fontWeight={600}
        fill="#1d1d1f"
      >
        {spec.xLabel || "x"}
      </text>
      <text
        x={hasTrueYAxis ? zeroX + 8 : padL + 4}
        y={padT - 6}
        textAnchor="start"
        fontSize={12}
        fontWeight={600}
        fill="#1d1d1f"
      >
        {spec.yLabel || "y"}
      </text>

      {/* 面积填充与曲线 */}
      {renderedSeries.map((s, idx) => (
        <g key={idx}>
          {s.fillPath && <path d={s.fillPath} fill={s.color} fillOpacity={0.12} />}
          {s.linePath && (
            <path
              d={s.linePath}
              fill="none"
              stroke={s.color}
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {s.points &&
            s.points.length <= 12 &&
            s.points.map(([px, py], pi) => (
              <circle
                key={pi}
                cx={mapX(px)}
                cy={mapY(py)}
                r={3.8}
                fill="#ffffff"
                stroke={s.color}
                strokeWidth={2}
              />
            ))}
        </g>
      ))}

      {/* 关键标注（已清洗问号猜测并防重叠） */}
      {placedAnnotations.map((a, idx) => (
        <g key={`ann-${idx}`}>
          {(Math.abs(a.ty - (a.cy - 10)) > 6 || Math.abs(a.tx - (a.cx + 8)) > 20) && (
            <line
              x1={a.cx}
              y1={a.cy}
              x2={a.tx}
              y2={a.ty - 3}
              stroke="#ff9500"
              strokeWidth={1}
              strokeDasharray="3 2"
              opacity={0.75}
            />
          )}
          <circle cx={a.cx} cy={a.cy} r={4.2} fill="#ff9500" stroke="#ffffff" strokeWidth={1.5} />
          <text
            x={a.tx}
            y={a.ty}
            fontSize={11.5}
            fontWeight={600}
            fill="#b25000"
          >
            {a.text}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function PlotDiagramCard({ spec }: { spec: PlotSpec }) {
  const [zoomed, setZoomed] = useState(false);

  return (
    <>
      <div className="diagram-card">
        <div className="diagram-head">
          <span>{spec.title || "理科函数 / 过程图像"}</span>
          <button type="button" className="diagram-zoom-btn" onClick={() => setZoomed(true)}>
            <Maximize2 size={13} />
            放大
          </button>
        </div>
        <PlotSvg spec={spec} />
      </div>

      {zoomed && (
        <div
          className="modal-mask"
          onClick={(e) => {
            if (e.target === e.currentTarget) setZoomed(false);
          }}
        >
          <div className="modal-card wide">
            <div className="modal-head">
              <h2>{spec.title || "理科原理图像"}</h2>
              <button type="button" className="icon-btn" aria-label="关闭" onClick={() => setZoomed(false)}>
                <X size={20} />
              </button>
            </div>
            <PlotSvg spec={spec} />
          </div>
        </div>
      )}
    </>
  );
}

export function SvgDiagramCard({ svgMarkup }: { svgMarkup: string }) {
  const [zoomed, setZoomed] = useState(false);

  return (
    <>
      <div className="diagram-card">
        <div className="diagram-head">
          <span>原理示意图</span>
          <button type="button" className="diagram-zoom-btn" onClick={() => setZoomed(true)}>
            <Maximize2 size={13} />
            放大
          </button>
        </div>
        <div className="diagram-svg-wrap" dangerouslySetInnerHTML={{ __html: svgMarkup }} />
      </div>

      {zoomed && (
        <div
          className="modal-mask"
          onClick={(e) => {
            if (e.target === e.currentTarget) setZoomed(false);
          }}
        >
          <div className="modal-card wide">
            <div className="modal-head">
              <h2>原理示意图（放大视图）</h2>
              <button type="button" className="icon-btn" aria-label="关闭" onClick={() => setZoomed(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="diagram-svg-wrap zoomed" dangerouslySetInnerHTML={{ __html: svgMarkup }} />
          </div>
        </div>
      )}
    </>
  );
}
