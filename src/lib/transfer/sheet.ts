// =============================================================
// ย้ายเล่ม — the cover sheet as a black-and-white A4 PDF
// =============================================================
// Printed first in the person's packet: both sets of papers in filing order, a box to tick by
// pen for each, the "×2" and old/new-book marks, and whose case it is. Drawn with lines and text
// only (no fills) so it copies and prints cleanly on a mono printer. Content: checklist.ts.
//
// Thai text is drawn as glyph outlines laid out by fontkit, not with page.drawText: pdf-lib writes
// glyph ids only — it ignores mark positioning, and the mark variants the font swaps in (a tone
// mark above a vowel, a mark after ป ฝ ฟ) are missing from the width table it embeds, so each one
// printed as a wide gap ("ที่   ระบุ", "ปั ๊ม"). Outlines carry fontkit's own positions.
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, rgb, type PDFPage } from "pdf-lib";
import { filingSets, type FilingSet, type SheetJob } from "./checklist";

let cachedFont: Uint8Array | null = null;
const loadFont = () => (cachedFont ??= new Uint8Array(fs.readFileSync(path.join(process.cwd(), "public", "fonts", "Sarabun-Regular.ttf"))));
const K = rgb(0, 0, 0), G = rgb(0.35, 0.35, 0.35);

// ---- shaping ----
type Cmd = { command: string; args: number[] };
type Run = { glyphs: { path: { commands: Cmd[] } }[]; positions: { xAdvance: number; xOffset: number; yOffset: number }[] };
type FkFont = { unitsPerEm: number; layout(text: string, features?: unknown, script?: string): Run };
let fk: FkFont | null = null;
async function loadShaper(): Promise<void> {
  if (fk) return;
  const lib = (await import("@pdf-lib/fontkit")).default as unknown as { create(data: Uint8Array): FkFont };
  fk = lib.create(loadFont());
}
const SVG: Record<string, string> = { moveTo: "M", lineTo: "L", quadraticCurveTo: "Q", bezierCurveTo: "C", closePath: "Z" };
/** `text` as one SVG path at `size` (origin = start of the baseline, y down) and its width. Thai and other runs are shaped apart so each gets its own script's rules. */
function shape(text: string, size: number): { d: string; width: number } {
  const f = fk!, k = size / f.unitsPerEm;   // loadShaper() ran at the top of generateTransferSheetPdf
  let pen = 0;
  const out: string[] = [];
  for (const part of text.match(/[\u0E00-\u0E7F]+|[^\u0E00-\u0E7F]+/g) ?? []) {
    const run = f.layout(part, undefined, /[\u0E00-\u0E7F]/.test(part) ? "thai" : "latn");
    run.glyphs.forEach((g, i) => {
      const pos = run.positions[i], ox = pen + pos.xOffset, oy = pos.yOffset;
      for (const c of g.path.commands) {
        const a = c.args.map((v, n) => (n % 2 === 0 ? (v + ox) * k : -(v + oy) * k).toFixed(2));
        out.push(`${SVG[c.command] ?? ""}${a.join(" ")}`);
      }
      pen += pos.xAdvance;
    });
  }
  return { d: out.join(""), width: pen * k };
}
const widthOf = (text: string, size: number) => shape(text, size).width;
const W = 595.28, H = 841.89, M = 34;

