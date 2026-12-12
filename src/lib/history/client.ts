"use client";
// Earlier visits of the people on screen, from the customer history (see ./store.ts).
import { useEffect, useState } from "react";

export type Seen = { n: number; last: string; lastJob: string };
export const seenKey = (pp: unknown) => (typeof pp === "string" ? pp.toUpperCase().replace(/[^A-Z0-9]/g, "") : "");
export const seenLabel = (s: Seen) => `🔁 ลูกค้าเก่า · มาแล้ว ${s.n} ครั้ง · ล่าสุด ${Number(s.last.slice(8, 10))}/${Number(s.last.slice(5, 7))} ${s.lastJob}`;

/** before = the working day shown (YYYY-MM-DD): only visits on earlier days count. */
export function useSeenBefore(passports: unknown[], before: string): Record<string, Seen> {
  const [seen, setSeen] = useState<Record<string, Seen>>({});
  const key = [...new Set(passports.map(seenKey).filter((p) => p.length >= 5))].sort().join(",");
  useEffect(() => {
    if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(before)) { setSeen({}); return; }
    let alive = true;
    const t = setTimeout(() => {
      fetch("/api/history", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "seen", pps: key.split(","), before }) })
        .then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive && j?.seen) setSeen(j.seen as Record<string, Seen>); }).catch(() => undefined);
    }, 800);   // passport numbers are typed letter by letter on the board
    return () => { alive = false; clearTimeout(t); };
  }, [key, before]);
  return seen;
}
