import crypto from "node:crypto";
import type { DetectedQuestionRegion, NormalizedBox, Subject } from "@/types/study";

const ALIYUN_OCR_HOST = "ocr-api.cn-hangzhou.aliyuncs.com";
const ALIYUN_OCR_ACTION = "RecognizeEduPaperCut";
const ALIYUN_OCR_VERSION = "2021-07-07";

export interface AliyunOcrConfig {
  accessKeyId: string;
  accessKeySecret: string;
  endpoint: string;
}

export interface AliyunOcrPoint {
  x: number;
  y: number;
}

export interface AliyunPaperCutResult {
  requestId?: string;
  regions: DetectedQuestionRegion[];
  rawCount: number;
}

/**
 * 解析阿里云 OCR 配置：优先使用服务端 Cloudflare Worker Secret / 环境变量，
 * 也兼容调试请求头覆盖（不会把密钥暴露到前端）。
 */
export function resolveAliyunOcrConfig(req?: Request): AliyunOcrConfig | null {
  const ak = (
    req?.headers.get("x-aliyun-ocr-ak") ||
    process.env.ALIYUN_OCR_ACCESS_KEY_ID ||
    ""
  ).trim();
  const sk = (
    req?.headers.get("x-aliyun-ocr-sk") ||
    process.env.ALIYUN_OCR_ACCESS_KEY_SECRET ||
    ""
  ).trim();
  const endpoint = (
    process.env.ALIYUN_OCR_ENDPOINT || ALIYUN_OCR_HOST
  )
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");

  if (!ak || !sk) return null;
  return { accessKeyId: ak, accessKeySecret: sk, endpoint };
}

/**
 * RFC 3986 严格百分号编码（阿里云 OpenAPI V3 规范要求）
 */
export function percentEncode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

/**
 * 构造阿里云 OpenAPI V3（ACS3-HMAC-SHA256）规范签名头，零第三方 SDK 依赖，原生兼容 Cloudflare Workers
 */
export function buildAliyunV3Headers(params: {
  accessKeyId: string;
  accessKeySecret: string;
  host: string;
  action: string;
  version: string;
  query: Record<string, string>;
  bodyBytes: Uint8Array;
  isoDate?: string;
  nonce?: string;
}): {
  url: string;
  headers: Record<string, string>;
  canonicalRequest: string;
  signature: string;
} {
  const isoDate =
    params.isoDate || new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const nonce = params.nonce || crypto.randomUUID().replace(/-/g, "");
  const payloadHash = crypto
    .createHash("sha256")
    .update(params.bodyBytes)
    .digest("hex");

  const sortedQueryKeys = Object.keys(params.query).sort();
  const canonicalQueryString = sortedQueryKeys
    .map((k) => `${percentEncode(k)}=${percentEncode(params.query[k])}`)
    .join("&");

  const headerMap: Record<string, string> = {
    host: params.host,
    "x-acs-action": params.action,
    "x-acs-content-sha256": payloadHash,
    "x-acs-date": isoDate,
    "x-acs-signature-nonce": nonce,
    "x-acs-version": params.version,
  };

  const signedHeaderKeys = Object.keys(headerMap).sort();
  const canonicalHeaders = signedHeaderKeys
    .map((k) => `${k}:${headerMap[k].trim()}\n`)
    .join("");
  const signedHeaders = signedHeaderKeys.join(";");

  const canonicalRequest = [
    "POST",
    "/",
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const hashedCanonicalRequest = crypto
    .createHash("sha256")
    .update(canonicalRequest, "utf8")
    .digest("hex");
  const stringToSign = `ACS3-HMAC-SHA256\n${hashedCanonicalRequest}`;
  const signature = crypto
    .createHmac("sha256", params.accessKeySecret)
    .update(stringToSign, "utf8")
    .digest("hex");

  const authorization = `ACS3-HMAC-SHA256 Credential=${params.accessKeyId},SignedHeaders=${signedHeaders},Signature=${signature}`;
  const url = `https://${params.host}/${canonicalQueryString ? `?${canonicalQueryString}` : ""}`;

  return {
    url,
    canonicalRequest,
    signature,
    headers: {
      Host: params.host,
      "Content-Type": "application/octet-stream",
      "x-acs-action": params.action,
      "x-acs-version": params.version,
      "x-acs-date": isoDate,
      "x-acs-signature-nonce": nonce,
      "x-acs-content-sha256": payloadHash,
      Authorization: authorization,
    },
  };
}

/**
 * 将 data:image/...;base64,... 转为二进制 Uint8Array
 */
export function decodeImageDataUrl(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(",");
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const bin = Buffer.from(b64.trim(), "base64");
  if (bin.length < 32) {
    throw new Error("图片二进制数据无效");
  }
  return new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength);
}

