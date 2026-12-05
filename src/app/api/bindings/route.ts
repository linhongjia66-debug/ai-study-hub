import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionFromRequest } from "@/lib/server-auth";
import {
  bindByInviteCode,
  getUserById,
  listBoundPeers,
  resetUserInviteCode,
  unbindPair,
} from "@/lib/server-db";

export const runtime = "nodejs";

const bindSchema = z.object({
  inviteCode: z.string().min(3).max(24),
});

const unbindSchema = z.object({
  peerId: z.string().min(1),
});

export async function POST(req: Request) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "请先登录后再进行绑定" }, { status: 401 });
  }
  try {
    const body = bindSchema.parse(await req.json());
    const peer = await bindByInviteCode(session.uid, body.inviteCode);
    const peers = await listBoundPeers(session.uid, session.role);
    return NextResponse.json({ peer, peers });
  } catch (err) {
    const message = err instanceof Error ? err.message : "绑定失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }
  try {
    const body = unbindSchema.parse(await req.json());
    await unbindPair(session.uid, body.peerId);
    const peers = await listBoundPeers(session.uid, session.role);
    return NextResponse.json({ peers });
  } catch (err) {
    const message = err instanceof Error ? err.message : "解除绑定失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PATCH(req: Request) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }
  try {
    const user = await getUserById(session.uid);
    if (!user) {
      return NextResponse.json({ error: "用户不存在" }, { status: 404 });
    }
    const inviteCode = await resetUserInviteCode(user.id);
    return NextResponse.json({ inviteCode });
  } catch (err) {
    const message = err instanceof Error ? err.message : "刷新邀请码失败";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
