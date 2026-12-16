// ใบปะหน้าปึกเอกสาร — papers are stacked BY MAIN AGENT, never more than ten to a clip (numbers 01–10, 11–20, … of that agent);
// a clip is named by its agent and number range, one cover page each,
// so the one person at the counter can see at a glance which clip a customer's papers are in,
// plus a last page listing everyone A–Z with their number and stack.
// Returns a self-contained HTML document that prints itself when opened.

export type StackPerson = { order: number; name: string; cn: string; agent: string; main: string; vip?: boolean };

const TINTS = [
  { bg: "#fce7f3", edge: "#f472b6", fg: "#9d174d" },   // pink
  { bg: "#e0f2fe", edge: "#38bdf8", fg: "#075985" },   // sky
  { bg: "#ecfccb", edge: "#a3e635", fg: "#3f6212" },   // lime
  { bg: "#fef3c7", edge: "#fbbf24", fg: "#92400e" },   // amber
  { bg: "#ede9fe", edge: "#a78bfa", fg: "#5b21b6" },   // violet
  { bg: "#ccfbf1", edge: "#2dd4bf", fg: "#115e59" },   // teal
];
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const no = (n: number) => String(n).padStart(2, "0");

export function stackCoverHtml(people: StackPerson[], opts: { date: string; office: string }): string {
  const list = [...people].sort((a, b) => a.order - b.order);
  // main agents, biggest first; inside an agent, clips of ten in card-number order
  const byAgent = new Map<string, StackPerson[]>();
  for (const p of list) { const k = p.main || "ลูกค้าตรง"; byAgent.set(k, [...(byAgent.get(k) ?? []), p]); }
  const agents = [...byAgent.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  // inside an agent: one clip per ten numbers (01–10, 11–20, …) — more than ten in a clip is slow to search
  const SIZE = 10;
  type Stack = { k: number; agent: string; from: number; to: number; rows: StackPerson[] };
  const stacks: Stack[] = [];
  for (const [agent, rows] of agents) {
    const parts = new Map<number, StackPerson[]>();
    for (const p of rows) { const c = Math.ceil(Math.max(1, p.order) / SIZE); parts.set(c, [...(parts.get(c) ?? []), p]); }
    for (const c of [...parts.keys()].sort((a, b) => a - b)) stacks.push({ k: stacks.length + 1, agent, from: (c - 1) * SIZE + 1, to: c * SIZE, rows: parts.get(c)! });
  }
  const span = (st: Stack) => `${no(st.from)}–${no(st.to)}`;
  const stackOf = new Map<StackPerson, Stack>();
  for (const st of stacks) for (const p of st.rows) stackOf.set(p, st);
  const tint = (k: number) => TINTS[(k - 1) % TINTS.length];

  const pages = stacks.map((st) => {
    const t = tint(st.k), rows = st.rows;
    return `<section class="page">
      <header style="background:${t.bg};border:3px solid ${t.edge};color:${t.fg}">
        <div class="big">${esc(st.agent)}</div>
        <div class="range">เลข ${span(st)}</div>
        <div class="meta">${esc(opts.office)}<br>${esc(opts.date)} · ${rows.length} คน</div>
      </header>
      <table><thead><tr><th colspan="4" style="color:${t.fg}">${esc(st.agent)} · เลข ${span(st)}</th></tr></thead><tbody>${rows.map((p) => `<tr>
        <td class="n" style="background:${t.bg};color:${t.fg}">${no(p.order)}</td>
        <td class="en">${esc(p.name || "(ยังไม่มีชื่อ)")}${p.vip ? ' <span class="vip">VIP</span>' : ""}<div class="ag">${esc(p.agent)}</div></td>
        <td class="cn">${esc(p.cn)}</td>
        <td class="tick"></td>
      </tr>`).join("")}</tbody></table>
      <footer>เลข = ลำดับในรูป summary ของเอเจ้นต์นั้น · ✔ ช่องขวา = ลูกค้ามาแล้ว / หยิบเอกสารแล้ว</footer>
    </section>`;
  });

  const az = [...list].sort((a, b) => a.name.localeCompare(b.name));
  const index = `<section class="page">
    <h2>ดัชนีหาเร็ว A–Z · ${esc(opts.office)} · ${esc(opts.date)} · ${list.length} คน</h2>
    <div class="idx">${az.map((p) => { const st = stackOf.get(p)!, t = tint(st.k); return `<div class="row">
      <span class="chip" style="background:${t.bg};border-color:${t.edge};color:${t.fg}">${esc(st.agent)} ${span(st)}</span>
      <span class="in">${no(p.order)}</span><span class="ie">${esc(p.name || "(ยังไม่มีชื่อ)")}</span><span class="ic">${esc(p.cn)}</span></div>`; }).join("")}</div>
  </section>`;

  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ใบปะหน้าปึกเอกสาร ${esc(opts.date)}</title>
<style>
@page { size: A4 portrait; margin: 10mm; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: "Sarabun", "Noto Sans Thai", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif; color: #111; }
.page { page-break-after: always; break-after: page; padding: 2mm; }
.page:last-child { page-break-after: auto; break-after: auto; }
header { display: flex; align-items: center; gap: 6mm; border-radius: 5mm; padding: 3mm 7mm; height: 34mm; overflow: hidden; }
.big { font-size: 16mm; font-weight: 900; line-height: 1.25; white-space: nowrap; }
.pk { font-size: 6mm; font-weight: 800; opacity: .85; }
.part { font-size: 8mm; opacity: .8; }
.range { font-size: 11mm; font-weight: 900; white-space: nowrap; }
.meta { margin-left: auto; text-align: right; font-size: 4.2mm; font-weight: 700; line-height: 1.35; white-space: nowrap; }
table { width: 100%; border-collapse: collapse; margin-top: 5mm; }
thead { display: table-header-group; }
th { text-align: left; font-size: 4mm; padding: 0 0 1.5mm; border: 0; }
tr { break-inside: avoid; page-break-inside: avoid; }
td { border: 0.4mm solid #94a3b8; padding: 2.2mm 3mm; height: 20mm; vertical-align: middle; }
td.n { width: 22mm; text-align: center; font-size: 12mm; font-weight: 900; }
td.en { font-size: 6.6mm; font-weight: 800; letter-spacing: .2mm; }
td.cn { width: 52mm; font-size: 11mm; font-weight: 700; text-align: center; white-space: nowrap; }
td.tick { width: 18mm; }
.ag { font-size: 3.6mm; font-weight: 600; color: #64748b; margin-top: .6mm; letter-spacing: 0; }
.vip { font-size: 3.6mm; background: #fde047; color: #713f12; border-radius: 1.5mm; padding: .4mm 1.6mm; vertical-align: middle; }
footer { margin-top: 3mm; font-size: 3.6mm; color: #64748b; }
h2 { font-size: 6mm; margin: 0 0 4mm; }
.idx { column-count: 2; column-gap: 8mm; }
.row { display: flex; align-items: center; gap: 2.5mm; padding: 1.5mm 0; border-bottom: 0.25mm solid #e2e8f0; break-inside: avoid; font-size: 4.4mm; }
.chip { border: 0.4mm solid; border-radius: 99mm; padding: .3mm 2.2mm; font-weight: 800; font-size: 3.3mm; white-space: nowrap; }
.in { font-weight: 900; width: 8mm; text-align: right; }
.ie { font-weight: 700; flex: 1; min-width: 0; }
.ic { font-size: 5mm; white-space: nowrap; }
@media screen { body { background: #f1f5f9; } .page { background: #fff; width: 210mm; min-height: 290mm; margin: 6mm auto; padding: 10mm; box-shadow: 0 2px 10px rgba(0,0,0,.12); } }
</style></head><body>${pages.join("")}${index}
<script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 400); });</script>
</body></html>`;
}