function guessSubjectFromText(text: string): Subject {
  const t = text || "";
  if (/[a-zA-Z]{4,}\s+[a-zA-Z]{3,}/.test(t) && !/[\u4e00-\u9fa5]{12,}/.test(t)) {
    return "英语";
  }
  if (
    /马克思主义|唯物|辩证|矛盾|社会主义|人民代表大会|人大|政协|宏观调控|市场经济|法治|宪法|依法治国|文化自信|价值观|意识形态|政党|主权|外交政策|国家利益|新质生产力|高质量发展|基层群众自治|全过程人民民主|供给侧|财政政策|货币政策/.test(
      t
    )
  ) {
    return "政治";
  }
  if (
    /朝代|王朝|变法|条约|辛亥革命|洋务运动|维新|抗日战争|新文化运动|五四运动|文艺复兴|宗教改革|启蒙运动|工业革命|新航路|殖民|分封制|宗法制|科举制|郡县制|史料|公元前/.test(
      t
    )
  ) {
    return "历史";
  }
  if (
    /经纬度|经线|纬线|气压带|风带|季风|洋流|气候类型|等高线|等压线|等温线|板块构造|河流地貌|流域|水循环|植被带|土壤|热力环流|正午太阳高度|昼夜长短|锋面/.test(
      t
    )
  ) {
    return "地理";
  }
  if (
    /文言文|古诗|诗词|默写|语病|病句|成语|修辞手法|比喻|拟人|散文|小说阅读|议论文|名句名篇|译文|注音|字形/.test(
      t
    )
  ) {
    return "语文";
  }
  if (/受力|拉力|速度|加速度|摩擦|滑轮|重力|牛顿|电流|电压|电阻|磁场|合力|力偶|kN|m\/s/.test(t)) {
    return "物理";
  }
  if (/溶液|摩尔|化学式|反应|沉淀|离子|氧化|还原|气体|pH|mol/.test(t)) {
    return "化学";
  }
  if (/细胞|基因|DNA|RNA|遗传|光合|呼吸作用|酶|种群|生态系统/.test(t)) {
    return "生物";
  }
  if (/函数|方程|三角形|圆|导数|向量|数列|概率|不等式|代数式|sin|cos|tan/.test(t)) {
    return "数学";
  }
  // 无法从 OCR 文本明确判断时返回「其他」，绝不硬编码误判成物理，由后续视觉大模型精准定学科
  return "其他";
}

function collectPointsFromUnknown(node: unknown, out: AliyunOcrPoint[]): void {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      if (
        item &&
        typeof item === "object" &&
        "x" in item &&
        "y" in item &&
        Number.isFinite(Number((item as { x: unknown }).x)) &&
        Number.isFinite(Number((item as { y: unknown }).y))
      ) {
        out.push({
          x: Number((item as { x: unknown }).x),
          y: Number((item as { y: unknown }).y),
        });
      } else {
        collectPointsFromUnknown(item, out);
      }
    }
    return;
  }
  if (typeof node === "object") {
    const obj = node as Record<string, unknown>;
    if (Array.isArray(obj.pos)) collectPointsFromUnknown(obj.pos, out);
    if (Array.isArray(obj.coord_point)) collectPointsFromUnknown(obj.coord_point, out);
    if (obj.coord_point && typeof obj.coord_point === "object" && !Array.isArray(obj.coord_point)) {
      const cp = obj.coord_point as Record<string, unknown>;
      if (Array.isArray(cp.x) && Array.isArray(cp.y)) {
        const len = Math.min(cp.x.length, cp.y.length);
        for (let i = 0; i < len; i++) {
          const px = Number(cp.x[i]);
          const py = Number(cp.y[i]);
          if (Number.isFinite(px) && Number.isFinite(py)) out.push({ x: px, y: py });
        }
      }
    }
    if (Array.isArray(obj.content_list_info)) {
      collectPointsFromUnknown(obj.content_list_info, out);
    }
    if (Array.isArray(obj.element_list)) {
      collectPointsFromUnknown(obj.element_list, out);
    }
    if (Array.isArray(obj.prism_wordsInfo)) {
      collectPointsFromUnknown(obj.prism_wordsInfo, out);
    }
  }
}

