"use client";

// =============================================================
// /tm8 — fill the TM.8 (Application for re-entry permit) one person at a time
// =============================================================
// Scan the passport and the TM30 receipt (and the entry stamp, if at hand) with
// the same AI scanners as /tm87, type in what the papers do not say (where to,
// when, how, why), download the PDF. Signature and photo are left for the customer.

import { useState } from "react";
import AiPassportScanner, { type AiScanResult } from "@/components/AiPassportScanner";
import AiStampScanner, { type StampScanResult } from "@/components/AiStampScanner";
import AiTm30Scanner, { type AiTm30ScanResult } from "@/components/AiTm30Scanner";
import { ddmmyyyyToIso } from "@/lib/today/types";
import type { Tm8Data } from "@/lib/tm8/generator";

type Form = {
  writtenAt: string; date: string; yearStyle: "ad" | "be";
  lastName: string; firstName: string; middleName: string; nationality: string; dateOfBirth: string; placeOfBirth: string; countryOfBirth: string; occupation: string; phone: string;
  houseNo: string; road: string; subDistrict: string; district: string; province: string;
  entry: Tm8Data["entry"]; travelTo: string; leaveDate: string; returnDate: string; transport: string; purpose: string;
  passportCountry: string; passportIssuedAt: string; passportNo: string; passportIssueDate: string; passportExpiryDate: string;
  visaCategory: Tm8Data["visaCategory"]; visaOther: string; visaIssuedAt: string; visaIssueDate: string; arrivalDate: string; admittedUntil: string;
};
const todayIso = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const EMPTY: Form = {
  writtenAt: "BANGKOK", date: todayIso(), yearStyle: "ad",
  lastName: "", firstName: "", middleName: "", nationality: "", dateOfBirth: "", placeOfBirth: "", countryOfBirth: "", occupation: "", phone: "",
  houseNo: "", road: "", subDistrict: "", district: "", province: "",
  entry: "single", travelTo: "", leaveDate: "", returnDate: "", transport: "AIRPLANE", purpose: "",
  passportCountry: "", passportIssuedAt: "", passportNo: "", passportIssueDate: "", passportExpiryDate: "",
  visaCategory: "", visaOther: "", visaIssuedAt: "", visaIssueDate: "", arrivalDate: "", admittedUntil: "",
};
// demonym on the passport scan → country name for the "country" blanks (others are typed by hand)
const COUNTRY: Record<string, string> = { CHINESE: "CHINA", INDIAN: "INDIA", VIETNAMESE: "VIETNAM", RUSSIAN: "RUSSIA", JAPANESE: "JAPAN", KOREAN: "KOREA", AMERICAN: "USA", BRITISH: "UNITED KINGDOM", MYANMAR: "MYANMAR", BURMESE: "MYANMAR", MALAYSIAN: "MALAYSIA", FRENCH: "FRANCE", GERMAN: "GERMANY" };
const inp = "w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm";
const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm font-semibold ${on ? "border-sky-500 bg-sky-500 text-white" : "border-slate-300 bg-white text-slate-700"}`;
// defined at module level so React keeps the same input mounted while typing
function TextField({ label, value, placeholder, list, onChange }: { label: string; value: string; placeholder?: string; list?: string; onChange: (v: string) => void }) {
  return <label className="block text-xs text-slate-600">{label}<input className={inp} value={value} placeholder={placeholder} list={list} onChange={(e) => onChange(e.target.value)} /></label>;
}
const DATE_FIELDS = [["วันเกิด", "dateOfBirth"], ["วันออกพาส", "passportIssueDate"], ["พาสหมดอายุ", "passportExpiryDate"], ["วันออกวีซ่า", "visaIssueDate"], ["วันเข้า", "arrivalDate"], ["อนุญาตให้อยู่ถึง", "admittedUntil"]] as const;

export default function Tm8Page() {
  const [f, setF] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));
  const up = (s: string) => s.toUpperCase();

  function onPassport(d: AiScanResult) {
    setF((p) => {
      const nationality = d.nationality || p.nationality;
      const country = COUNTRY[nationality.trim().toUpperCase()] ?? "";
      return {
        ...p,
        firstName: d.firstName || p.firstName, lastName: d.lastName || p.lastName, nationality,
        dateOfBirth: d.dateOfBirth || p.dateOfBirth, placeOfBirth: d.placeOfBirth || p.placeOfBirth,
        passportNo: d.passportNo || p.passportNo, passportIssueDate: d.passportIssueDate || p.passportIssueDate,
        passportExpiryDate: d.passportExpiryDate || p.passportExpiryDate, passportIssuedAt: d.passportIssuedAt || p.passportIssuedAt,
        countryOfBirth: p.countryOfBirth || country, passportCountry: p.passportCountry || country,
      };
    });
    setMsg("อ่านพาสปอร์ตแล้ว ตรวจชื่อ/เลข/วันที่อีกครั้ง"); setError("");
  }
  function onTm30(d: AiTm30ScanResult) {
    setF((p) => ({ ...p, houseNo: d.houseNo || p.houseNo, road: d.road || p.road, subDistrict: d.subDistrict || p.subDistrict, district: d.district || p.district, province: d.province || p.province }));
    setMsg("อ่านที่อยู่จาก TM30 แล้ว"); setError("");
  }
  function onStamp(d: StampScanResult) {
    setF((p) => ({ ...p, arrivalDate: d.arrivalDate || p.arrivalDate, admittedUntil: d.admittedUntil || p.admittedUntil, visaOther: p.visaOther || (d.visaType ? up(d.visaType) : "") }));
    setMsg("อ่านตราเข้าแล้ว — เลือกประเภทวีซ่าครั้งล่าสุดเองด้านล่าง"); setError("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(""); setMsg("");
    try {
      for (const [label, k] of DATE_FIELDS) if (f[k] && !ddmmyyyyToIso(f[k])) throw new Error(`${label}: ใช้รูปแบบ DD/MM/YYYY`);
      const payload: Tm8Data = {
        writtenAt: f.writtenAt, date: f.date, buddhistYear: f.yearStyle === "be",
        lastName: f.lastName, firstName: f.firstName, middleName: f.middleName, nationality: f.nationality,
        dateOfBirth: ddmmyyyyToIso(f.dateOfBirth), placeOfBirth: f.placeOfBirth, countryOfBirth: f.countryOfBirth, occupation: f.occupation, phone: f.phone,
        houseNo: f.houseNo, road: f.road, subDistrict: f.subDistrict, district: f.district, province: f.province,
        entry: f.entry, travelTo: f.travelTo, leaveDate: f.leaveDate, returnDate: f.returnDate, transport: f.transport, purpose: f.purpose,
        passportCountry: f.passportCountry, passportIssuedAt: f.passportIssuedAt, passportNo: f.passportNo,
        passportIssueDate: ddmmyyyyToIso(f.passportIssueDate), passportExpiryDate: ddmmyyyyToIso(f.passportExpiryDate),
        visaCategory: f.visaCategory, visaOther: f.visaOther, visaIssuedAt: f.visaIssuedAt, visaIssueDate: ddmmyyyyToIso(f.visaIssueDate),
        arrivalDate: ddmmyyyyToIso(f.arrivalDate), admittedUntil: ddmmyyyyToIso(f.admittedUntil),
      };
      const r = await fetch("/api/tm8", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error((j as { error?: string }).error || `HTTP ${r.status}`); }
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = `TM8_${f.lastName}_${f.firstName}.pdf`.replace(/\s+/g, "_"); a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      setMsg("ดาวน์โหลด TM.8 แล้ว");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  // plain function (not a component) so inputs keep focus while typing
  const field = (label: string, k: keyof Form, placeholder?: string, list?: string) => (
    <TextField key={k} label={label} value={f[k] as string} placeholder={placeholder} list={list} onChange={(v) => set(k, up(v) as Form[typeof k])} />
  );

  return (
    <main className="mx-auto max-w-3xl p-3 pb-24 sm:p-5">
      <h1 className="mb-1 text-xl font-bold text-sky-600">🛫 TM.8 — ขออนุญาตกลับเข้ามาอีก (Re-entry)</h1>
      <p className="mb-3 text-xs text-slate-500">สแกนพาสปอร์ตกับใบ TM30 ให้กรอกเอง (มีหน้าตราเข้าก็สแกนเพิ่มได้) แล้วเติมช่องที่เอกสารไม่มี · ลายเซ็นและรูป 4×6 เว้นให้ลูกค้า</p>
      <div className="mb-3 flex flex-wrap gap-2">
        <AiPassportScanner onScan={onPassport} onError={setError} />
        <AiTm30Scanner onScan={(d) => onTm30(d)} onError={setError} />
        <AiStampScanner onScan={onStamp} onError={setError} />
      </div>
      {msg && <div className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{msg}</div>}
      {error && <div className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}

      <datalist id="tm8-office"><option value="BANGKOK" /><option value="NONTHABURI" /><option value="RAYONG" /><option value="CHIANG SAEN" /><option value="PATTAYA" /></datalist>
      <datalist id="tm8-occ"><option value="BUSINESS" /><option value="EMPLOYEE" /><option value="RETIRED" /><option value="STUDENT" /><option value="NONE" /></datalist>
      <datalist id="tm8-by"><option value="AIRPLANE" /><option value="CAR" /><option value="BUS" /><option value="BOAT" /></datalist>
      <datalist id="tm8-purpose"><option value="BUSINESS" /><option value="VISIT FAMILY" /><option value="TRAVEL" /><option value="HOLIDAY" /></datalist>

      <form onSubmit={submit} className="space-y-4">
        <section className="rounded-xl border border-pink-200 bg-white p-3">
          <h2 className="mb-2 text-sm font-semibold text-pink-600">หัวฟอร์ม</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {field("เขียนที่", "writtenAt", "BANGKOK", "tm8-office")}
            <label className="block text-xs text-slate-600">วันที่ยื่น<input type="date" className={inp} value={f.date} onChange={(e) => set("date", e.target.value)} /></label>
            <label className="block text-xs text-slate-600">ปีบนฟอร์ม<select className={inp} value={f.yearStyle} onChange={(e) => set("yearStyle", e.target.value as Form["yearStyle"])}><option value="ad">ค.ศ. (เหมือน TM.7)</option><option value="be">พ.ศ.</option></select></label>
          </div>
        </section>

        <section className="rounded-xl border border-sky-200 bg-white p-3">
          <h2 className="mb-2 text-sm font-semibold text-sky-600">ผู้ขอ</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {field("นามสกุล (family name)", "lastName")}
            {field("ชื่อ (first name)", "firstName")}
            {field("ชื่อรอง (middle)", "middleName")}
            {field("สัญชาติ", "nationality", "CHINESE")}
            {field("วันเกิด DD/MM/YYYY", "dateOfBirth", "05/03/1992")}
            {field("สถานที่เกิด", "placeOfBirth")}
            {field("ประเทศที่เกิด", "countryOfBirth", "CHINA")}
            {field("อาชีพ", "occupation", "BUSINESS", "tm8-occ")}
            <label className="block text-xs text-slate-600">เบอร์โทรผู้ยื่น (พิมพ์ใต้กรอบรูป)<input type="tel" inputMode="tel" className={inp} value={f.phone} placeholder="0812345678" onChange={(e) => set("phone", e.target.value)} /></label>
          </div>
        </section>

        <section className="rounded-xl border border-emerald-200 bg-white p-3">
          <h2 className="mb-2 text-sm font-semibold text-emerald-600">ที่อยู่ปัจจุบัน (จาก TM30)</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {field("บ้านเลขที่", "houseNo")}
            {field("ถนน", "road")}
            {field("ตำบล/แขวง", "subDistrict")}
            {field("อำเภอ/เขต", "district")}
            {field("จังหวัด", "province")}
          </div>
        </section>

        <section className="rounded-xl border border-amber-200 bg-white p-3">
          <h2 className="mb-2 text-sm font-semibold text-amber-600">การเดินทาง</h2>
          <div className="mb-2 flex flex-wrap gap-2" role="radiogroup" aria-label="ประเภท Re-entry">
            <button type="button" role="radio" aria-checked={f.entry === "single"} className={chip(f.entry === "single")} onClick={() => set("entry", "single")}>หนึ่งครั้ง (Single)</button>
            <button type="button" role="radio" aria-checked={f.entry === "multiple"} className={chip(f.entry === "multiple")} onClick={() => set("entry", "multiple")}>มากกว่าหนึ่งครั้ง (Multiple)</button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {field("จะเดินทางไปประเทศ", "travelTo", "CHINA")}
            <label className="block text-xs text-slate-600">ออกจากไทยวันที่<input type="date" className={inp} value={f.leaveDate} onChange={(e) => set("leaveDate", e.target.value)} /></label>
            <label className="block text-xs text-slate-600">กลับไทยประมาณวันที่<input type="date" className={inp} value={f.returnDate} onChange={(e) => set("returnDate", e.target.value)} /></label>
            {field("โดยทาง", "transport", "AIRPLANE", "tm8-by")}
            {field("เพื่อไป (วัตถุประสงค์)", "purpose", "VISIT FAMILY", "tm8-purpose")}
          </div>
        </section>

        <section className="rounded-xl border border-violet-200 bg-white p-3">
          <h2 className="mb-2 text-sm font-semibold text-violet-600">หนังสือเดินทาง</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {field("ของประเทศ", "passportCountry", "CHINA")}
            {field("ออกให้ที่", "passportIssuedAt")}
            {field("เลขพาสปอร์ต", "passportNo")}
            {field("วันออกพาส DD/MM/YYYY", "passportIssueDate")}
            {field("พาสหมดอายุ DD/MM/YYYY", "passportExpiryDate")}
          </div>
        </section>

        <section className="rounded-xl border border-rose-200 bg-white p-3">
          <h2 className="mb-2 text-sm font-semibold text-rose-600">วีซ่าครั้งล่าสุด / การเข้าเมือง (หน้า 2)</h2>
          <div className="mb-2 flex flex-wrap gap-2" role="radiogroup" aria-label="ประเภทวีซ่าครั้งล่าสุด">
            {([["nonimm", "Non-Immigrant"], ["tourist", "Tourist"], ["transit", "Transit"], ["other", "อื่น ๆ"], ["", "ไม่ติ๊ก"]] as const).map(([v, label]) => (
              <button key={v || "none"} type="button" role="radio" aria-checked={f.visaCategory === v} className={chip(f.visaCategory === v)} onClick={() => set("visaCategory", v)}>{label}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {f.visaCategory === "other" && field("ระบุ (อื่น ๆ)", "visaOther", "VISA EXEMPTION")}
            {field("วีซ่าออกให้ที่", "visaIssuedAt")}
            {field("วันออกวีซ่า DD/MM/YYYY", "visaIssueDate")}
            {field("มาถึงไทยเมื่อ DD/MM/YYYY", "arrivalDate")}
            {field("อนุญาตให้อยู่ถึง DD/MM/YYYY", "admittedUntil")}
          </div>
        </section>

        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-600 disabled:opacity-50">{busy ? "กำลังสร้าง…" : "⬇️ ดาวน์โหลด TM.8 (PDF)"}</button>
          <button type="button" onClick={() => { setF({ ...EMPTY, date: todayIso() }); setMsg(""); setError(""); }} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm">ล้างฟอร์ม</button>
        </div>
      </form>
      <p className="mt-3 text-[11px] text-slate-400">วันที่บนฟอร์มพิมพ์เป็น วัน / ชื่อเดือนอังกฤษ / ปี · อายุคำนวณจากวันเกิดให้อัตโนมัติ · ช่องที่เว้นว่างจะไม่ถูกพิมพ์</p>
    </main>
  );
}
