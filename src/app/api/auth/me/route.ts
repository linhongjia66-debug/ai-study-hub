import { NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/server-auth";
import { getDbDriver, getUserById, listBoundPeers } from "@/lib/server-db";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ user: null, peers: [], storageDriver: getDbDriver() });
  }
  const user = await getUserById(session.uid);
  if (!user) {
    return NextResponse.json({ user: null, peers: [], storageDriver: getDbDriver() });
  }
  const peers = await listBoundPeers(user.id, user.role);
  return NextResponse.json({ user, peers, storageDriver: getDbDriver() });
}
