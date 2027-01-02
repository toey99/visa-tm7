// Everything of one month as plain rows — customers of every board day, the agents' accounts, the
// long-stay jobs. Used by GET /api/backup (browser download) and by the Google Drive upload.
import { blobGetJsonMany, mapLimit } from "@/lib/blob";
import { ledgerRange } from "@/lib/ledger/server";
import { LEDGER_BOOKS, type LedgerBook } from "@/lib/ledger/types";
import { jobsInRange } from "@/lib/jobs/store";
import { OFFICES, type OfficeId } from "@/lib/offices";
import type { PersonRec } from "@/lib/day-server";
import type { MonthData } from "./sheets";

const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const n = (v: unknown) => { const x = Number(String(v ?? "").replace(/[^\d.-]/g, "")); return Number.isFinite(x) ? x : 0; };
const PAID: Record<string, string> = { cash: "เงินสด", transfer: "โอน", waiting: "รอโอน", agent: "เอเจนต์จ่าย", none: "ไม่เก็บ", pending: "ยังไม่จ่าย" };

export async function collectMonth(month: string): Promise<MonthData> {
    const y = +month.slice(0, 4), m = +month.slice(5, 7);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const days = Array.from({ length: lastDay }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
    const from = days[0], to = days[days.length - 1];

    // ---- customers: every person on every board of the month ----
    const customers: (string | number)[][] = [];
    const boardDays: string[] = [];
    await mapLimit(days.flatMap((d) => (["days", "run"] as const).map((ns) => ({ d, ns }))), 8, async ({ d, ns }) => {
      const key = `${d.slice(8, 10)}${d.slice(5, 7)}${d.slice(0, 4)}`;
      const recs = await blobGetJsonMany<PersonRec>(`${ns}/${key}/`);
      if (!recs) return;
      for (const [path, p] of recs) {
        const mm = /^[^/]+\/\d{8}\/([A-Z0-9_]+)\/people\/[^/]+\.json$/.exec(path);
        if (!mm || !p || p.tombstone) continue;
        const f = (p.fields ?? {}) as Record<string, unknown>;
        const office = OFFICES[mm[1] as OfficeId]?.label ?? mm[1];
        const state2 = p.cancelled ? "ยกเลิก" : p.movedTo ? `ย้ายไป ${s(p.movedTo)}` : p.arrived ? "มาแล้ว" : "ยังไม่มา";
        const flags = [f.vip ? "VIP" : "", f.run === "RUN30" && ns === "run" ? "ต่อ 30 วัน" : "", f.cambodia ? "กัมพูชา" : "", f.overstay ? `overstay ${s(f.overstayDays)}` : "", f.dtv ? "DTV" : "", f.wetPassport ? "พาสปอร์ตเปียก" : "", f.runVip ? "นอกเวลา" : ""].filter(Boolean).join(", ");
        customers.push([
          d, ns === "run" ? "Visa Run" : "ต่อวีซ่า", office, Number(p.order) || 0,
          `${s(f.lastName)} ${s(f.firstName)}`.trim(), s(f.chineseName), s(f.nationality), s(f.passportNo), s(f.dateOfBirth),
          s(f.agent), s(f.subAgent), state2, n(f.amount), PAID[s(f.paidHow)] ?? s(f.paidHow), n(f.paidAmount), n(f.extra), s(f.extraNote),
          s(f.admittedUntil), s(f.newUntil), flags, s(f.phone), s(f.note),
        ]);
        if (!boardDays.includes(d)) boardDays.push(d);
      }
    });
    customers.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : (a[3] as number) - (b[3] as number)));

    // ---- agents' accounts ----
    const ledgerDays: (string | number)[][] = [], ledgerLines: (string | number)[][] = [];
    for (const book of Object.keys(LEDGER_BOOKS) as LedgerBook[]) {
      const agent = LEDGER_BOOKS[book].agent;
      const all = (await ledgerRange(book, to)).days.filter((d) => d.day >= from && d.day <= to);
      for (const d of all) {
        ledgerDays.push([d.day, agent, d.carryIn, d.chargeTotal, d.creditTotal, d.adjustTotal, d.carryOut, d.closedAt ? "ล็อกแล้ว" : "ยังไม่ล็อก", d.note]);
        for (const c of d.charges) ledgerLines.push([d.day, agent, "ค่างาน", c.lf || c.name, c.cn ?? "", c.passport, c.items.map((i) => `${i.label} ${i.amount}`).join(" + "), -c.amount]);
        for (const c of d.credits) ledgerLines.push([d.day, agent, c.kind === "slip" ? "เงินโอน" : "เงินสดหน้างาน", c.label, "", "", "", c.amount]);
        for (const a of d.adjustments) ledgerLines.push([d.day, agent, "ปรับยอด", a.label, "", "", "", a.amount]);
      }
    }
    ledgerDays.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] < b[0] ? -1 : 1));

    // ---- long-stay jobs ----
    const jobs = (await jobsInRange(from, to).catch(() => [])).map((j) => [j.day, j.type, j.customer, j.cn ?? "", j.passportNo ?? "", j.nationality ?? "", j.agent, j.office ?? "", j.sale, j.cost, j.costNote ?? "", j.status, j.dueDay ?? "", j.note ?? ""]);

    return { month, customers, boardDays: boardDays.sort(), ledgerDays, ledgerLines, jobs };
}
