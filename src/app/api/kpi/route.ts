// The owner's own working hours per day — for "profit per hour worked" on the dashboard.
// GET /api/kpi → { hours: { "YYYY-MM-DD": number } }
// PUT /api/kpi { day, hours } → sets (or, with hours null/"" , clears) one day
// One small document: kpi/hours.json. Signed-in users only — the proxy gates this route.
import { NextRequest, NextResponse } from "next/server";
import { blobGetJson, blobPut } from "@/lib/blob";

export const runtime = "nodejs";
const PATH = "kpi/hours.json";
const noStore = { headers: { "Cache-Control": "no-store" } };
type Doc = { hours: Record<string, number>; updatedAt?: string };

export async function GET() {
  try {
    return NextResponse.json({ hours: (await blobGetJson<Doc>(PATH))?.hours ?? {} }, noStore);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as { day?: string; hours?: number | string | null };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.day ?? "")) return NextResponse.json({ error: "bad day" }, { status: 400 });
    const doc = (await blobGetJson<Doc>(PATH)) ?? { hours: {} };
    const hours = { ...(doc.hours ?? {}) };
    const n = body.hours === null || body.hours === "" || body.hours === undefined ? NaN : Number(body.hours);
    if (Number.isFinite(n) && n >= 0 && n <= 24) hours[body.day!] = Math.round(n * 4) / 4; else delete hours[body.day!];
    await blobPut(PATH, JSON.stringify({ hours, updatedAt: new Date().toISOString() }), "application/json");
    return NextResponse.json({ ok: true, hours }, noStore);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
