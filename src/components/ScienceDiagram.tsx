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

function PlotSvg({ spec }: { spec: PlotSpec }) {
  const W = 560;
  const H = 300;
  const padL = 56;
  const padR = 26;
  const padT = 26;
  const padB = 44;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const [xMin, xMax] = spec.xRange;
  const [yMin, yMax] = spec.yRange;

  const mapX = (x: number) => padL + ((x - xMin) / (xMax - xMin)) * plotW;
  const mapY = (y: number) => padT + ((yMax - y) / (yMax - yMin)) * plotH;

  const xTicks = buildLinearTicks(xMin, xMax, 5);
  const yTicks = buildLinearTicks(yMin, yMax, 5);

  const zeroX = xMin <= 0 && xMax >= 0 ? mapX(0) : padL;
  const zeroY = yMin <= 0 && yMax >= 0 ? mapY(0) : padT + plotH;

  const renderedSeries = useMemo(() => {
    return spec.series.map((s) => {
      let pts: [number, number][] = s.points ? [...s.points] : [];
      if (pts.length === 0 && s.expr) {
        const samples = 140;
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

      return { ...s, pts, linePath, fillPath };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec]);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="science-plot-svg" role="img" aria-label={spec.title || "理科函数图像"}>
      <rect x={0} y={0} width={W} height={H} fill="#ffffff" rx={10} />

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

      {/* 坐标轴 */}
      <line
        x1={padL}
        y1={zeroY}
        x2={padL + plotW + 6}
        y2={zeroY}
        stroke="#515154"
        strokeWidth={1.5}
      />
      <line
        x1={zeroX}
        y1={padT + plotH}
        x2={zeroX}
        y2={padT - 8}
        stroke="#515154"
        strokeWidth={1.5}
      />

      {/* 轴名称 */}
      <text x={padL + plotW} y={zeroY - 8} textAnchor="end" fontSize={12} fontWeight={600} fill="#1d1d1f">
        {spec.xLabel || "x"}
      </text>
      <text x={zeroX + 8} y={padT - 2} textAnchor="start" fontSize={12} fontWeight={600} fill="#1d1d1f">
        {spec.yLabel || "y"}
      </text>

      {/* 面积填充与曲线 */}
      {renderedSeries.map((s, idx) => (
        <g key={idx}>
          {s.fillPath && <path d={s.fillPath} fill={s.color || "#007aff"} fillOpacity={0.12} />}
          {s.linePath && (
            <path
              d={s.linePath}
              fill="none"
              stroke={s.color || "#007aff"}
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
                stroke={s.color || "#007aff"}
                strokeWidth={2}
              />
            ))}
        </g>
      ))}

      {/* 关键标注 */}
      {spec.annotations?.map((a, idx) => {
        const cx = mapX(a.x);
        const cy = mapY(a.y);
        return (
          <g key={`ann-${idx}`}>
            <circle cx={cx} cy={cy} r={4.5} fill="#ff9500" />
            <text
              x={Math.min(W - 60, Math.max(padL + 10, cx + 8))}
              y={Math.max(padT + 14, cy - 8)}
              fontSize={12}
              fontWeight={600}
              fill="#b25000"
            >
              {a.text}
            </text>
          </g>
        );
      })}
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