function pointsToNormalizedBox(
  points: AliyunOcrPoint[],
  pageWidth: number,
  pageHeight: number
): NormalizedBox | null {
  if (points.length === 0 || pageWidth <= 0 || pageHeight <= 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return null;

  // 加极轻微 0.4% 安全防切边留白，严格保持读光 OCR 的像素级定位精度
  const padX = 0.004;
  const padY = 0.004;
  const x = Math.max(0, Math.min(0.96, minX / pageWidth - padX));
  const y = Math.max(0, Math.min(0.96, minY / pageHeight - padY));
  const x2 = Math.max(x + 0.03, Math.min(1, maxX / pageWidth + padX));
  const y2 = Math.max(y + 0.025, Math.min(1, maxY / pageHeight + padY));
  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    width: Number((x2 - x).toFixed(4)),
    height: Number((y2 - y).toFixed(4)),
  };
}

function extractTextFromSubject(item: Record<string, unknown>): string {
  if (typeof item.text === "string" && item.text.trim()) {
    return item.text.trim();
  }
  const parts: string[] = [];
  if (Array.isArray(item.prism_wordsInfo)) {
    for (const w of item.prism_wordsInfo) {
      if (w && typeof w === "object" && typeof (w as { word?: unknown }).word === "string") {
        parts.push(String((w as { word: string }).word).trim());
      }
    }
  }
  if (parts.length === 0 && Array.isArray(item.element_list)) {
    for (const el of item.element_list) {
      if (el && typeof el === "object" && typeof (el as { text?: unknown }).text === "string") {
        parts.push(String((el as { text: string }).text).trim());
      }
    }
  }
  return parts.filter(Boolean).join("\n").trim();
}

/**
 * 解析阿里云 RecognizeEduPaperCut 返回的 Data JSON 字符串，转换为前端统一题目框数组
 */
export function parseAliyunPaperCutData(
  rawData: string | Record<string, unknown>,
  nowMs = Date.now()
): DetectedQuestionRegion[] {
  const parsed: Record<string, unknown> =
    typeof rawData === "string" ? (JSON.parse(rawData) as Record<string, unknown>) : rawData;

  const pages: Record<string, unknown>[] = Array.isArray(parsed.page_list)
    ? (parsed.page_list as Record<string, unknown>[])
    : [parsed];

  const regions: DetectedQuestionRegion[] = [];

  for (const page of pages) {
    const pageWidth = Number(page.orgWidth || page.width || parsed.orgWidth || parsed.width || 0);
    const pageHeight = Number(
      page.orgHeight || page.height || parsed.orgHeight || parsed.height || 0
    );

    const subjectList = Array.isArray(page.subject_list)
      ? (page.subject_list as Record<string, unknown>[])
      : Array.isArray(page.part_info)
        ? (page.part_info as Record<string, unknown>[])
        : [];

    subjectList.forEach((subj, idx) => {
      const points: AliyunOcrPoint[] = [];
      // 优先使用 content_list_info / coord_point / pos，其次回退到 prism_wordsInfo
      if (Array.isArray(subj.content_list_info) && subj.content_list_info.length > 0) {
        collectPointsFromUnknown(subj.content_list_info, points);
      }
      if (points.length === 0 && subj.coord_point) {
        collectPointsFromUnknown({ coord_point: subj.coord_point }, points);
      }
      if (points.length === 0 && Array.isArray(subj.pos)) {
        collectPointsFromUnknown(subj.pos, points);
      }
      if (points.length === 0) {
        collectPointsFromUnknown(subj, points);
      }

      // 若页面未显式返回宽高，无法精确归一化则跳过
      const bbox = pointsToNormalizedBox(points, pageWidth, pageHeight);
      if (!bbox) return;
      // 过滤面积极小的噪声块（如页眉页码）
      if (bbox.width < 0.06 || bbox.height < 0.022) return;

      const text = extractTextFromSubject(subj);
      const ids = Array.isArray(subj.ids)
        ? subj.ids.map((x) => String(x || "").trim()).filter(Boolean)
        : [];
      const firstId = ids[0] || "";
      const indexLabel = firstId
        ? /^\d+$/.test(firstId)
          ? `第 ${firstId} 题`
          : firstId
        : `第 ${regions.length + 1} 题`;

      const cleanSummary = text.replace(/\s+/g, " ").trim().slice(0, 48) || `题目 ${idx + 1}`;
      const hasOptions = /\bA[.、．\s]|\[A\]|（A）/.test(text) && /\bB[.、．\s]|\[B\]/.test(text);
      const hasDiagram = /如图|图甲|图乙|所示|题\s*\d|装置|图像|坐标/.test(text);

      regions.push({
        id: `reg-ali-${nowMs}-${regions.length}`,
        indexLabel,
        bbox,
        summary: cleanSummary,
        subject: guessSubjectFromText(text),
        statusGuess: "unknown",
        hasRedMark: false,
        hasOptions,
        hasDiagram,
        ocrText: text || undefined,
        source: "aliyun_ocr",
      });
    });
  }

  // 按视觉阅读顺序排序（先从上到下，若明显左右双栏则左栏优先）
  regions.sort((a, b) => {
    const sameRow = Math.abs(a.bbox.y - b.bbox.y) < 0.04;
    if (sameRow) return a.bbox.x - b.bbox.x;
    return a.bbox.y - b.bbox.y;
  });

  return regions;
}

