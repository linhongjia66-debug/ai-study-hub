import { NextResponse } from "next/server";
import { buildClearCookieHeader, getSessionFromRequest } from "@/lib/server-auth";
import { getDbDriverAsync, getUserById, listBoundPeers } from "@/lib/server-db";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const storageDriver = await getDbDriverAsync();
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ user: null, peers: [], storageDriver });
  }
  const user = await getUserById(session.uid);
  if (!user || (user.status && user.status !== "active")) {
    return NextResponse.json(
      { user: null, peers: [], storageDriver },
      { headers: { "Set-Cookie": buildClearCookieHeader(req) } }
    );
  }
  const peers = await listBoundPeers(user.id, user.role);
  return NextResponse.json({ user, peers, storageDriver });
}
