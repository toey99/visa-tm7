// =============================================================
// Visa-run bookings ahead — who is already booked on which day, flight and car
// =============================================================
// Read live from the run boards of the coming days. Made to be shared with
// agents so a new booking picks a flight that fits a car already going:
// no money, no passport numbers — only day, flight, times, car and (optionally) names.
import { mapLimit } from "@/lib/blob";
import { boardFolder, loadManifest, readManifest, readRecords } from "@/lib/day-server";
import type { OfficeId } from "@/lib/offices";

export type AheadRow = {
  day: string;        // YYYY-MM-DD
  name: string;       // SURNAME GIVEN
  cn: string;
  agent: string;
  run30: boolean;     // run + 30-day extension
  car: string;        // car id ("" = not assigned yet)
  trip: string;       // "2" = the car's second round
  flight: string;     // outbound flight
  land: string;       // HH:MM landing in Chiang Rai
  returnBy: string;   // HH:MM back at the airport before
};

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const toKey = (day: string) => `${day.slice(8, 10)}${day.slice(5, 7)}${day.slice(0, 4)}`;
const bkkToday = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10) + n)).toISOString().slice(0, 10);

export async function runAhead(n = 30): Promise<{ today: string; rows: AheadRow[] }> {
  const today = bkkToday();
  const combos: { day: string; office: OfficeId }[] = [];
  // visa runs go through Chiang Saen only — a person keyed on the run page under another office is a mis-key, not a rider
  for (let i = 0; i <= Math.min(60, Math.max(1, n)); i++) combos.push({ day: addDays(today, i), office: "CHIANG_SAEN" });
  // most of these boards do not exist: look for the manifest only, then read the few that do
  const hit = await mapLimit(combos, 12, async (c) => {
    try { const m = await readManifest(boardFolder("run", toKey(c.day), c.office)); return m && Object.keys(m.entries).length ? c : null; } catch { return null; }
  });
  const parts = await mapLimit(hit.filter((c): c is { day: string; office: OfficeId } => !!c), 4, async (c) => {
    const folder = boardFolder("run", toKey(c.day), c.office);
    const m = await loadManifest("run", toKey(c.day), c.office, folder);
    if (!m) return [];
    const meta = m.meta ?? {};
    const recs = await readRecords(folder, Object.keys(m.entries));
    return recs.filter((p) => !p.cancelled && !p.movedTo).sort((a, b) => a.order - b.order).map((p): AheadRow => {
      const f = p.fields ?? {};
      return {
        day: c.day,
        name: [str(f.lastName), str(f.firstName)].filter(Boolean).join(" "), cn: str(f.chineseName), agent: str(f.agent),
        run30: f.run === "RUN30", car: str(f.car), trip: f.carTrip === "2" ? "2" : "",
        // a person's own flight / times win over the day's defaults
        flight: (str(f.flight) || str(meta.flight)).toUpperCase(), land: str(f.landTime) || str(meta.landTime), returnBy: str(f.returnBy) || str(meta.returnBy),
      };
    });
  });
  return { today, rows: parts.flat() };
}
