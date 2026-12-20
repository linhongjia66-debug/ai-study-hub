import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildEnglishAgentSystemPrompt,
  buildEnglishDrillCheckPrompt,
  buildEnglishEssayOcrPrompt,
  buildEnglishEssayReviewSystemPrompt,
  extractJsonPayload,
} from "@/lib/ai-prompts";
import {
  callDeepSeekJson,
  resolveAiConfig,
  runToolCallingLoop,
  type AgentChatMessage,
  type AgentToolDefinition,
} from "@/lib/deepseek-client";
import {
  ENGLISH_ERROR_CATEGORIES,
  type EnglishErrorCategory,
  type EnglishErrorMemoryItem,
  type EnglishEssayType,
  type EnglishGradeTrack,
  type EssayReviewRecord,
  type EssayReviewSentenceIssue,
} from "@/types/study";

export const runtime = "nodejs";

const errorMemoryItemSchema = z.object({
  id: z.string(),
  category: z.string(),
  pattern: z.string(),
  correctionRule: z.string(),
  occurrences: z.number().int().min(1).default(1),
  status: z.enum(["active", "improving", "resolved"]).default("active"),
  lastSeenAt: z.string(),
  createdAt: z.string(),
});

const reqSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("ocr_essay"),
    imageDataUrl: z.string().min(20),
  }),
  z.object({
    action: z.literal("review_essay"),
    gradeTrack: z.enum(["middle_school", "high_school"]).default("high_school"),
    essayType: z
      .enum(["application", "continuation", "practical", "general"])
      .default("application"),
    promptTitle: z.string().max(400).default(""),
    essayText: z.string().min(10, "请先输入或核对至少 10 个字符的英文作文内容").max(12000),
    errorMemory: z.array(errorMemoryItemSchema).default([]),
  }),
  z.object({
    action: z.literal("check_drill"),
    gradeTrack: z.enum(["middle_school", "high_school"]).default("high_school"),
    drillPrompt: z.string().min(4).max(4000),
    drillSubmission: z.string().min(3, "请先输入你的闭卷仿写句子").max(4000),
    errorMemory: z.array(errorMemoryItemSchema).default([]),
  }),
  z.object({
    action: z.literal("chat"),
    gradeTrack: z.enum(["middle_school", "high_school"]).default("high_school"),
    messages: z
      .array(
        z.object({
          role: z.enum(["user", "assistant"]),
          content: z.string().min(1).max(6000),
        })
      )
      .min(1),
    errorMemory: z.array(errorMemoryItemSchema).default([]),
    recentReviewsSummary: z.string().max(3000).default(""),
    profileWeakSummary: z.string().max(2000).default(""),
  }),
]);

function normalizeEnglishCategory(raw: unknown): EnglishErrorCategory {
  const s = String(raw || "").trim();
  if (ENGLISH_ERROR_CATEGORIES.includes(s as EnglishErrorCategory)) {
    return s as EnglishErrorCategory;
  }
  if (/时态|语态|过去|现在|将来|被动/.test(s)) return "时态语态";
  if (/主谓|单复数|三单/.test(s)) return "主谓一致";
  if (/中式|翻译|地道|母语/.test(s)) return "中式表达";
  if (/搭配|介词|短语|固定/.test(s)) return "固定搭配";
  if (/拼写|词性|词汇|单词/.test(s)) return "词性拼写";
  if (/从句|句型|非谓语|倒装|长难句/.test(s)) return "从句结构";
  if (/审题|要点|遗漏|跑题|格式/.test(s)) return "审题遗漏";
  return "衔接连贯";
}

function getDefaultMaxScore(gradeTrack: EnglishGradeTrack, essayType: EnglishEssayType): number {
  if (gradeTrack === "high_school" && essayType === "continuation") return 25;
  return 15;
}

