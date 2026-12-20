"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";

/**
 * 基于 archisvaze/liquid-glass 的真实光学折射液态玻璃容器：
 * - 使用凸超椭圆曲面（convex_squircle）+ 斯涅耳定律计算折射位移剖面
 * - 在离屏 Canvas 上实时生成 Displacement Map 与高光边缘 Specular Map
 * - Chromium 浏览器启用 SVG `<filter>` + `backdrop-filter: url(#...)` 真折射；
 *   非 Chromium（Safari / Firefox）自动平滑降级为高饱和毛玻璃 + 内边缘高光。
 */
const convexSquircle = (x: number) => Math.pow(1 - Math.pow(1 - x, 4), 0.25);

function calculateRefractionProfile(
  glassThickness: number,
  bezelWidth: number,
  ior: number,
  samples = 96
): Float64Array {
  const eta = 1 / ior;
  const refract = (nx: number, ny: number): [number, number] | null => {
    const dot = ny;
    const k = 1 - eta * eta * (1 - dot * dot);
    if (k < 0) return null;
    const sq = Math.sqrt(k);
    return [-(eta * dot + sq) * nx, eta - (eta * dot + sq) * ny];
  };

  const profile = new Float64Array(samples);
  for (let i = 0; i < samples; i += 1) {
    const x = i / samples;
    const y = convexSquircle(x);
    const dx = x < 1 ? 0.0001 : -0.0001;
    const y2 = convexSquircle(x + dx);
    const deriv = (y2 - y) / dx;
    const mag = Math.sqrt(deriv * deriv + 1);
    const ref = refract(-deriv / mag, -1 / mag);
    if (!ref || ref[1] === 0) {
      profile[i] = 0;
      continue;
    }
    profile[i] = ref[0] * ((y * bezelWidth + glassThickness) / ref[1]);
  }
  return profile;
}

function generateDisplacementMap(
  w: number,
  h: number,
  radius: number,
  bezelWidth: number,
  profile: Float64Array,
  maxDisp: number
): string {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(w, h);
  const d = img.data;

  for (let i = 0; i < d.length; i += 4) {
    d[i] = 128;
    d[i + 1] = 128;
    d[i + 2] = 0;
    d[i + 3] = 255;
  }

  const r = radius;
  const rSq = r * r;
  const r1Sq = (r + 1) * (r + 1);
  const rBSq = Math.max(r - bezelWidth, 0) ** 2;
  const wB = w - r * 2;
  const hB = h - r * 2;
  const S = profile.length;

  for (let y1 = 0; y1 < h; y1 += 1) {
    for (let x1 = 0; x1 < w; x1 += 1) {
      const x = x1 < r ? x1 - r : x1 >= w - r ? x1 - r - wB : 0;
      const y = y1 < r ? y1 - r : y1 >= h - r ? y1 - r - hB : 0;
      const dSq = x * x + y * y;
      if (dSq > r1Sq || dSq < rBSq) continue;
      const dist = Math.sqrt(dSq);
      const fromSide = r - dist;
      const op =
        dSq < rSq
          ? 1
          : 1 - (dist - Math.sqrt(rSq)) / (Math.sqrt(r1Sq) - Math.sqrt(rSq));
      if (op <= 0 || dist === 0) continue;
      const cos = x / dist;
      const sin = y / dist;
      const bi = Math.min(((fromSide / bezelWidth) * S) | 0, S - 1);
      const disp = profile[bi] || 0;
      const dX = (-cos * disp) / maxDisp;
      const dY = (-sin * disp) / maxDisp;
      const idx = (y1 * w + x1) * 4;
      d[idx] = (128 + dX * 127 * op + 0.5) | 0;
      d[idx + 1] = (128 + dY * 127 * op + 0.5) | 0;
    }
  }

  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

function generateSpecularMap(
  w: number,
  h: number,
  radius: number,
  bezelWidth: number,
  angle = Math.PI / 3
): string {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(w, h);
  const d = img.data;
  d.fill(0);

  const r = radius;
  const rSq = r * r;
  const r1Sq = (r + 1) * (r + 1);
  const rBSq = Math.max(r - bezelWidth, 0) ** 2;
  const wB = w - r * 2;
  const hB = h - r * 2;
  const sv = [Math.cos(angle), Math.sin(angle)];

  for (let y1 = 0; y1 < h; y1 += 1) {
    for (let x1 = 0; x1 < w; x1 += 1) {
      const x = x1 < r ? x1 - r : x1 >= w - r ? x1 - r - wB : 0;
      const y = y1 < r ? y1 - r : y1 >= h - r ? y1 - r - hB : 0;
      const dSq = x * x + y * y;
      if (dSq > r1Sq || dSq < rBSq) continue;
      const dist = Math.sqrt(dSq);
      const fromSide = r - dist;
      const op =
        dSq < rSq
          ? 1
          : 1 - (dist - Math.sqrt(rSq)) / (Math.sqrt(r1Sq) - Math.sqrt(rSq));
      if (op <= 0 || dist === 0) continue;
      const cos = x / dist;
      const sin = -y / dist;
      const dot = Math.abs(cos * sv[0] + sin * sv[1]);
      const edge = Math.sqrt(Math.max(0, 1 - (1 - fromSide) ** 2));
      const coeff = dot * edge;
      const col = (255 * coeff) | 0;
      const alpha = (col * coeff * op) | 0;
      const idx = (y1 * w + x1) * 4;
      d[idx] = col;
      d[idx + 1] = col;
      d[idx + 2] = col;
      d[idx + 3] = alpha;
    }
  }

  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

function isChromiumBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & {
    userAgentData?: { brands?: { brand: string }[] };
  };
  if (nav.userAgentData?.brands?.some((b) => /Chromium/.test(b.brand))) {
    return true;
  }
  return /\bChrome\//.test(navigator.userAgent) && !/\bOPR\/|\bEdgA\//.test(navigator.userAgent);
}

interface FilterState {
  w: number;
  h: number;
  dispUrl: string;
  specUrl: string;
  scale: number;
}

export interface LiquidGlassSurfaceProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  radius?: number;
  glassThickness?: number;
  bezelWidth?: number;
  ior?: number;
  scaleRatio?: number;
  blurAmount?: number;
  specularOpacity?: number;
  specularSaturation?: number;
}

