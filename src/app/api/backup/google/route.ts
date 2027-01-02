// GET    /api/backup/google          → off to Google's consent screen (Drive, app-created files only)
// POST   /api/backup/google {month}  → build that month's workbook and put it in Drive now
// DELETE /api/backup/google          → disconnect (revoke + forget the token)
import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { driveAuthUrl, driveBackupMonth, driveConfigured, driveDisconnect } from "@/lib/backup/drive";
import { redirectUri, siteOrigin } from "@/lib/backup/origin";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET(req: NextRequest) {
  if (!driveConfigured()) return NextResponse.redirect(`${siteOrigin(req)}/backup?drive=noconfig`);
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(driveAuthUrl(redirectUri(req), state));
  res.cookies.set("tm7_drive_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/backup/google", maxAge: 600 });
  return res;
}

export async function POST(req: NextRequest) {
  try {
    const { month } = (await req.json()) as { month?: string };
    if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "month=YYYY-MM required" }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await driveBackupMonth(month)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "drive backup failed" }, { status: 500 });
  }
}

export async function DELETE() {
  try { await driveDisconnect(); return NextResponse.json({ ok: true }); }
  catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 500 }); }
}
