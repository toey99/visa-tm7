// GET /api/vfs/pending → VFS customers booked from today to 45 days ahead whose documents the VFS system has not approved yet
// (the "เอกสารอนุมัติแล้ว" tick on the card is still off) — so they can be chased before their day comes.
// → { days: [{ day, office, label, total, approved, pending: [{ order, name, cn, agent, sub }], people: [… + an, ok] }] }
// ?from=YYYY-MM-DD&to=YYYY-MM-DD picks another range (at most 92 days) — used by the status report for agents (/vfs/status).
// people = everyone on the board that day; an = the number on that agent's own summary picture; ok = documents approved.
// Signed-in users only — the proxy gates this route.
import { NextRequest, NextResponse } from "next/server";
import { mapLimit } from "@/lib/blob";
import { boardFolder, loadManifest, readRecords } from "@/lib/day-server";
import { OFFICES, OFFICE_IDS, type OfficeId } from "@/lib/offices";

export const runtime = "nodejs";
export const maxDuration = 60;
const AHEAD = 45;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export async function GET(req: NextRequest) {
  try {
    const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
    const offices = OFFICE_IDS.filter((o) => o.startsWith("VFS")) as OfficeId[];
    const jobs: { day: string; office: OfficeId }[] = [];
    const iso = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
    const from = iso(req.nextUrl.searchParams.get("from")) || today;
    let to = iso(req.nextUrl.searchParams.get("to")) || new Date(Date.parse(`${from}T00:00:00Z`) + AHEAD * 86400000).toISOString().slice(0, 10);
    const cap = new Date(Date.parse(`${from}T00:00:00Z`) + 92 * 86400000).toISOString().slice(0, 10);
    if (to > cap) to = cap;
    for (let day = from; day <= to; day = new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)) for (const office of offices) jobs.push({ day, office });
    const out = await mapLimit(jobs, 8, async ({ day, office }) => {
      const key = `${day.slice(8, 10)}${day.slice(5, 7)}${day.slice(0, 4)}`;
      const folder = boardFolder("days", key, office);
      const m = await loadManifest("days", key, office, folder).catch(() => null);
      if (!m || !Object.keys(m.entries).length) return null;
      const everyone = (await readRecords(folder, Object.keys(m.entries))).sort((a, b) => a.order - b.order);
      // the number each person carries on the agent's own summary picture (cancelled ones keep their place there)
      const seen = new Map<string, number>(), an = new Map<string, number>();
      for (const p of everyone) { const k = str((p.fields as Record<string, unknown> | undefined)?.agent); const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); an.set(p.id, n); }
      const recs = everyone.filter((p) => !p.cancelled && !p.movedTo);
      if (!recs.length) return null;
      const people = recs.map((p) => { const f = (p.fields ?? {}) as Record<string, unknown>; return { order: p.order, an: an.get(p.id) ?? p.order, name: [str(f.lastName), str(f.firstName)].filter(Boolean).join(" ").toUpperCase(), cn: str(f.chineseName), agent: str(f.agent), sub: str(f.subAgent), ok: !!f.vfsDoc }; });
      const pending = recs.filter((p) => !(p.fields as Record<string, unknown> | undefined)?.vfsDoc)
        .map((p) => { const f = (p.fields ?? {}) as Record<string, unknown>; return { order: p.order, name: [str(f.lastName), str(f.firstName)].filter(Boolean).join(" ").toUpperCase(), cn: str(f.chineseName), agent: str(f.agent), sub: str(f.subAgent) }; })
        .sort((a, b) => a.order - b.order);
      return { day, office, label: OFFICES[office].label, total: recs.length, approved: recs.length - pending.length, pending, people };
    });
    return NextResponse.json({ today, from, to, days: out.filter((d) => d !== null) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
