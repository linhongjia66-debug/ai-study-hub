import { NextResponse } from "next/server";
import { z } from "zod";
import { buildSessionCookieHeader, signSessionToken } from "@/lib/server-auth";
import { authenticateUser, getDbDriverAsync, listBoundPeers } from "@/lib/server-db";

export const runtime = "nodejs";

const schema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
  expectedRole: z.enum(["student", "teacher"]).optional(),
});

export async function POST(req: Request) {
  try {
    const body = schema.parse(await req.json());
    const user = await authenticateUser(body);
    const peers = await listBoundPeers(user.id, user.role);
    const token = signSessionToken({ uid: user.id, role: user.role });
    const storageDriver = await getDbDriverAsync();
    return NextResponse.json(
      { user, peers, storageDriver },
      { headers: { "Set-Cookie": buildSessionCookieHeader(token, req) } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "登录失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
