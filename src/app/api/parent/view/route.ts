import { NextResponse } from "next/server";
import { getParentSnapshotByCode, normalizeParentShareCode } from "@/lib/server-db";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const rawCode = url.searchParams.get("code") || "";
  const normalized = normalizeParentShareCode(rawCode);

  if (!normalized) {
    return NextResponse.json(
      { error: "请输入正确的 8 位家长查看码（例如 K7M9-P3QX）。" },
      { status: 400 }
    );
  }

  const snapshot = await getParentSnapshotByCode(normalized);
  if (!snapshot) {
    return NextResponse.json(
      { error: "未找到该查看码对应的学生学情，可能已刷新或已关闭访问。" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    code: normalized,
    ...snapshot,
  });
}
