import type { NormalizedBox } from "@/types/study";

export async function compressImageFile(
  file: File,
  maxDimension = 1280,
  quality = 0.8
): Promise<{ dataUrl: string; width: number; height: number; sizeKb: number }> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("图片读取失败"));
    reader.readAsDataURL(file);
  });

  const img = await loadHtmlImage(rawUrl);

  let { width, height } = img;
  if (width > maxDimension || height > maxDimension) {
    const ratio = Math.min(maxDimension / width, maxDimension / height);
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return {
      dataUrl: rawUrl,
      width: img.width,
      height: img.height,
      sizeKb: Math.round((rawUrl.length * 3) / 4 / 1024),
    };
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  return {
    dataUrl,
    width,
    height,
    sizeKb: Math.round((dataUrl.length * 3) / 4 / 1024),
  };
}

function loadHtmlImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("无法解码图片格式"));
    el.src = dataUrl;
  });
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * 按归一化坐标从原图中高清晰度裁出单道题目的局部图（用于单题秒解与错题留痕）
 */
export async function cropImageDataUrl(
  sourceDataUrl: string,
  box: NormalizedBox,
  maxDimension = 1024,
  quality = 0.82
): Promise<string> {
  const img = await loadHtmlImage(sourceDataUrl);
  const nx = clamp01(box.x);
  const ny = clamp01(box.y);
  const nw = Math.max(0.02, Math.min(1 - nx, box.width));
  const nh = Math.max(0.02, Math.min(1 - ny, box.height));

  const sx = Math.floor(nx * img.width);
  const sy = Math.floor(ny * img.height);
  const sw = Math.max(16, Math.floor(nw * img.width));
  const sh = Math.max(16, Math.floor(nh * img.height));

  let dw = sw;
  let dh = sh;
  if (dw > maxDimension || dh > maxDimension) {
    const ratio = Math.min(maxDimension / dw, maxDimension / dh);
    dw = Math.round(dw * ratio);
    dh = Math.round(dh * ratio);
  }

  const canvas = document.createElement("canvas");
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext("2d");
  if (!ctx) return sourceDataUrl;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, dw, dh);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
  return canvas.toDataURL("image/jpeg", quality);
}

export type RotationDeg = 0 | 90 | 180 | 270;

export function normalizeRotationDeg(deg: number): RotationDeg {
  const mod = ((Math.round(deg) % 360) + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) return mod;
  return 0;
}

export function getNextRotationDeg(current: RotationDeg, delta: 90 | -90 = 90): RotationDeg {
  return normalizeRotationDeg(current + delta);
}

/**
 * 始终基于原始上传图片进行单次无累积失真旋转（0° 直接无损返回原图）
 */
export async function rotateImageFromOrigin(
  originDataUrl: string,
  targetDegrees: RotationDeg
): Promise<{ dataUrl: string; width: number; height: number; sizeKb: number }> {
  const img = await loadHtmlImage(originDataUrl);
  if (targetDegrees === 0) {
    return {
      dataUrl: originDataUrl,
      width: img.width,
      height: img.height,
      sizeKb: Math.round((originDataUrl.length * 3) / 4 / 1024),
    };
  }

  const swapAxes = targetDegrees === 90 || targetDegrees === 270;
  const canvas = document.createElement("canvas");
  canvas.width = swapAxes ? img.height : img.width;
  canvas.height = swapAxes ? img.width : img.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return {
      dataUrl: originDataUrl,
      width: img.width,
      height: img.height,
      sizeKb: Math.round((originDataUrl.length * 3) / 4 / 1024),
    };
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((targetDegrees * Math.PI) / 180);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);

  const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
  return {
    dataUrl,
    width: canvas.width,
    height: canvas.height,
    sizeKb: Math.round((dataUrl.length * 3) / 4 / 1024),
  };
}

/**
 * 旋转拍摄歪斜的作业或试卷图片（兼容旧调用）
 */
export async function rotateImageDataUrl(
  sourceDataUrl: string,
  degrees: 90 | -90 = 90
): Promise<{ dataUrl: string; width: number; height: number; sizeKb: number }> {
  return rotateImageFromOrigin(sourceDataUrl, normalizeRotationDeg(degrees));
}

/**
 * 将已有 DataURL 按指定最大边与质量缩放，用于切题低流量图（~960px）或历史小缩略图（~520px）
 */
export async function downscaleImageDataUrl(
  sourceDataUrl: string,
  maxDimension = 960,
  quality = 0.72
): Promise<string> {
  if (!sourceDataUrl) return "";
  try {
    const img = await loadHtmlImage(sourceDataUrl);
    let { width, height } = img;
    if (width > maxDimension || height > maxDimension) {
      const ratio = Math.min(maxDimension / width, maxDimension / height);
      width = Math.max(16, Math.round(width * ratio));
      height = Math.max(16, Math.round(height * ratio));
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return sourceDataUrl;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", quality);
  } catch {
    return sourceDataUrl;
  }
}
