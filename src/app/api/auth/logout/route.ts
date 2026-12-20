import { NextResponse } from "next/server";
import { buildClearCookieHeader } from "@/lib/server-auth";

export const runtime = "nodejs";

export async function POST(req: Request) {
  return NextResponse.json(
    { ok: true },
    { headers: { "Set-Cookie": buildClearCookieHeader(req) } }
  );
}