export function LiquidGlassSurface({
  children,
  className = "",
  style,
  radius = 28,
  glassThickness = 56,
  bezelWidth = 26,
  ior = 2.2,
  scaleRatio = 0.85,
  blurAmount = 1.6,
  specularOpacity = 0.42,
  specularSaturation = 2.6,
}: LiquidGlassSurfaceProps) {
  const rawId = useId();
  const filterId = `lg-filter-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [filterState, setFilterState] = useState<FilterState | null>(null);
  const [useSvgRefraction, setUseSvgRefraction] = useState(false);

  useEffect(() => {
    const supported = isChromiumBrowser();
    setUseSvgRefraction(supported);
    if (!supported) return;

    const el = boxRef.current;
    if (!el) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const rebuild = () => {
      const w = Math.round(el.offsetWidth);
      const h = Math.round(el.offsetHeight);
      if (w < 8 || h < 8) return;

      const r = Math.floor(Math.min(radius, w / 2, h / 2));
      const clampedBezel = Math.max(2, Math.min(bezelWidth, r - 1, Math.min(w, h) / 2 - 1));
      const profile = calculateRefractionProfile(glassThickness, clampedBezel, ior, 96);
      const maxDisp = Math.max(...Array.from(profile).map(Math.abs)) || 1;
      const dispUrl = generateDisplacementMap(w, h, r, clampedBezel, profile, maxDisp);
      const specUrl = generateSpecularMap(w, h, r, Math.min(clampedBezel * 2.2, Math.min(w, h) / 2));

      setFilterState({
        w,
        h,
        dispUrl,
        specUrl,
        scale: maxDisp * scaleRatio,
      });
    };

    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(rebuild, 60);
    };

    const raf = requestAnimationFrame(rebuild);
    const observer = new ResizeObserver(schedule);
    observer.observe(el);

    return () => {
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
      observer.disconnect();
    };
  }, [radius, glassThickness, bezelWidth, ior, scaleRatio]);

  const backdropStyle: CSSProperties =
    useSvgRefraction && filterState
      ? {
          backdropFilter: `url(#${filterId})`,
          WebkitBackdropFilter: `url(#${filterId})`,
        }
      : {
          backdropFilter: "blur(24px) saturate(1.85)",
          WebkitBackdropFilter: "blur(24px) saturate(1.85)",
        };

  return (
    <div
      ref={boxRef}
      className={`lg-surface ${className}`}
      style={{
        borderRadius: `${radius}px`,
        ...style,
      }}
    >
      {useSvgRefraction && filterState && (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="0"
          height="0"
          aria-hidden="true"
          colorInterpolationFilters="sRGB"
          style={{ position: "absolute", overflow: "hidden", pointerEvents: "none" }}
        >
          <defs>
            <filter id={filterId} x="0%" y="0%" width="100%" height="100%">
              <feGaussianBlur
                in="SourceGraphic"
                stdDeviation={blurAmount}
                result="blurred_source"
              />
              <feImage
                href={filterState.dispUrl}
                x="0"
                y="0"
                width={filterState.w}
                height={filterState.h}
                result="disp_map"
              />
              <feDisplacementMap
                in="blurred_source"
                in2="disp_map"
                scale={filterState.scale}
                xChannelSelector="R"
                yChannelSelector="G"
                result="displaced"
              />
              <feColorMatrix
                in="displaced"
                type="saturate"
                values={String(specularSaturation)}
                result="displaced_sat"
              />
              <feImage
                href={filterState.specUrl}
                x="0"
                y="0"
                width={filterState.w}
                height={filterState.h}
                result="spec_layer"
              />
              <feComposite
                in="displaced_sat"
                in2="spec_layer"
                operator="in"
                result="spec_masked"
              />
              <feComponentTransfer in="spec_layer" result="spec_faded">
                <feFuncA type="linear" slope={specularOpacity} />
              </feComponentTransfer>
              <feBlend in="spec_masked" in2="displaced" mode="normal" result="with_sat" />
              <feBlend in="spec_faded" in2="with_sat" mode="normal" />
            </filter>
          </defs>
        </svg>
      )}
      <div className="lg-surface-backdrop" style={backdropStyle} aria-hidden="true" />
      <div className="lg-surface-rim" aria-hidden="true" />
      <div className="lg-surface-content">{children}</div>
    </div>
  );
}
