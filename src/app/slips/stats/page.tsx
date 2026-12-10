"use client";

// =============================================================
// /slips/stats — 📊 สถิติเงินโอนเข้า (per day / week / month)
// =============================================================
// How much came in by bank transfer and how many transfers, from every slip
// room plus hand-entered ledger lines that carry a slip picture. Days are the
// accounting rounds the slips were filed under (same as the closing ledger).

import { useEffect, useMemo, useState } from "react";
import { RECEIVE_BANKS, addDays, bankLabel, dayShort, dayTh, money, type ReceiveAccount } from "@/lib/slips/types";

type Row = { day: string; who: string; bank: string; inAmt: number; inN: number; outAmt: number; outN: number };
type Data = { from: string; to: string; today: string; rows: Row[]; unread: number; accounts: ReceiveAccount[]; loose: { printed: string; bank: string; n: number; amt: number }[] };
type Draft = { id: string; label: string; bank: string; numbers: string };
type By = "who" | "bank";
type Group = "day" | "week" | "month";
type Span = "this" | "last" | "m3" | "m6";

const TH_MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const TH_DOW = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const dow = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const monday = (day: string) => addDays(day, -((dow(day) + 6) % 7));
const bkkToday = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const monthStart = (day: string, back: number) => { const y = +day.slice(0, 4), m = +day.slice(5, 7) - 1 - back; const d = new Date(Date.UTC(y, m, 1)); return d.toISOString().slice(0, 10); };
const TINT = ["bg-sky-100 text-sky-800", "bg-violet-100 text-violet-800", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-800", "bg-teal-100 text-teal-800"];

export default function SlipStatsPage() {
  const [span, setSpan] = useState<Span>("this");
  const [group, setGroup] = useState<Group>("day");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [by, setBy] = useState<By>("who");
  const [tick, setTick] = useState(0);
  const [reading, setReading] = useState("");
  // the owner's own receiving accounts: a slip is matched to one by the digits it shows
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [saving, setSaving] = useState(false);
  function openEditor() {
    setDrafts((data?.accounts ?? []).map((a) => ({ id: a.id, label: a.label, bank: a.bank, numbers: a.numbers.join(", ") })));
    setEditing(true);
  }
  const setDraft = (i: number, patch: Partial<Draft>) => setDrafts((ds) => ds.map((d, k) => (k === i ? { ...d, ...patch } : d)));
  async function saveAccounts() {
    setSaving(true); setError("");
    try {
      const accounts = drafts.map((d) => ({ id: d.id, label: d.label, bank: d.bank, numbers: d.numbers.split(/[,\s]+/).map((n) => n.replace(/\D/g, "")).filter(Boolean) }));
      const r = await fetch("/api/slips/accounts", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ accounts }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || "บันทึกไม่สำเร็จ");
      setEditing(false); setTick((t) => t + 1);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    setSaving(false);
  }

  // older slips were filed before the receiving bank was recorded: read it from their pictures, a few at a time
  async function readBanks() {
    if (!data || reading) return;
    setError("");
    try {
      let left = data.unread, stuck = 0;
      while (left > 0 && stuck < 2) {
        setReading(`กำลังอ่านธนาคารจากรูปสลิป… เหลือ ${left} ใบ`);
        const r = await fetch("/api/slips/stats", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: data.from, to: data.to }) });
        const j = await r.json(); if (!r.ok) throw new Error(j.error || "อ่านไม่สำเร็จ");
        stuck = j.done ? 0 : stuck + 1;
        left = j.left;
      }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    setReading(""); setTick((t) => t + 1);
  }

  useEffect(() => {
    let alive = true;
    const today = bkkToday();
    const from = span === "this" ? monthStart(today, 0) : span === "last" ? monthStart(today, 1) : span === "m3" ? monthStart(today, 2) : monthStart(today, 5);
    const to = span === "last" ? addDays(monthStart(today, 0), -1) : today;
    setLoading(true); setError("");
    fetch(`/api/slips/stats?from=${from}&to=${to}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || "โหลดไม่สำเร็จ"); if (alive) setData(j as Data); })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [span, tick]);

  const view = useMemo(() => {
    const rows = data?.rows ?? [];
    const dim = (r: Row) => (by === "who" ? r.who : r.bank.startsWith("@") ? r.bank.slice(1) : bankLabel(r.bank));
    const sums = new Map<string, number>();
    for (const r of rows) if (r.inN > 0) sums.set(dim(r), (sums.get(dim(r)) ?? 0) + r.inAmt);
    const whos = [...sums.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
    const keyOf = (d: string) => (group === "day" ? d : group === "week" ? monday(d) : d.slice(0, 7));
    const map = new Map<string, { key: string; amt: number; n: number; out: number; outN: number; by: Record<string, { amt: number; n: number }> }>();
    for (const r of rows) {
      const k = keyOf(r.day);
      let g = map.get(k);
      if (!g) { g = { key: k, amt: 0, n: 0, out: 0, outN: 0, by: {} }; map.set(k, g); }
      g.amt += r.inAmt; g.n += r.inN; g.out += r.outAmt; g.outN += r.outN;
      if (r.inN > 0) { const b = (g.by[dim(r)] ??= { amt: 0, n: 0 }); b.amt += r.inAmt; b.n += r.inN; }
    }
    const groups = [...map.values()].filter((g) => g.n > 0 || g.outN > 0).sort((a, b) => b.key.localeCompare(a.key));
    const total = groups.reduce((s, g) => s + g.amt, 0), count = groups.reduce((s, g) => s + g.n, 0);
    const out = groups.reduce((s, g) => s + g.out, 0), outN = groups.reduce((s, g) => s + g.outN, 0);
    const byWho = whos.map((w) => ({ who: w, amt: rows.filter((r) => dim(r) === w).reduce((s, r) => s + r.inAmt, 0), n: rows.filter((r) => dim(r) === w).reduce((s, r) => s + r.inN, 0) }));
    const dayTotals = new Map<string, number>();
    for (const r of rows) if (r.inN > 0) dayTotals.set(r.day, (dayTotals.get(r.day) ?? 0) + r.inAmt);
    const best = [...dayTotals.entries()].sort((a, b) => b[1] - a[1])[0];
    return { whos, groups, total, count, out, outN, byWho, days: dayTotals.size, best, max: Math.max(1, ...groups.map((g) => g.amt)) };
  }, [data, group, by]);

  const label = (k: string) => {
    if (group === "day") return `${TH_DOW[dow(k)]} ${dayShort(k)}`;
    if (group === "week") { const end = addDays(k, 6); return `${dayShort(k)} – ${dayShort(end)}`; }
    return `${TH_MONTH[+k.slice(5, 7) - 1]} ${+k.slice(0, 4) + 543}`;
  };
  const chip = (on: boolean) => `rounded-full px-3 py-1.5 text-sm font-semibold transition ${on ? "bg-emerald-500 text-white shadow" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-emerald-50"}`;

  function copyText() {
    const head = `💰 เงินโอนเข้า ${data ? `${dayTh(data.from)} – ${dayTh(data.to)}` : ""}`;
    const lines = [...view.groups].reverse().filter((g) => g.n > 0).map((g) => `${label(g.key)} · ${money(g.amt)} บาท · ${g.n} ครั้ง`);
    void navigator.clipboard?.writeText([head, ...lines, `รวม ${money(view.total)} บาท · ${view.count} ครั้ง`].join("\n"));
  }

  return (
    <main className="mx-auto max-w-4xl px-3 pb-16 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-slate-800">📊 สถิติเงินโอนเข้า</h1>
        <a href="/slips" className="rounded-full bg-white px-3 py-1.5 text-sm text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">← ห้องสลิป</a>
      </div>
      <p className="mt-1 text-xs text-slate-500">นับจากสลิปในห้องสลิปทุกเอเจนต์ และรายการเงินโอนที่แนบสลิปในบัญชีเอเจนต์ · วันที่ = รอบบัญชีที่สลิปถูกลงไว้</p>

      <div className="mt-3 flex flex-wrap gap-2">
        {([["this", "เดือนนี้"], ["last", "เดือนก่อน"], ["m3", "3 เดือน"], ["m6", "6 เดือน"]] as [Span, string][]).map(([k, t]) => <button key={k} className={chip(span === k)} onClick={() => setSpan(k)}>{t}</button>)}
        <span className="mx-1 w-px self-stretch bg-slate-200" />
        {([["day", "รายวัน"], ["week", "รายสัปดาห์"], ["month", "รายเดือน"]] as [Group, string][]).map(([k, t]) => <button key={k} className={chip(group === k)} onClick={() => setGroup(k)}>{t}</button>)}
        <span className="mx-1 w-px self-stretch bg-slate-200" />
        {([["who", "แยกเอเจนต์"], ["bank", "🏦 แยกบัญชี/ธนาคารที่รับ"]] as [By, string][]).map(([k, t]) => <button key={k} className={chip(by === k)} onClick={() => setBy(k)}>{t}</button>)}
      </div>

      {data && data.unread > 0 && !loading && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <span>{reading || `มีสลิป ${data.unread} ใบที่ลงไว้ก่อนระบบเริ่มจดธนาคารที่รับเงิน`}</span>
          {!reading && <button className="rounded-full bg-amber-400 px-3 py-1 font-semibold text-white hover:bg-amber-500" onClick={() => void readBanks()}>🔄 อ่านธนาคารจากรูปสลิป</button>}
        </div>
      )}

      {data && !loading && by === "bank" && (
        <div className="mt-3 rounded-2xl bg-sky-50 px-3 py-2 text-sm text-sky-900">
          <div className="flex flex-wrap items-center gap-2">
            <span>🏦 บัญชีรับเงินของฉัน: {data.accounts.length ? data.accounts.map((a) => `${a.label} (${bankLabel(a.bank)})`).join(" · ") : "ยังไม่ได้ตั้ง — ตั้งแล้วระบบจะจับสลิปเข้าบัญชีให้ รวมถึงสลิปที่โอนผ่านพร้อมเพย์"}</span>
            {!editing && <button className="rounded-full bg-sky-500 px-3 py-1 font-semibold text-white hover:bg-sky-600" onClick={openEditor}>⚙️ ตั้งบัญชี</button>}
          </div>
          {editing && (
            <div className="mt-2 space-y-2">
              {drafts.map((d, i) => (
                <div key={d.id} className="flex flex-wrap items-center gap-2">
                  <input className="w-40 rounded-lg border border-sky-200 px-2 py-1" placeholder="ชื่อเรียก เช่น กรุงเทพ หลัก" value={d.label} onChange={(e) => setDraft(i, { label: e.target.value })} />
                  <select className="rounded-lg border border-sky-200 px-2 py-1" value={d.bank} onChange={(e) => setDraft(i, { bank: e.target.value })}>
                    {Object.entries(RECEIVE_BANKS).filter(([k]) => k !== "PROMPTPAY").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <input className="min-w-[14rem] flex-1 rounded-lg border border-sky-200 px-2 py-1" inputMode="numeric" placeholder="เลขบัญชีเต็ม และเบอร์/เลขพร้อมเพย์ที่ผูก (คั่นด้วย ,)" value={d.numbers} onChange={(e) => setDraft(i, { numbers: e.target.value })} />
                  <button className="text-rose-500" onClick={() => setDrafts((ds) => ds.filter((_, k) => k !== i))}>ลบ</button>
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <button className="rounded-full bg-white px-3 py-1 ring-1 ring-sky-200" onClick={() => setDrafts((ds) => [...ds, { id: `a${Date.now().toString(36)}`, label: "", bank: "BBL", numbers: "" }])}>＋ เพิ่มบัญชี</button>
                <button className="rounded-full bg-emerald-500 px-3 py-1 font-semibold text-white disabled:opacity-50" disabled={saving} onClick={() => void saveAccounts()}>{saving ? "กำลังบันทึก…" : "บันทึก"}</button>
                <button className="rounded-full bg-white px-3 py-1 ring-1 ring-slate-200" onClick={() => setEditing(false)}>ยกเลิก</button>
              </div>
              <p className="text-[11px] text-sky-700">ใส่เลขเต็ม (ระบบเก็บไว้ในเว็บนี้เท่านั้น) — สลิปพิมพ์เลขแบบปิดบางหลัก ระบบจะเทียบจากหลักที่เห็น</p>
            </div>
          )}
          {data.loose.length > 0 && (
            <p className="mt-2 text-xs text-sky-800">เลขบนสลิปที่ยังไม่เข้าบัญชีไหน: {data.loose.map((l) => `${l.printed} (${bankLabel(l.bank)} · ${l.n} ใบ · ${money(l.amt)})`).join(" , ")}</p>
          )}
        </div>
      )}

      {error && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {loading && <p className="mt-3 text-sm text-slate-400">กำลังรวมยอดจากสลิป…</p>}

      {data && !loading && (
        <>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-2xl bg-emerald-100 p-3"><div className="text-xs text-emerald-700">เงินโอนเข้ารวม</div><div className="text-xl font-bold text-emerald-900">{money(view.total)}</div><div className="text-[11px] text-emerald-700">บาท</div></div>
            <div className="rounded-2xl bg-sky-100 p-3"><div className="text-xs text-sky-700">จำนวนครั้ง</div><div className="text-xl font-bold text-sky-900">{view.count}</div><div className="text-[11px] text-sky-700">ครั้ง · ใน {view.days} วัน</div></div>
            <div className="rounded-2xl bg-violet-100 p-3"><div className="text-xs text-violet-700">เฉลี่ยต่อวันที่มีโอน</div><div className="text-xl font-bold text-violet-900">{money(view.days ? Math.round(view.total / view.days) : 0)}</div><div className="text-[11px] text-violet-700">บาท/วัน</div></div>
            <div className="rounded-2xl bg-amber-100 p-3"><div className="text-xs text-amber-700">วันที่เข้ามากสุด</div><div className="text-xl font-bold text-amber-900">{view.best ? money(view.best[1]) : "–"}</div><div className="text-[11px] text-amber-700">{view.best ? dayTh(view.best[0]) : ""}</div></div>
          </div>

          <div className="mt-2 flex flex-wrap gap-2 text-sm">
            {view.byWho.map((w, i) => <span key={w.who} className={`rounded-full px-3 py-1 ${TINT[i % TINT.length]}`}>{w.who} · {money(w.amt)} · {w.n} ครั้ง</span>)}
            {view.outN > 0 && <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">✈ สำรองจ่ายแทน (ไม่นับเป็นเงินเข้า) · {money(view.out)} · {view.outN} ครั้ง</span>}
          </div>

          <div className="mt-4 overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-emerald-50 text-left text-emerald-900">
                <tr>
                  <th className="px-3 py-2">{group === "day" ? "วัน" : group === "week" ? "สัปดาห์ (จ–อา)" : "เดือน"}</th>
                  {view.whos.map((w) => <th key={w} className="px-3 py-2 text-right">{w}</th>)}
                  <th className="px-3 py-2 text-right">รวมเงินเข้า</th>
                  <th className="px-3 py-2 text-right">ครั้ง</th>
                </tr>
              </thead>
              <tbody>
                {view.groups.filter((g) => g.n > 0).map((g) => (
                  <tr key={g.key} className="border-t border-slate-100">
                    <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-700">{label(g.key)}</td>
                    {view.whos.map((w) => <td key={w} className="whitespace-nowrap px-3 py-2 text-right text-slate-600">{g.by[w] ? <>{money(g.by[w].amt)} <span className="text-[11px] text-slate-400">({g.by[w].n})</span></> : <span className="text-slate-300">–</span>}</td>)}
                    <td className="px-3 py-2 text-right">
                      <div className="font-bold text-emerald-800">{money(g.amt)}</div>
                      <div className="ml-auto mt-0.5 h-1.5 rounded-full bg-emerald-300" style={{ width: `${Math.max(4, Math.round((g.amt / view.max) * 100))}%` }} />
                    </td>
                    <td className="px-3 py-2 text-right text-slate-700">{g.n}</td>
                  </tr>
                ))}
                {view.count === 0 && <tr><td colSpan={view.whos.length + 3} className="px-3 py-6 text-center text-slate-400">ช่วงนี้ยังไม่มีสลิปเงินโอนเข้า</td></tr>}
              </tbody>
              {view.count > 0 && (
                <tfoot className="border-t-2 border-emerald-200 bg-emerald-50 font-bold text-emerald-900">
                  <tr>
                    <td className="px-3 py-2">รวม</td>
                    {view.whos.map((w) => { const b = view.byWho.find((x) => x.who === w); return <td key={w} className="whitespace-nowrap px-3 py-2 text-right">{money(b?.amt ?? 0)}</td>; })}
                    <td className="px-3 py-2 text-right">{money(view.total)}</td>
                    <td className="px-3 py-2 text-right">{view.count}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          {view.count > 0 && <button className="mt-3 rounded-full bg-white px-3 py-1.5 text-sm text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50" onClick={copyText}>📋 คัดลอกเป็นข้อความ</button>}
        </>
      )}
    </main>
  );
}