const SUBJECT_TO_ALIYUN: Record<string, string> = {
  物理: "Physics",
  数学: "Math",
  化学: "Chemistry",
  生物: "Biology",
  英语: "English",
  语文: "Chinese",
  历史: "History",
  地理: "Geography",
  政治: "Politics",
};

export function mapSubjectToAliyun(subject?: string): string {
  const s = (subject || "").trim();
  if (!s || s === "自动识别" || s === "其他") return "default";
  if (SUBJECT_TO_ALIYUN[s]) return SUBJECT_TO_ALIYUN[s];
  if (/^(default|Math|Chinese|English|Physics|Chemistry|Biology|History|Geography|Politics)$/.test(s)) {
    return s;
  }
  return "default";
}

/**
 * 调用阿里云读光 OCR「试卷切题识别」（RecognizeEduPaperCut）
 */
export async function callAliyunEduPaperCut(
  config: AliyunOcrConfig,
  imageDataUrl: string,
  options?: {
    cutType?: "question" | "answer";
    imageType?: "photo" | "scan";
    subject?: string;
    timeoutMs?: number;
  }
): Promise<AliyunPaperCutResult> {
  const bodyBytes = decodeImageDataUrl(imageDataUrl);
  const query: Record<string, string> = {
    CutType: options?.cutType || "question",
    ImageType: options?.imageType || "photo",
    OutputOricoord: "true",
    Subject: mapSubjectToAliyun(options?.subject),
  };

  const { url, headers } = buildAliyunV3Headers({
    accessKeyId: config.accessKeyId,
    accessKeySecret: config.accessKeySecret,
    host: config.endpoint,
    action: ALIYUN_OCR_ACTION,
    version: ALIYUN_OCR_VERSION,
    query,
    bodyBytes,
  });

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: new Blob([bodyBytes.slice()]),
    signal: AbortSignal.timeout(options?.timeoutMs ?? 25000),
  });

  const json = (await res.json().catch(() => ({}))) as {
    RequestId?: string;
    Code?: string;
    Message?: string;
    Data?: string | Record<string, unknown>;
  };

  if (!res.ok || json.Code) {
    const code = json.Code || `HTTP_${res.status}`;
    const msg = json.Message || "阿里云读光 OCR 调用失败";
    throw new Error(`阿里云读光 OCR 错误（${code}）：${msg}`);
  }

  if (!json.Data) {
    throw new Error("阿里云读光 OCR 未返回切题数据");
  }

  const regions = parseAliyunPaperCutData(json.Data);
  return {
    requestId: json.RequestId,
    regions,
    rawCount: regions.length,
  };
}
