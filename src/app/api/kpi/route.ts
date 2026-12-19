// The owner's own working hours per day — for "profit per hour worked" on the dashboard.
// and the fixed monthly costs of the business, for NET profit per hour.
// GET /api/kpi → { hours: { "YYYY-MM-DD": number }, costs: [{ id, label, amount }] }
// PUT /api/kpi { day, hours } → sets (or, with hours null/"" , clears) one day
// PUT /api/kpi { costs: [...] } → replaces the list of monthly costs
// Two small documents: kpi/hours.json, kpi/costs.json. Signed-in users only — the proxy gates this route.
import { NextRequest, NextResponse } from "next/server";
import { blobGetJson, blobPut } from "@/lib/blob";

export const runtime = "nodejs";
const PATH = "kpi/hours.json";
const noStore = { headers: { "Cache-Control": "no-store" } };
type Doc = { hours: Record<string, number>; updatedAt?: string };
const COSTS = "kpi/costs.json";
type Cost = { id: string; label: string; amount: number };
type CostDoc = { costs: Cost[]; updatedAt?: string };

export async function GET() {
  try {
    const [h, c] = await Promise.all([blobGetJson<Doc>(PATH), blobGetJson<CostDoc>(COSTS)]);
    return NextResponse.json({ hours: h?.hours ?? {}, costs: c?.costs ?? [] }, noStore);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as { day?: string; hours?: number | string | null; costs?: Partial<Cost>[] };
    if (Array.isArray(body.costs)) {
      const costs: Cost[] = body.costs.slice(0, 40).map((c, i) => ({
        id: typeof c.id === "string" && /^[a-z0-9]{1,20}$/.test(c.id) ? c.id : `c${i}${Date.now().toString(36)}`,
        label: String(c.label ?? "").trim().slice(0, 60),
        amount: Math.max(0, Math.round(Number(c.amount) || 0)),
      })).filter((c) => c.label && c.amount > 0);
      await blobPut(COSTS, JSON.stringify({ costs, updatedAt: new Date().toISOString() }), "application/json");
      return NextResponse.json({ ok: true, costs }, noStore);
    }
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
