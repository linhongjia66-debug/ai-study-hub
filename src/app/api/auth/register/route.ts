import { NextResponse } from "next/server";
import { z } from "zod";
import { buildSessionCookieHeader, signSessionToken } from "@/lib/server-auth";
import { getDbDriverAsync, registerUser } from "@/lib/server-db";

export const runtime = "nodejs";

const schema = z.object({
  username: z.string().min(2).max(32),
  displayName: z.string().min(1).max(32).optional(),
  password: z.string().min(4).max(64),
  role: z.enum(["student", "teacher"]),
});

export async function POST(req: Request) {
  try {
    const body = schema.parse(await req.json());
    const user = await registerUser({
      username: body.username,
      displayName: body.displayName || body.username,
      password: body.password,
      role: body.role,
    });
    const token = signSessionToken({ uid: user.id, role: user.role });
    const storageDriver = await getDbDriverAsync();
    return NextResponse.json(
      { user, peers: [], storageDriver },
      { headers: { "Set-Cookie": buildSessionCookieHeader(token) } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "注册失败，请检查输入";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