export async function generateTransferSheetPdf(job: SheetJob): Promise<Uint8Array> {
  await loadShaper();
  const doc = await PDFDocument.create();
  const page = doc.addPage([W, H]);
  const text = (s: string, x: number, y: number, size: number, o: { bold?: boolean; gray?: boolean } = {}) => {
    const { d } = shape(s, size);
    if (!d) return;
    const color = o.gray ? G : K;
    // one weight on file: a thin outline of the same colour stands in for bold
    page.drawSvgPath(d, o.bold ? { x, y, color, borderColor: color, borderWidth: 0.45 } : { x, y, color, borderWidth: 0 });
  };
  const lost = job.case === "lost";
  const sets = filingSets(job.case, job.withExtension);

  // ---- head ----
  let y = H - M - 10;
  text(`ลำดับจัดเอกสาร  ·  ${lost ? "กรณี Passport เล่มเดิมหาย" : "กรณี Passport เล่มเดิมยังอยู่"}`, M, y, 10, { gray: true });
  y -= 26;
  text(`${lost ? "Passport หาย" : "ย้ายเล่ม Passport"}${job.withExtension ? " + ขออยู่ต่อ" : ""}`, M, y, 22, { bold: true });
  y -= 24;
  text(job.name || "ชื่อลูกค้า ......................................", M, y, 15, { bold: true });
  y -= 17;
  text([`เล่มใหม่ ${job.passportNo || "................"}`, `เล่มเก่า ${job.oldPassportNo || "................"}`, job.office, job.date, job.agent].filter(Boolean).join("   ·   "), M, y, 10.5);
  y -= 10;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1.2, color: K });
  y -= 12;

  // ---- the sets, side by side ----
  const gap = 14, colW = sets.length > 1 ? (W - 2 * M - gap) / 2 : W - 2 * M;
  const ROW = 42;
  let bottom = y;
  sets.forEach((s, i) => { bottom = Math.min(bottom, drawSet(page, text, s, M + i * (colW + gap), y, colW, ROW)); });

  // ---- notes ----
  let ny = bottom - 16;
  const notes: [string, string[]][] = lost
    ? [["×2 = เตรียม 2 ใบ", ["เล่มใหม่: Biodata, หน้า 2", "ใบแจ้งความ, TM30"]], ["ไม่มีเอกสารเล่มเก่า", ["ตัดหน้า Biodata, Cancel 4–5 และ", "Entry Stamp ของเล่มเก่าออก"]], ["ถ้ามีรูปเล่มเก่า", ["พิมพ์รูปหน้า Biodata หรือ Entry Stamp", "แนบไปด้วย ช่วยให้ค้นข้อมูลเร็วขึ้น"]]]
    : [["×2 = เตรียม 2 ใบ", ["เล่มใหม่: Biodata, หน้า 2", "เล่มเก่า: Biodata, Entry Stamp ล่าสุด · TM30"]], ["มีเฉพาะชุดที่ 1", ["แบบฟอร์ม Transfer, หนังสือสถานทูต,", "หน้า Cancel 4–5"]], ["มีเฉพาะชุดที่ 2", ["TM7, STM2, STM9, STM11,", "กระดาษ A4 เปล่า"]]];
  const nW = (W - 2 * M - 2 * 10) / 3, nH = 50;
  notes.forEach(([head, lines], i) => {
    const x = M + i * (nW + 10);
    page.drawRectangle({ x, y: ny - nH, width: nW, height: nH, borderColor: K, borderWidth: 0.8 });
    text(head, x + 7, ny - 14, 10.5, { bold: true });
    lines.forEach((l, k) => text(l, x + 7, ny - 27 - k * 11.5, 8.6));
  });
  ny -= nH + 14;
  text("สำเนาทุกแผ่นเซ็นชื่อ  ·  จัดเรียงตามเลขในแต่ละชุด  ·  ติ๊กในช่องเมื่อใส่แฟ้มแล้ว", M, ny, 9.5, { gray: true });
  return doc.save();
}

function drawSet(page: PDFPage, text: (s: string, x: number, y: number, size: number, o?: { bold?: boolean; gray?: boolean }) => void, s: FilingSet, x: number, top: number, w: number, ROW: number): number {
  const headH = 24;
  page.drawRectangle({ x, y: top - headH, width: w, height: headH, borderColor: K, borderWidth: 1.4 });
  text(s.title, x + 8, top - 16.5, 13, { bold: true });
  const cnt = `${s.items.length} รายการ`;
  text(cnt, x + w - 8 - widthOf(cnt, 9.5), top - 15.5, 9.5);
  let y = top - headH;
  s.items.forEach((it, k) => {
    const mid = y - ROW / 2;
    page.drawRectangle({ x, y: y - ROW, width: w, height: ROW, borderColor: K, borderWidth: 0.6 });
    page.drawRectangle({ x: x + 8, y: mid - 7, width: 14, height: 14, borderColor: K, borderWidth: 1.3 });            // tick box
    const num = String(k + 1);
    text(num, x + 31 - widthOf(num, 12) / 2, mid - 4, 12, { bold: true });
    text(".", x + 31 + widthOf(num, 12) / 2 + 0.5, mid - 4, 12, { bold: true });
    // right-hand marks first, so the title knows how much room is left
    let rx = x + w - 7;
    if (it.x2) { const t = "×2"; const tw = widthOf(t, 11) + 8; rx -= tw; page.drawRectangle({ x: rx, y: mid - 8, width: tw, height: 16, borderColor: K, borderWidth: 1.2 }); text(t, rx + 4, mid - 4, 11, { bold: true }); rx -= 5; }
    if (it.book) { const t = it.book === "new" ? "เล่มใหม่" : "เล่มเก่า"; const tw = widthOf(t, 8.5) + 8; rx -= tw; page.drawRectangle({ x: rx, y: mid - 7, width: tw, height: 14, borderColor: K, borderWidth: it.book === "old" ? 0.7 : 1.2, borderDashArray: it.book === "old" ? [2.5, 1.5] : undefined }); text(t, rx + 4, mid - 3, 8.5); rx -= 5; }
    const tx = x + 44, room = rx - tx;
    const fit = (str: string, size: number) => { let sz = size; while (sz > 6.5 && widthOf(str, sz) > room) sz -= 0.5; return sz; };
    const sub = [it.sub, it.confirm ? "(รอยืนยันกับ ตม.)" : ""].filter(Boolean).join("  ");
    if (sub) { text(it.th, tx, mid + 2.5, fit(it.th, 11.5), { bold: true }); text(sub, tx, mid - 10, fit(sub, 8.6), { gray: true }); }
    else text(it.th, tx, mid - 4, fit(it.th, 11.5), { bold: true });
    y -= ROW;
  });
  return y;
}