function mergeErrorMemory(
  existing: EnglishErrorMemoryItem[],
  incoming: { category: EnglishErrorCategory; pattern: string; correctionRule: string }[]
): EnglishErrorMemoryItem[] {
  const nowIso = new Date().toISOString();
  const next = existing.map((item) => ({ ...item }));

  for (const inc of incoming) {
    const cleanPattern = inc.pattern.trim().slice(0, 120);
    const cleanRule = inc.correctionRule.trim().slice(0, 200);
    if (!cleanPattern) continue;

    const match = next.find(
      (item) =>
        item.category === inc.category &&
        (item.pattern.toLowerCase().includes(cleanPattern.toLowerCase().slice(0, 12)) ||
          cleanPattern.toLowerCase().includes(item.pattern.toLowerCase().slice(0, 12)))
    );

    if (match) {
      match.occurrences += 1;
      match.status = "active";
      match.lastSeenAt = nowIso;
      if (cleanRule) match.correctionRule = cleanRule;
    } else {
      next.unshift({
        id: `eng-err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        category: inc.category,
        pattern: cleanPattern,
        correctionRule: cleanRule || "写完作文前逐句自查该项语法或搭配。",
        occurrences: 1,
        status: "active",
        lastSeenAt: nowIso,
        createdAt: nowIso,
      });
    }
  }

  return next.slice(0, 80);
}

function formatErrorMemoryForPrompt(list: EnglishErrorMemoryItem[]): string {
  const active = list.filter((e) => e.status !== "resolved").slice(0, 15);
  if (active.length === 0) return "暂无历史英语错因记录。";
  return active
    .map(
      (e, i) =>
        `${i + 1}. [${e.category}]（累计 ${e.occurrences} 次，状态：${
          e.status === "active" ? "高频未消" : "改善中"
        }）${e.pattern} -> 避坑规则：${e.correctionRule}`
    )
    .join("\n");
}

const ENGLISH_AGENT_TOOLS: AgentToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "query_student_memory",
      description:
        "查询当前学生的英语高频错因黑名单、近期英语作文得分情况及薄弱点摘要，用于精准复查历史毛病。",
      parameters: {
        type: "object",
        properties: {
          focus: {
            type: "string",
            description: "关注方向，例如 'all'、'errors'、'essays' 或某个具体语法点",
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "record_english_error",
      description:
        "当发现学生在对话、造句或翻译中暴露了新的习惯性英语错因时，将其记入学生个人英语错因黑名单（若已有同类记录则累加复发次数）。",
      parameters: {
        type: "object",
        properties: {
          category: {
            type: "string",
            enum: ENGLISH_ERROR_CATEGORIES,
            description: "错因大类",
          },
          pattern: {
            type: "string",
            description: "学生具体的错误表达或习惯模式（如：用 because...so 连用）",
          },
          correctionRule: {
            type: "string",
            description: "简洁可执行的考纲避坑规则与正确示范",
          },
        },
        required: ["category", "pattern", "correctionRule"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_english_error_status",
      description:
        "当学生在追问或随堂仿写中明确改掉了某个历史错因时，更新该错因状态为 improving 或 resolved。",
      parameters: {
        type: "object",
        properties: {
          keyword: {
            type: "string",
            description: "历史错因的类别或关键词",
          },
          status: {
            type: "string",
            enum: ["improving", "resolved"],
            description: "新状态",
          },
        },
        required: ["keyword", "status"],
      },
    },
  },
];

export async function POST(req: Request) {
  try {
    const body = reqSchema.parse(await req.json());
    const config = resolveAiConfig(req);

    // ------------------------------------------------------------------
    // 动作 1：作文拍照纯 OCR 转写（保留原错，供学生先核对再提交批改）
    // ------------------------------------------------------------------
    if (body.action === "ocr_essay") {
      if (!config.apiKey) {
        return NextResponse.json({
          demo: true,
          promptTitle: "（演示模式）给外国朋友写一封邀请信介绍校园文化节",
          recognizedText:
            "Dear Tom,\n\nI very happy to invite you come to our school culture festival next Friday. Because it is very interesting, so many students will join it. I hope you can coming.",
          uncertainNotes: "当前未配置 AI API Key，返回示例作文文本以便体验核对与批改流程。",
        });
      }

      const { content } = await callDeepSeekJson(
        config,
        {
          model: config.visionModel,
          temperature: 0.05,
          max_tokens: 2200,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: buildEnglishEssayOcrPrompt() },
            {
              role: "user",
              content: [
                { type: "text", text: "请严格原样转写这张英语作文图片，切勿修改学生原有的拼写或语法错误。" },
                { type: "image_url", image_url: { url: body.imageDataUrl } },
              ],
            },
          ],
        },
        65000
      );

      const parsed = extractJsonPayload(content) as Record<string, unknown>;
      return NextResponse.json({
        demo: false,
        promptTitle: String(parsed.promptTitle || "").trim(),
        recognizedText: String(parsed.recognizedText || "").trim(),
        uncertainNotes: String(parsed.uncertainNotes || "").trim(),
      });
    }

    // ------------------------------------------------------------------
    // 动作 2：英语作文考纲 5 档精批（纯文本推理，结合历史错因黑名单）
    // ------------------------------------------------------------------
    if (body.action === "review_essay") {
      const normalizedMemory: EnglishErrorMemoryItem[] = body.errorMemory.map((e) => ({
        ...e,
        category: normalizeEnglishCategory(e.category),
      }));
      const maxScore = getDefaultMaxScore(body.gradeTrack, body.essayType);

      if (!config.apiKey) {
        const demoReview: EssayReviewRecord = {
          id: `er-demo-${Date.now()}`,
          gradeTrack: body.gradeTrack,
          essayType: body.essayType,
          promptTitle: body.promptTitle || "英语书面表达练习",
          originalText: body.essayText,
          score: Math.round(maxScore * 0.68),
          maxScore,
          bandLabel: "第三档 · 中等偏上（演示模式）",
          summaryComment:
            "当前为无 Key 演示批改：要点基本齐全，但存在典型的中式表达与动词搭配硬伤。配置在线 AI 密钥后将基于考纲词库逐句精批。",
          recurringHits: normalizedMemory.slice(0, 1).map((e) => `${e.category}：${e.pattern}`),
          issues: [
            {
              original: body.essayText.split(/[.!?\n]+/)[0]?.trim() || body.essayText.slice(0, 80),
              issueType: "中式表达 / 固定搭配",
              explanation: "注意英文句子必须有谓语动词，且避免 because...so 连用及副词误修饰动词。",
              corrected: "I am glad to share my ideas with you.",
              upgraded:
                body.gradeTrack === "middle_school"
                  ? "I am more than happy to share my thoughts with you."
                  : "I am writing with great pleasure to share my ideas with you.",
            },
          ],
          upgradedVersion:
            body.gradeTrack === "middle_school"
              ? "Dear Tom,\n\nI am very happy to invite you to our school culture festival next Friday. Since it will be really meaningful, many students plan to take part in it. I sincerely hope you can come and enjoy it with us.\n\nYours,\nLi Hua"
              : "Dear Tom,\n\nI am writing to invite you to attend our annual school culture festival scheduled for next Friday. As the event features a wide range of engaging activities, numerous students are eager to participate. I sincerely hope you will be able to join us.\n\nYours sincerely,\nLi Hua",
          drillPrompt:
            "1. 我非常高兴邀请你参加下周五举办的校园文化节。（提示：invite sb. to do / scheduled for）\n2. 因为活动内容丰富多彩，所以许多同学都期待参与其中。（提示：避免 because 与 so 连用）",
          createdAt: new Date().toISOString(),
        };
        const updatedMemory = mergeErrorMemory(normalizedMemory, [
          {
            category: "中式表达",
            pattern: "because 与 so 连用或漏掉系动词 be",
            correctionRule: "英文从句中 because/as 与 so 只能留其一；形容词作表语前必加 be 动词。",
          },
        ]);
        return NextResponse.json({
          demo: true,
          review: demoReview,
          updatedErrorMemory: updatedMemory,
        });
      }

      const systemPrompt = buildEnglishEssayReviewSystemPrompt({
        gradeTrack: body.gradeTrack,
        essayType: body.essayType,
        maxScore,
        errorMemorySummary: formatErrorMemoryForPrompt(normalizedMemory),
      });

      const userPrompt = [
        body.promptTitle ? `【作文题目要求】\n${body.promptTitle}` : "【作文题目要求】未提供（请根据正文内容判断立意与要点完整性）",
        `【核对后的学生作文原文】\n${body.essayText}`,
      ].join("\n\n");

      const { content } = await callDeepSeekJson(
        config,
        {
          model: config.chatModel,
          temperature: 0.2,
          max_tokens: 3400,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        },
        80000
      );

      const parsed = extractJsonPayload(content) as Record<string, unknown>;
      const rawScore = Number(parsed.score);
      const safeScore = Number.isFinite(rawScore)
        ? Math.max(0, Math.min(maxScore, Math.round(rawScore * 2) / 2))
        : Math.round(maxScore * 0.65);

      const issues: EssayReviewSentenceIssue[] = Array.isArray(parsed.issues)
        ? parsed.issues
            .map((it) => {
              const obj = it as Record<string, unknown>;
              return {
                original: String(obj.original || "").trim(),
                issueType: String(obj.issueType || "语法/表达").trim(),
                explanation: String(obj.explanation || "").trim(),
                corrected: String(obj.corrected || "").trim(),
                upgraded: String(obj.upgraded || "").trim() || undefined,
              };
            })
            .filter((i) => i.original && (i.explanation || i.corrected))
        : [];

      const extracted = Array.isArray(parsed.extractedErrors)
        ? parsed.extractedErrors
            .map((e) => {
              const obj = e as Record<string, unknown>;
              return {
                category: normalizeEnglishCategory(obj.category),
                pattern: String(obj.pattern || "").trim(),
                correctionRule: String(obj.correctionRule || "").trim(),
              };
            })
            .filter((e) => e.pattern)
        : [];

      const updatedErrorMemory = mergeErrorMemory(normalizedMemory, extracted);
      const review: EssayReviewRecord = {
        id: `er-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        gradeTrack: body.gradeTrack,
        essayType: body.essayType,
        promptTitle: body.promptTitle.trim() || "英语作文考纲精批",
        originalText: body.essayText.trim(),
        score: safeScore,
        maxScore,
        bandLabel: String(parsed.bandLabel || "待定档").trim(),
        summaryComment: String(parsed.summaryComment || "已完成考纲逐句批改，请重点订正下方硬伤句。").trim(),
        recurringHits: Array.isArray(parsed.recurringHits)
          ? parsed.recurringHits.map((x) => String(x || "").trim()).filter(Boolean)
          : [],
        issues,
        upgradedVersion: String(parsed.upgradedVersion || "").trim(),
        drillPrompt: String(parsed.drillPrompt || "请任选上方 2 处修改后的高分句，闭卷重默一遍。").trim(),
        createdAt: new Date().toISOString(),
      };

      return NextResponse.json({
        demo: false,
        review,
        updatedErrorMemory,
      });
    }

    // ------------------------------------------------------------------
    // 动作 3：闭卷仿写验收
    // ------------------------------------------------------------------
    if (body.action === "check_drill") {
      const normalizedMemory: EnglishErrorMemoryItem[] = body.errorMemory.map((e) => ({
        ...e,
        category: normalizeEnglishCategory(e.category),
      }));

      if (!config.apiKey) {
        return NextResponse.json({
          demo: true,
          passed: true,
          feedback:
            "（演示模式）已收到你的闭卷仿写句子！结构完整，配置真实 AI Key 后将逐词检查时态、介词搭配与考纲词汇准确性。",
          updatedErrorMemory: normalizedMemory,
        });
      }

      const { content } = await callDeepSeekJson(
        config,
        {
          model: config.chatModel,
          temperature: 0.15,
          max_tokens: 1400,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: buildEnglishDrillCheckPrompt(body.gradeTrack) },
            {
              role: "user",
              content: `【布置的闭卷仿写题】\n${body.drillPrompt}\n\n【学生闭卷提交】\n${body.drillSubmission}`,
            },
          ],
        },
        55000
      );

      const parsed = extractJsonPayload(content) as Record<string, unknown>;
      const passed = Boolean(parsed.passed);
      const resolvedKeywords = Array.isArray(parsed.resolvedErrorPatterns)
        ? parsed.resolvedErrorPatterns.map((x) => String(x || "").toLowerCase()).filter(Boolean)
        : [];

      const updatedErrorMemory = normalizedMemory.map((item) => {
        if (!passed || resolvedKeywords.length === 0) return item;
        const hay = `${item.category} ${item.pattern}`.toLowerCase();
        if (resolvedKeywords.some((kw) => hay.includes(kw))) {
          return {
            ...item,
            status: item.status === "improving" ? ("resolved" as const) : ("improving" as const),
          };
        }
        return item;
      });

      return NextResponse.json({
        demo: false,
        passed,
        feedback: String(parsed.feedback || "已完成闭卷仿写验收。").trim(),
        updatedErrorMemory,
      });
    }

    // ------------------------------------------------------------------
    // 动作 4：英语提分 Agent 对话（带 Tool Calling 自动读写错因档案）
    // ------------------------------------------------------------------
    let workingMemory: EnglishErrorMemoryItem[] = body.errorMemory.map((e) => ({
      ...e,
      category: normalizeEnglishCategory(e.category),
    }));

    if (!config.apiKey) {
      const lastUser = body.messages[body.messages.length - 1]?.content || "";
      return NextResponse.json({
        demo: true,
        reply: `（演示模式 · 初高中英语提分 Agent）\n\n收到你的问题：「${lastUser.slice(
          0,
          40
        )}」。\n\n- **已读取档案**：当前共记录 ${workingMemory.length} 条个人英语错因。\n- **提分建议**：先在上方「作文考纲精批」提交一篇作文，或配置在线 AI Key 开启 Tool Calling 自动记错与闭卷仿写验收。`,
        toolTraces: [{ name: "query_student_memory", summary: `演示态读取 ${workingMemory.length} 条英语错因` }],
        updatedErrorMemory: workingMemory,
      });
    }

    const studentContext = [
      "【当前英语高频错因黑名单】",
      formatErrorMemoryForPrompt(workingMemory),
      body.recentReviewsSummary ? `\n【近期作文精批摘要】\n${body.recentReviewsSummary}` : "",
      body.profileWeakSummary ? `\n【全科画像摘要】\n${body.profileWeakSummary}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const chatMessages: AgentChatMessage[] = [
      {
        role: "system",
        content: buildEnglishAgentSystemPrompt({
          gradeTrack: body.gradeTrack,
          studentContext,
        }),
      },
      ...body.messages.slice(-14).map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      })),
    ];

    const loopResult = await runToolCallingLoop({
      config,
      model: config.chatModel,
      messages: chatMessages,
      tools: ENGLISH_AGENT_TOOLS,
      executeTool: async (name, args) => {
        if (name === "query_student_memory") {
          return {
            result: {
              activeErrors: workingMemory.filter((e) => e.status !== "resolved"),
              resolvedCount: workingMemory.filter((e) => e.status === "resolved").length,
              recentReviewsSummary: body.recentReviewsSummary || "暂无作文记录",
              profileWeakSummary: body.profileWeakSummary || "暂无全科画像",
            },
            summary: `检索个人英语记忆（活跃错因 ${
              workingMemory.filter((e) => e.status !== "resolved").length
            } 条）`,
          };
        }

        if (name === "record_english_error") {
          const category = normalizeEnglishCategory(args.category);
          const pattern = String(args.pattern || "").trim();
          const correctionRule = String(args.correctionRule || "").trim();
          if (!pattern) {
            return { result: { ok: false, error: "pattern 为空" }, summary: "跳过空错因记录" };
          }
          workingMemory = mergeErrorMemory(workingMemory, [
            { category, pattern, correctionRule },
          ]);
          return {
            result: { ok: true, totalMemoryCount: workingMemory.length },
            summary: `记入英语错因黑名单：[${category}] ${pattern.slice(0, 26)}`,
          };
        }

        if (name === "update_english_error_status") {
          const kw = String(args.keyword || "").trim().toLowerCase();
          const nextStatus = args.status === "resolved" ? "resolved" : "improving";
          let updatedCount = 0;
          workingMemory = workingMemory.map((item) => {
            const hay = `${item.category} ${item.pattern}`.toLowerCase();
            if (kw && hay.includes(kw)) {
              updatedCount += 1;
              return { ...item, status: nextStatus, lastSeenAt: new Date().toISOString() };
            }
            return item;
          });
          return {
            result: { ok: true, updatedCount },
            summary:
              updatedCount > 0
                ? `更新 ${updatedCount} 条错因状态为「${nextStatus === "resolved" ? "已改掉" : "改善中"}」`
                : `未匹配到关键词「${kw}」对应的错因`,
          };
        }

        return { result: { ok: false, error: "未知工具" }, summary: `忽略未知工具 ${name}` };
      },
    });

    return NextResponse.json({
      demo: false,
      reply: loopResult.content,
      toolTraces: loopResult.toolTraces,
      updatedErrorMemory: workingMemory,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "英语 Agent 请求失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
