// ใบเก็บเงินหน้างาน (พิมพ์) — one line per customer telling the person at the counter exactly what to take
// from the customer: the service money, the VIP fee (customer or agent's bill) and the overstay fine
// (customer or agent's bill), with the total and a box to write what was actually received.
// Returns a self-contained HTML document that prints itself when opened.

export type CollectLine = {
  order: number; name: string; cn: string; agent: string; main: string;
  /** service money on the card */
  base: number; baseNote: string;          // note = "ไม่เก็บ · บิลเอเจ้น" / "จ่ายแล้ว" / "HOLD พาส รอโอน" / extra-money note …
  vip: null | { collect: number; note: string };
  fine: null | { collect: number; note: string };
  total: number;                            // to take from the customer today
  got: number;                              // already marked received on the board
  gotHow: string;
  group: string;                            // pay-group letter ("" = pays alone)
  hold: boolean;
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const no = (n: number) => String(n).padStart(2, "0");
const m = (n: number) => Math.round(n).toLocaleString("en-US");

export function collectSheetHtml(lines: CollectLine[], opts: { date: string; office: string }): string {
  const rows = [...lines].sort((a, b) => a.order - b.order);
  const need = rows.filter((r) => r.total > 0);
  const sum = need.reduce((s, r) => s + r.total, 0);
  const got = rows.reduce((s, r) => s + r.got, 0);
  const cell = (x: CollectLine["vip"], none: string) => x
    ? (x.collect > 0 ? `<b class="plus">+${m(x.collect)}</b><div class="who cust">${esc(x.note)}</div>` : `<div class="who ${x.note.startsWith("ลค.") ? "cust" : "agent"}">${esc(x.note)}</div>`)
    : `<span class="dim">${none}</span>`;
  const line = (r: CollectLine) => `<tr class="${r.total > 0 ? "" : "quiet"}">
    <td class="n">${no(r.order)}</td>
    <td class="nm"><div class="en">${esc(r.name || "(ยังไม่มีชื่อ)")}</div><div class="cn">${esc(r.cn)}</div></td>
    <td class="ag">${esc(r.agent)}${r.group ? `<div class="grp">กลุ่ม ${esc(r.group)} · เก็บรวมก้อน</div>` : ""}</td>
    <td class="c">${r.base > 0 ? `<b>${m(r.base)}</b>` : ""}${r.baseNote ? `<div class="who ${r.base > 0 ? "cust" : r.hold ? "hold" : "agent"}">${esc(r.baseNote)}</div>` : ""}</td>
    <td class="c">${cell(r.vip, "–")}</td>
    <td class="c">${cell(r.fine, "–")}</td>
    <td class="tot">${r.total > 0 ? m(r.total) : `<span class="zero">ไม่เก็บ</span>`}${r.got > 0 ? `<div class="got">รับแล้ว ${m(r.got)}${r.gotHow ? ` · ${esc(r.gotHow)}` : ""}</div>` : ""}</td>
    <td class="rcv">${r.total > 0 ? `<div class="line"></div><div class="how">☐ เงินสด&nbsp;&nbsp;☐ โอน</div>` : ""}</td>
  </tr>`;
  // one block per main agent (biggest first), card-number order inside
  const byAgent = new Map<string, CollectLine[]>();
  for (const r of rows) { const k = r.main || "ลูกค้าตรง"; byAgent.set(k, [...(byAgent.get(k) ?? []), r]); }
  const TINT = ["#fce7f3", "#e0f2fe", "#ecfccb", "#fef3c7", "#ede9fe", "#ccfbf1"];
  // one sheet per main agent (biggest first), each starting on its own page
  const pages = [...byAgent.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([agent, rs], i) => {
    const take = rs.filter((r) => r.total > 0), sub = take.reduce((t, r) => t + r.total, 0), had = rs.reduce((t, r) => t + r.got, 0);
    const tint = TINT[i % TINT.length];
    return `<main>
<header style="background:${tint}">
  <div><div class="ttl">💰 ใบเก็บเงินหน้างาน</div><h1>${esc(agent)}</h1></div>
  <div class="meta">${esc(opts.office)}<br>${esc(opts.date)} · ${rs.length} คน</div>
  <div class="sum">${take.length ? `ต้องเก็บจากลูกค้า ${take.length} คน<b>${m(sub)} บาท</b>` : `<b style="font-size:6mm;color:#475569">ไม่ต้องเก็บจากลูกค้า</b>`}${had > 0 ? `<span style="font-size:3.4mm;color:#166534;font-weight:700">ในนี้รับแล้ว ${m(had)}</span>` : ""}</div>
</header>
<div class="key">วิธีอ่าน: <span class="cust">เขียว = เก็บจากลูกค้า</span><span class="agent">เหลือง = บิลเอเจ้น ไม่ต้องเก็บ</span><span class="hold">ม่วง = HOLD พาส รอเอเจ้นยืนยัน</span> ช่อง <b style="color:#be123c">รวมเก็บ</b> คือยอดที่ต้องได้จากลูกค้าคนนั้น</div>
<table>
  <thead><tr><th>เลข<br><span style="font-weight:600;font-size:2.6mm">ตาม summary เอเจ้น</span></th><th>ชื่อ</th><th>เอเจ้นย่อย</th><th>ค่าบริการ</th><th>👑 VIP</th><th>ค่าปรับ overstay</th><th>รวมเก็บ</th><th>รับจริง</th></tr></thead>
  <tbody>${rs.map(line).join("")}</tbody>
</table>
<div class="end"><div>เงินสดรวม (${esc(agent)})</div><div>เงินโอนรวม (${esc(agent)})</div><div>ผู้เก็บเงิน / ลงชื่อ</div></div>
<div class="day">รวมทั้งวันทุกเอเจ้น: ต้องเก็บ ${need.length} คน · ${m(sum)} บาท${got > 0 ? ` · รับแล้ว ${m(got)}` : ""}</div>
</main>`;
  }).join("");

  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ใบเก็บเงินหน้างาน ${esc(opts.date)}</title>
<style>
@page { size: A4 portrait; margin: 9mm; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: "Sarabun", "Noto Sans Thai", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif; color: #111; font-size: 3.5mm; }
main { break-after: page; page-break-after: always; }
main:last-of-type { break-after: auto; page-break-after: auto; }
header { display: flex; align-items: center; gap: 5mm; border: 0.8mm solid #94a3b8; border-radius: 4mm; padding: 3mm 5mm; }
.ttl { font-size: 4mm; font-weight: 800; color: #475569; }
.day { margin-top: 3mm; font-size: 3.3mm; color: #64748b; text-align: right; }
header h1 { margin: 0; font-size: 11mm; line-height: 1.2; color: #0f172a; white-space: nowrap; }
header .meta { font-size: 4mm; font-weight: 700; color: #334155; line-height: 1.3; }
header .sum { margin-left: auto; text-align: right; }
header .sum b { display: block; font-size: 9mm; color: #be123c; line-height: 1; }
.key { margin: 2.5mm 0; font-size: 3.3mm; color: #334155; }
.key span { display: inline-block; border-radius: 99mm; padding: .3mm 2.2mm; font-weight: 700; margin-right: 1.5mm; }
table { width: 100%; border-collapse: collapse; }
thead { display: table-header-group; }
th { background: #e0f2fe; color: #075985; font-size: 3.3mm; padding: 1.6mm 1mm; border: 0.3mm solid #94a3b8; }
td { border: 0.3mm solid #94a3b8; padding: 1.2mm 1.5mm; vertical-align: middle; }
tr { break-inside: avoid; page-break-inside: avoid; }
td.n { width: 9mm; text-align: center; font-size: 5.5mm; font-weight: 900; background: #f1f5f9; }
td.nm .en { font-weight: 800; font-size: 3.7mm; }
td.nm .cn { font-size: 4.6mm; }
td.ag { width: 22mm; font-size: 3.2mm; color: #334155; }
td.c { width: 22mm; text-align: center; }
td.c b { font-size: 4.4mm; }
td.tot { width: 26mm; text-align: center; font-size: 6.2mm; font-weight: 900; color: #be123c; background: #fff7ed; }
td.rcv { width: 27mm; }
.line { border-bottom: 0.3mm solid #475569; height: 6.5mm; }
.how { font-size: 3mm; color: #475569; margin-top: .8mm; white-space: nowrap; }
.who { display: inline-block; border-radius: 99mm; padding: .2mm 2mm; font-size: 3mm; font-weight: 800; margin-top: .5mm; }
.cust, .key .cust { background: #d1fae5; color: #065f46; }
.agent, .key .agent { background: #fef08a; color: #854d0e; }
.hold, .key .hold { background: #f5d0fe; color: #86198f; }
.plus { color: #be123c; }
.dim { color: #cbd5e1; }
.zero { font-size: 3.6mm; font-weight: 700; color: #64748b; }
.got { font-size: 3mm; font-weight: 700; color: #166534; }
.grp { color: #be185d; font-weight: 800; font-size: 3mm; }
tr.quiet td { color: #64748b; } tr.quiet td.tot { background: #f8fafc; }
.end { display: flex; gap: 6mm; margin-top: 5mm; font-size: 4mm; font-weight: 700; break-inside: avoid; }
.end div { flex: 1; border: 0.4mm solid #94a3b8; border-radius: 3mm; padding: 2.5mm 3mm 9mm; }
@media screen { body { background: #f1f5f9; } main { background: #fff; width: 210mm; min-height: 290mm; margin: 6mm auto; padding: 9mm; box-shadow: 0 2px 10px rgba(0,0,0,.12); } }
</style></head><body>${pages}
<script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 400); });</script>
</body></html>`;
}
