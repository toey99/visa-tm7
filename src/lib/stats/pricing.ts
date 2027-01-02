// =============================================================
// Pricing — sale prices (what agents / direct customers are charged) and
// our costs, per office and job type. Used by the daily stats + dashboard.
// =============================================================
// Stored at pricing/config.json; these defaults are the numbers given on
// 17/11/2026. Everything is editable on /dashboard ⚙️.
import type { OfficeId } from "@/lib/offices";

export type ExtPrice = { default: number; byAgent: Record<string, number> };
export type Pricing = {
  sale: {
    ext: Record<OfficeId, ExtPrice>;      // 30-day extension (CHIANG_SAEN = the +30 after a run)
    runShared: number;                     // visa run, 2+ in the car, per head
    runSolo: number;                       // visa run, alone in the car
    runIndianByAgent: Record<string, number>;  // per-head run price for an INDIAN passport, by agent (Chinese riders: the normal price)
    runIndian: number;                     // per-head run price for an Indian passport, other agents (0 = normal price)
    run30: number;                         // 🐰 +30 per head (on top of the run)
    runDtv: number;                        // topping: DTV holder, per head (no extra cost)
    runWet: number;                        // topping: water-damaged passport, per head (cost.runWet goes up too)
    runVipSolo: number;                    // topping: outside normal hours, only when alone in the car (no extra cost)
    cambodia: number;                      // 🐻 per head
    overstayBase: number;                  // overstay handling per head
    overstayPerDay: number;                // fine per day (passed on)
    vip: number;
    transfer: number;                      // 📕 ย้ายเล่ม (stamps to a new passport), charged to an agent
    transferDirect: number;                // 📕 the same, for a direct customer
    d90: number;
  };
  cost: {
    ext: Record<OfficeId, number>;
    runPerHead: Record<1 | 2 | 3 | 4, number>;  // all-in per head by how many ride in the car
    runIndian: number;                     // extra cost per head for an Indian passport
    run30: number;                         // our cost of the +30 at Chiang Saen
    runWet: number;                        // extra the checkpoint charges for a water-damaged passport
    cambodia: number;
    overstayPerDay: number;                // the fine we pay at the counter
    overstayBaseRun: number;               // visa run: what the border side charges per overstay case, on top of the fine
    vip: number;
    transfer: number;                      // 📕 paid to the officer per transfer
    d90: number;
  };
  updatedAt?: string;
  /** Earlier price tables: `pricing` held up to and including `until` (YYYY-MM-DD). A change saved with a
   *  start date files the table it replaces here, so reports of earlier days keep the prices of their time. */
  before?: { until: string; pricing: Pricing }[];
};

export const DEFAULT_PRICING: Pricing = {
  sale: {
    ext: {
      BANGKOK: { default: 4000, byAgent: { "อาเต่า": 3700, "พี่ปิ๊ก": 3800, "uu": 3500 } },
      TR_BANGKOK: { default: 4000, byAgent: { "อาเต่า": 3700, "พี่ปิ๊ก": 3800, "uu": 3500 } },   // assumed = IT Square until told otherwise
      NONTHABURI: { default: 4500, byAgent: { "อาเต่า": 4700 } },
      RAYONG: { default: 5000, byAgent: { "อาเต่า": 4700, "uu": 4700 } },
      VFS_BANGKOK: { default: 3200, byAgent: {} },
      VFS_PATTAYA: { default: 4500, byAgent: {} },
      CHIANG_SAEN: { default: 4500, byAgent: {} },
    },
    runShared: 9500,
    runSolo: 10000,
    runIndianByAgent: {},
    runIndian: 13000,
    run30: 4500,
    runDtv: 1000,
    runWet: 3000,
    runVipSolo: 2000,
    cambodia: 7500,
    overstayBase: 2000,
    overstayPerDay: 500,
    vip: 500,
    transfer: 1500,
    transferDirect: 2000,
    d90: 1000,
  },
  cost: {
    ext: { BANGKOK: 3000, TR_BANGKOK: 3000, NONTHABURI: 4000, RAYONG: 4500, VFS_BANGKOK: 2400, VFS_PATTAYA: 3400, CHIANG_SAEN: 4000 },
    runPerHead: { 1: 9800, 2: 9000, 3: 8350, 4: 8150 },
    runIndian: 2000,
    run30: 4000,          // assumed = Chiang Saen extension cost; confirm
    runWet: 3000,
    cambodia: 7500,
    overstayPerDay: 500,  // the fine itself; on the extension boards the 2,000 handling is margin
    overstayBaseRun: 2000, // visa run: the border side takes the 2,000 too — cost = 2,000 + 500/day, same as what we send them
    vip: 500,
    transfer: 1000,
    d90: 500,
  },
};

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, "");

export function runSale(p: Pricing, agent: string, solo: boolean, indian: boolean): number {
  if (indian) {
    const k = Object.keys(p.sale.runIndianByAgent ?? {}).find((a) => norm(a) === norm(agent));
    if (k) return p.sale.runIndianByAgent[k];
    if (p.sale.runIndian) return p.sale.runIndian;
  }
  return solo ? p.sale.runSolo : p.sale.runShared;
}

export function extSale(p: Pricing, office: OfficeId, agent: string): number {
  const e = p.sale.ext[office];
  if (!e) return 0;
  const k = Object.keys(e.byAgent).find((a) => norm(a) === norm(agent));
  return k ? e.byAgent[k] : e.default;
}

/** Deep-merge a stored config over the defaults so new keys always exist. */
function one(c: Partial<Pricing> | null | undefined): Pricing {
  const d = DEFAULT_PRICING;
  const ext = { ...d.sale.ext } as Pricing["sale"]["ext"];
  for (const k of Object.keys(ext) as OfficeId[]) ext[k] = { default: c?.sale?.ext?.[k]?.default ?? d.sale.ext[k].default, byAgent: { ...d.sale.ext[k].byAgent, ...(c?.sale?.ext?.[k]?.byAgent ?? {}) } };
  return {
    sale: { ...d.sale, ...(c?.sale ?? {}), ext, runIndianByAgent: { ...d.sale.runIndianByAgent, ...(c?.sale?.runIndianByAgent ?? {}) } },
    cost: { ...d.cost, ...(c?.cost ?? {}), ext: { ...d.cost.ext, ...(c?.cost?.ext ?? {}) }, runPerHead: { ...d.cost.runPerHead, ...(c?.cost?.runPerHead ?? {}) } },
    updatedAt: c?.updatedAt,
  };
}
export function withDefaults(c: Partial<Pricing> | null | undefined): Pricing {
  const before = (c?.before ?? []).filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b?.until ?? "")).map((b) => ({ until: b.until, pricing: one(b.pricing) })).sort((x, y) => (x.until < y.until ? -1 : 1));
  return { ...one(c), ...(before.length ? { before } : {}) };
}
/** The price table in force on a day: the earliest filed table that still covers it, else the current one. */
export function pricingOn(p: Pricing, day: string): Pricing {
  const hit = (p.before ?? []).find((b) => b.until >= day);
  return hit ? hit.pricing : p;
}
