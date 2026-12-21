// GET /api/vfs/pending → VFS customers booked from today to 45 days ahead whose documents the VFS system has not approved yet
// (the "เอกสารอนุมัติแล้ว" tick on the card is still off) — so they can be chased before their day comes.
// → { days: [{ day, office, label, total, approved, pending: [{ order, name, cn, agent, sub }] }] }
// Signed-in users only — the proxy gates this route.
import { NextResponse } from "next/server";
import { mapLimit } from "@/lib/blob";
import { boardFolder, loadManifest, readRecords } from "@/lib/day-server";
import { OFFICES, OFFICE_IDS, type OfficeId } from "@/lib/offices";

export const runtime = "nodejs";
export const maxDuration = 60;
const AHEAD = 45;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export async function GET() {
  try {
    const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
    const offices = OFFICE_IDS.filter((o) => o.startsWith("VFS")) as OfficeId[];
    const jobs: { day: string; office: OfficeId }[] = [];
    for (let i = 0; i <= AHEAD; i++) { const day = new Date(Date.parse(`${today}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10); for (const office of offices) jobs.push({ day, office }); }
    const out = await mapLimit(jobs, 8, async ({ day, office }) => {
      const key = `${day.slice(8, 10)}${day.slice(5, 7)}${day.slice(0, 4)}`;
      const folder = boardFolder("days", key, office);
      const m = await loadManifest("days", key, office, folder).catch(() => null);
      if (!m || !Object.keys(m.entries).length) return null;
      const recs = (await readRecords(folder, Object.keys(m.entries))).filter((p) => !p.cancelled && !p.movedTo);
      if (!recs.length) return null;
      const pending = recs.filter((p) => !(p.fields as Record<string, unknown> | undefined)?.vfsDoc)
        .map((p) => { const f = (p.fields ?? {}) as Record<string, unknown>; return { order: p.order, name: [str(f.lastName), str(f.firstName)].filter(Boolean).join(" ").toUpperCase(), cn: str(f.chineseName), agent: str(f.agent), sub: str(f.subAgent) }; })
        .sort((a, b) => a.order - b.order);
      return { day, office, label: OFFICES[office].label, total: recs.length, approved: recs.length - pending.length, pending };
    });
    return NextResponse.json({ today, days: out.filter((d) => d !== null) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
