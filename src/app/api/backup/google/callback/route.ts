// GET /api/backup/google/callback — Google sends the owner back here after she allows Drive access.
import { NextRequest, NextResponse } from "next/server";
import { driveConnect } from "@/lib/backup/drive";
import { redirectUri, siteOrigin } from "@/lib/backup/origin";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams, back = (v: string) => NextResponse.redirect(`${siteOrigin(req)}/backup?drive=${v}`);
  const want = req.cookies.get("tm7_drive_state")?.value;
  if (q.get("error")) return back("denied");
  if (!want || q.get("state") !== want || !q.get("code")) return back("badstate");
  try { await driveConnect(q.get("code")!, redirectUri(req)); }
  catch (e) { console.error("[backup drive] connect", e); return back("failed"); }
  const res = back("ok");
  res.cookies.set("tm7_drive_state", "", { path: "/api/backup/google", maxAge: 0 });
  return res;
}
