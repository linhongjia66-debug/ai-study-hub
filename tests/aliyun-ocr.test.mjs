import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {
  buildAliyunV3Headers,
  mapSubjectToAliyun,
  parseAliyunPaperCutData,
  percentEncode,
} from "../src/lib/aliyun-ocr.ts";

test("mapSubjectToAliyun maps Chinese subject names to valid Aliyun OCR enums", () => {
  assert.equal(mapSubjectToAliyun("物理"), "Physics");
  assert.equal(mapSubjectToAliyun("数学"), "Math");
  assert.equal(mapSubjectToAliyun("英语"), "English");
  assert.equal(mapSubjectToAliyun("自动识别"), "default");
  assert.equal(mapSubjectToAliyun("其他"), "default");
  assert.equal(mapSubjectToAliyun(undefined), "default");
});

test("buildAliyunV3Headers generates valid ACS3-HMAC-SHA256 headers and signature", () => {
  const body = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const res = buildAliyunV3Headers({
    accessKeyId: "LTAI5tTestKeyId",
    accessKeySecret: "TestSecretKey123",
    host: "ocr-api.cn-hangzhou.aliyuncs.com",
    action: "RecognizeEduPaperCut",
    version: "2021-07-07",
    query: { ImageType: "photo", CutType: "question", OutputOricoord: "true" },
    bodyBytes: body,
    isoDate: "2026-12-10T08:00:00Z",
    nonce: "nonce123456",
  });

  // Query 参数必须按字典序排列
  assert.equal(
    res.url,
    "https://ocr-api.cn-hangzhou.aliyuncs.com/?CutType=question&ImageType=photo&OutputOricoord=true"
  );
  const expectedPayloadHash = crypto.createHash("sha256").update(body).digest("hex");
  assert.equal(res.headers["x-acs-content-sha256"], expectedPayloadHash);
  assert.equal(res.headers["Content-Type"], "application/octet-stream");
  assert.match(
    res.headers.Authorization,
    /^ACS3-HMAC-SHA256 Credential=LTAI5tTestKeyId,SignedHeaders=host;x-acs-action;x-acs-content-sha256;x-acs-date;x-acs-signature-nonce;x-acs-version,Signature=[0-9a-f]{64}$/
  );
  assert.equal(percentEncode("a b*!"), "a%20b%2A%21");
});

test("parseAliyunPaperCutData converts Aliyun pixel polygons into normalized boxes and preserves ocrText", () => {
  const sampleData = JSON.stringify({
    page_list: [
      {
        angle: 0,
        orgWidth: 1000,
        orgHeight: 2000,
        width: 1000,
        height: 2000,
        subject_list: [
          {
            ids: ["2-1"],
            text: "2-1 如图所示，固定在墙壁上的圆环受三条绳索拉力作用，求三力的合力。",
            content_list_info: [
              {
                pos: [
                  { x: 150, y: 400 },
                  { x: 900, y: 400 },
                  { x: 900, y: 600 },
                  { x: 150, y: 600 },
                ],
              },
            ],
          },
          {
            ids: ["2"],
            text: "2. 三角形按角分类可以分为() A.锐角 B.直角 C.钝角",
            prism_wordsInfo: [
              {
                word: "2. 三角形按角分类可以分为()",
                pos: [
                  { x: 150, y: 700 },
                  { x: 850, y: 700 },
                  { x: 850, y: 800 },
                  { x: 150, y: 800 },
                ],
              },
              {
                word: "A.锐角 B.直角 C.钝角",
                pos: [
                  { x: 150, y: 820 },
                  { x: 850, y: 820 },
                  { x: 850, y: 900 },
                  { x: 150, y: 900 },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  const regions = parseAliyunPaperCutData(sampleData, 1700000000000);
  assert.equal(regions.length, 2);

  assert.equal(regions[0].indexLabel, "2-1");
  assert.equal(regions[0].subject, "物理");
  assert.equal(regions[0].source, "aliyun_ocr");
  assert.equal(regions[0].hasDiagram, true);
  assert.ok(regions[0].ocrText?.includes("圆环受三条绳索拉力"));
  // x: 0.15 - 0.004 = 0.146, y: 0.20 - 0.004 = 0.196
  assert.ok(Math.abs(regions[0].bbox.x - 0.146) < 0.002);
  assert.ok(Math.abs(regions[0].bbox.y - 0.196) < 0.002);
  assert.ok(Math.abs(regions[0].bbox.width - 0.758) < 0.002);
  assert.ok(Math.abs(regions[0].bbox.height - 0.108) < 0.002);

  assert.equal(regions[1].indexLabel, "第 2 题");
  assert.equal(regions[1].subject, "数学");
  assert.equal(regions[1].hasOptions, true);
  assert.ok(regions[1].bbox.y > 0.34 && regions[1].bbox.y < 0.36);
  assert.ok(regions[1].bbox.y + regions[1].bbox.height > 0.45);
});
