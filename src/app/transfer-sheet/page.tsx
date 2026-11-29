"use client";

// /transfer-sheet — the printed cover sheet of a ย้ายเล่ม case: both sets of papers in filing order,
// with a box to tick by pen for each. Opened from the card (the case travels in localStorage).
import { useEffect, useState } from "react";
import { filingSets, SHEET_KEY, type FilingSet, type SheetJob } from "@/lib/transfer/checklist";

const THEME = {
  lost: [{ bg: "#ffe2cf", ink: "#b4480f", dot: "#c2500f" }, { bg: "#dde3ff", ink: "#3447c4", dot: "#3f51c9" }],
  cancel: [{ bg: "#ffdfe9", ink: "#b3245c", dot: "#d6377a" }, { bg: "#d6f3e4", ink: "#0f7a53", dot: "#0f8a5c" }],
} as const;

export default function TransferSheetPage() {
  const [job, setJob] = useState<SheetJob | null>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    try { const raw = localStorage.getItem(SHEET_KEY); if (raw) setJob(JSON.parse(raw) as SheetJob); else setGone(true); } catch { setGone(true); }
  }, []);
  if (gone) return <main className="mx-auto max-w-xl p-6 text-center text-slate-600">ไม่พบข้อมูลเคส — เปิดหน้านี้จากปุ่ม “📋 ใบจัดเอกสาร” บนการ์ดลูกค้า</main>;
  if (!job) return <main className="p-6 text-center text-slate-500">กำลังโหลด…</main>;
  const sets = filingSets(job.case, job.withExtension);
  const theme = THEME[job.case];
  const lost = job.case === "lost";

  const column = (s: FilingSet, i: number) => {
    const c = theme[i];
    return (
      <section key={s.title} style={{ background: c.bg, borderRadius: 18, padding: "12px 12px 14px", breakInside: "avoid" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", margin: "0 4px 8px" }}>
          <h2 style={{ fontSize: 19, fontWeight: 800, color: c.ink, margin: 0 }}>{s.title}</h2>
          <span style={{ fontSize: 12, fontWeight: 700, color: c.ink }}>{s.items.length} รายการ</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {s.items.map((it, k) => (
            <div key={k} style={{ display: "flex", alignItems: "center", gap: 9, background: "#fff", borderRadius: 12, padding: "7px 10px", minHeight: 46 }}>
              <span style={{ flex: "none", width: 20, height: 20, border: `2.5px solid ${c.dot}`, borderRadius: 5 }} />
              <span style={{ flex: "none", width: 24, height: 24, borderRadius: "50%", background: c.dot, color: "#fff", fontSize: 13, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{k + 1}</span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 14.5, fontWeight: 700, color: "#1f2937", lineHeight: 1.25 }}>{it.th}</div>
                {it.sub && <div style={{ fontSize: 11.5, color: "#6b7280", lineHeight: 1.3 }}>{it.sub}</div>}
                {it.confirm && <span style={{ display: "inline-block", marginTop: 2, border: "1.5px dashed #c2410c", color: "#9a3412", borderRadius: 99, padding: "0 7px", fontSize: 10.5, fontWeight: 700 }}>รอยืนยันกับ ตม.</span>}
              </div>
              {it.book && <span style={{ flex: "none", borderRadius: 99, padding: "1px 8px", fontSize: 11, fontWeight: 800, background: it.book === "new" ? "#d6ecff" : "#e9e0ff", color: it.book === "new" ? "#1d5fa8" : "#5b3fb0" }}>{it.book === "new" ? "เล่มใหม่" : "เล่มเก่า"}</span>}
              {it.x2 && <span style={{ flex: "none", borderRadius: 99, padding: "1px 7px", fontSize: 11, fontWeight: 800, background: "#ffe98a", color: "#7a5200" }}>×2</span>}
            </div>
          ))}
        </div>
      </section>
    );
  };

  return (
    <main className="sheet mx-auto max-w-[820px] p-4 print:max-w-none print:p-0" style={{ WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>
      <style>{`@page { size: A4 portrait; margin: 10mm; } @media print { body { background: #fff !important; padding-bottom: 0 !important; } }`}</style>
      <div className="mb-3 flex flex-wrap items-center gap-2 print:hidden">
        <button type="button" onClick={() => window.print()} className="rounded-xl bg-sky-500 px-4 py-2 text-sm font-extrabold text-white">🖨 พิมพ์ใบนี้</button>
        <span className="text-sm text-slate-500">ใบปะหน้าแฟ้ม: ติ๊กด้วยปากกาตอนจัดเอกสาร เรียงตามเลข</span>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
        <span style={{ borderRadius: 99, padding: "2px 12px", fontSize: 12.5, fontWeight: 800, background: theme[0].bg, color: theme[0].ink }}>ลำดับจัดเอกสาร</span>
        <span style={{ borderRadius: 99, padding: "2px 12px", fontSize: 12.5, fontWeight: 800, background: theme[1].bg, color: theme[1].ink }}>{lost ? "กรณี Passport เล่มเดิมหาย" : "กรณี Passport เล่มเดิมยังอยู่"}</span>
      </div>
      <h1 style={{ fontSize: 28, fontWeight: 900, color: "#1f2540", margin: "2px 0 0", lineHeight: 1.15 }}>{lost ? "Passport หาย" : "ย้ายเล่ม Passport"}{job.withExtension ? " + ขออยู่ต่อ" : ""}</h1>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 18px", margin: "6px 0 10px", fontSize: 14, color: "#1f2937" }}>
        <span><b style={{ fontSize: 17 }}>{job.name || "ชื่อลูกค้า ……………………"}</b>{job.cn ? ` ${job.cn}` : ""}</span>
        <span>เล่มใหม่ <b>{job.passportNo || "…………"}</b></span>
        <span>เล่มเก่า <b>{job.oldPassportNo || "…………"}</b></span>
        <span>{job.office} · {job.date}{job.agent ? ` · ${job.agent}` : ""}</span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: sets.length > 1 ? "1fr 1fr" : "1fr", gap: 12, alignItems: "start" }}>
        {sets.map(column)}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginTop: 12, fontSize: 12, lineHeight: 1.45 }}>
        <div style={{ background: "#fff3bf", borderRadius: 14, padding: "8px 12px", color: "#5c4300" }}><b style={{ display: "block", fontSize: 13 }}>×2 เตรียม 2 ใบ</b>{lost ? "เล่มใหม่: Biodata, หน้า 2 · ใบแจ้งความ · TM30" : "เล่มใหม่: Biodata, หน้า 2 · เล่มเก่า: Biodata, Entry Stamp ล่าสุด · TM30"}</div>
        {lost ? (
          <>
            <div style={{ background: theme[0].bg, borderRadius: 14, padding: "8px 12px", color: theme[0].ink }}><b style={{ display: "block", fontSize: 13 }}>ไม่มีเอกสารเล่มเก่า</b>ตัดหน้า Biodata, Cancel 4–5 และ Entry Stamp ของเล่มเก่าออก</div>
            <div style={{ background: theme[1].bg, borderRadius: 14, padding: "8px 12px", color: theme[1].ink }}><b style={{ display: "block", fontSize: 13 }}>ถ้ามีรูปเล่มเก่า</b>พิมพ์รูปหน้า Biodata หรือ Entry Stamp แนบไปด้วย ช่วยให้ค้นข้อมูลเร็วขึ้น</div>
          </>
        ) : (
          <>
            <div style={{ background: theme[0].bg, borderRadius: 14, padding: "8px 12px", color: theme[0].ink }}><b style={{ display: "block", fontSize: 13 }}>มีเฉพาะชุดที่ 1</b>แบบฟอร์ม Transfer, หนังสือสถานทูต, หน้า Cancel 4–5</div>
            <div style={{ background: theme[1].bg, borderRadius: 14, padding: "8px 12px", color: theme[1].ink }}><b style={{ display: "block", fontSize: 13 }}>มีเฉพาะชุดที่ 2</b>TM7, STM2, STM9, STM11, กระดาษ A4 เปล่า</div>
          </>
        )}
      </div>
      <div style={{ marginTop: 8, fontSize: 11.5, color: "#6b7280" }}>สำเนาทุกแผ่นเซ็นชื่อ · จัดเรียงตามเลขในแต่ละชุด</div>
    </main>
  );
}
