// GET /api/todo/moments[?days=45] → { today, moments }   (visa-run landings read from the run boards)
import { NextRequest, NextResponse } from "next/server";
import { runMoments } from "@/lib/todo/moments";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const days = Math.min(60, Math.max(1, Number(req.nextUrl.searchParams.get("days")) || 45));
    return NextResponse.json(await runMoments(days), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "moments failed" }, { status: 500 });
  }
}
