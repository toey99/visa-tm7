// =============================================================
// ⏰ เวลาสำคัญ — moments booked ahead that the office must be reachable for
// =============================================================
// Not typed in by hand: read from the boards. Today that is the visa-run landings in
// Chiang Rai (one line per day + flight + landing time), for /todo and the menu pill.
import { runAhead } from "@/lib/visarun/ahead";

export type Moment = { day: string; time: string; flight: string; count: number; run30: number; names: string[] };

const hm = (v: string) => { const m = /^(\d{1,2})[:.](\d{2})/.exec(v.trim()); return m ? `${m[1].padStart(2, "0")}:${m[2]}` : ""; };
export const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export async function runMoments(days: number): Promise<{ today: string; moments: Moment[] }> {
  const { today, rows } = await runAhead(days);
  const by = new Map<string, Moment>();
  for (const r of rows) {
    const time = hm(r.land), key = `${r.day}|${time}|${r.flight}`;
    let g = by.get(key);
    if (!g) { g = { day: r.day, time, flight: r.flight, count: 0, run30: 0, names: [] }; by.set(key, g); }
    g.count++;
    if (r.run30) g.run30++;
    if (r.name || r.cn) g.names.push(r.name || r.cn);
  }
  const moments = [...by.values()].sort((a, b) => (a.day + (a.time || "99")).localeCompare(b.day + (b.time || "99")));
  return { today, moments };
}

/** Today's landing the menu should show: the next one, kept on screen until an hour after touchdown. */
export function landingNow(moments: Moment[], today: string, now: string): { time: string; flight: string; count: number; soon: boolean } | undefined {
  const m = moments.find((x) => x.day === today && !!x.time && minutes(x.time) >= minutes(now) - 60);
  if (!m) return undefined;
  const count = moments.filter((x) => x.day === today && x.time === m.time).reduce((s, x) => s + x.count, 0);
  return { time: m.time, flight: m.flight, count, soon: minutes(m.time) - minutes(now) <= 90 };
}
