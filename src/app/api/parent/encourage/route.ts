import { NextResponse } from "next/server";
import { z } from "zod";
import { appendParentEncouragementByCode, normalizeParentShareCode } from "@/lib/server-db";

export const runtime = "nodejs";

const reqSchema = z.object({
  code: z.string().min(4),
  badge: z.string().max(24).optional(),
  content: z.string().min(1).max(120),
  authorLabel: z.string().max(16).optional(),
});

export async function POST(req: Request) {
  try {
    const body = reqSchema.parse(await req.json());
    const normalized = normalizeParentShareCode(body.code);
    if (!normalized) {
      return NextResponse.json({ error: "家长查看码格式不正确" }, { status: 400 });
    }
    const message = await appendParentEncouragementByCode(normalized, {
      badge: body.badge,
      content: body.content,
      authorLabel: body.authorLabel,
    });
    return NextResponse.json({ ok: true, message });
  } catch (err) {
    const message = err instanceof Error ? err.message : "发送鼓励失败，请稍后重试";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
