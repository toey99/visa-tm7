// GET /api/visarun/ahead?days=30 → visa-run customers already booked for today and the coming days
import { NextRequest, NextResponse } from "next/server";
import { runAhead } from "@/lib/visarun/ahead";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    return NextResponse.json(await runAhead(Number(req.nextUrl.searchParams.get("days")) || 30), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "ahead failed" }, { status: 500 });
  }
}
