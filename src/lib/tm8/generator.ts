// =============================================================
// TM.8 — Application for re-entry permit (คำขออนุญาตเพื่อกลับเข้ามาในราชอาณาจักรอีก)
// =============================================================
// Two-page official form (public/templates/tm8.pdf, 595.32 × 841.92 pt). The
// template has a text layer; every blank below is the dotted run after its
// printed label, read from the template as [x0, x1, baseline] with the
// baseline measured from the TOP of the page. Each value is centred on its
// run and shrunk to fit. Dates are written day / English month name / year,
// like the TM.7 and TM.87 pages; the year is A.D. unless `buddhistYear` is set
// (the form's own label says พ.ศ.). Signature and photo box are left empty.
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export type Tm8Data = {
  writtenAt: string;            // เขียนที่, e.g. "BANGKOK"
  date: string;                 // ISO yyyy-mm-dd
  buddhistYear?: boolean;       // write years as พ.ศ. (default: ค.ศ.)
  lastName: string;
  firstName: string;
  middleName?: string;
  nationality: string;
  dateOfBirth?: string;         // ISO
  placeOfBirth?: string;
  countryOfBirth?: string;
  occupation?: string;
  houseNo?: string; road?: string; subDistrict?: string; district?: string; province?: string;
  entry: "single" | "multiple" | "";
  travelTo?: string;
  leaveDate?: string;           // ISO
  transport?: string;           // โดยทาง, e.g. AIRPLANE
  purpose?: string;             // เพื่อไป
  returnDate?: string;          // ISO
  passportCountry?: string;
  passportIssuedAt?: string;
  passportNo: string;
  passportIssueDate?: string;   // ISO
  passportExpiryDate?: string;  // ISO
  visaCategory: "nonimm" | "tourist" | "transit" | "other" | "";
  visaOther?: string;           // written beside "Others"
  visaIssuedAt?: string;
  visaIssueDate?: string;       // ISO
  arrivalDate?: string;         // ISO
  admittedUntil?: string;       // ISO
  phone?: string;               // applicant's phone, written under the photo box on page 2
};

const PAGE_H = 841.92;
const MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
type Run = readonly [page: 0 | 1, x0: number, x1: number, baseline: number];

const TEXT = {
  writtenAt: [0, 406, 547, 149], lastName: [0, 237, 387, 282], firstName: [0, 408, 556, 282],
  middleName: [0, 96, 260, 316.5], nationality: [0, 288, 366, 316.5], age: [0, 381, 416, 316.5],
  placeOfBirth: [0, 271, 423, 350.5], countryOfBirth: [0, 453, 557, 350.5],
  occupation: [0, 92, 228, 385], houseNo: [0, 303, 410, 385], road: [0, 427, 554, 385],
  subDistrict: [0, 115, 249, 419], district: [0, 291, 395, 419], province: [0, 420, 554, 419],
  travelTo: [0, 270, 551, 532], transport: [0, 100, 247, 598.5], purpose: [0, 271, 410, 598.5],
  passportCountry: [0, 101, 209, 706.5], passportIssuedAt: [0, 241, 333, 706.5], passportNo: [0, 355, 438, 706.5],
  visaIssuedAt: [1, 102, 257, 202.5], visaOther: [1, 176, 420, 166],
  phone: [1, 40, 183, 519],    // not a blank on the form: centred under the photo box (62–161 × 379–505)
} as const satisfies Record<string, Run>;
// each date = [day, month, year] runs
const DATES = {
  date: [[0, 329, 368, 193], [0, 387, 475, 193], [0, 489, 547, 193]],
  dateOfBirth: [[0, 471, 557, 316.5], [0, 91, 165, 350.5], [0, 185, 221, 350.5]],
  leaveDate: [[0, 196, 271, 566.5], [0, 291, 445, 566.5], [0, 459, 549, 566.5]],
  returnDate: [[0, 186, 276, 633], [0, 296, 446, 633], [0, 460, 550, 633]],
  passportIssueDate: [[0, 464, 550, 706.5], [0, 91, 206, 740.5], [0, 220, 266, 740.5]],
  passportExpiryDate: [[0, 331, 372, 740.5], [0, 392, 466, 740.5], [0, 480, 553, 740.5]],
  visaIssueDate: [[1, 274, 345, 202.5], [1, 365, 460, 202.5], [1, 482, 553, 202.5]],
  arrivalDate: [[1, 243, 312, 240.5], [1, 332, 448, 240.5], [1, 462, 554, 240.5]],
  admittedUntil: [[1, 205, 257, 277.5], [1, 276, 351, 277.5], [1, 371, 427, 277.5]],
} as const satisfies Record<string, readonly [Run, Run, Run]>;
// centre of each tick box: [page, x, y-from-top]
const TICKS = {
  single: [0, 124.2, 497.5], multiple: [0, 268.9, 497.6],
  nonimm: [1, 124.9, 132.9], tourist: [1, 303.8, 132.4], transit: [1, 448.9, 132], other: [1, 124.9, 167.8],
} as const;

const isIso = (s?: string): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
function age(iso?: string, at?: string): string {
  if (!isIso(iso)) return "";
  const b = new Date(iso + "T00:00:00Z"), n = isIso(at) ? new Date(at + "T00:00:00Z") : new Date();
  let a = n.getUTCFullYear() - b.getUTCFullYear();
  if (n.getUTCMonth() < b.getUTCMonth() || (n.getUTCMonth() === b.getUTCMonth() && n.getUTCDate() < b.getUTCDate())) a--;
  return a >= 0 ? String(a) : "";
}

let cachedTemplate: Uint8Array | null = null;
let cachedFont: Uint8Array | null = null;
const loadTemplate = () => (cachedTemplate ??= new Uint8Array(fs.readFileSync(path.join(process.cwd(), "public", "templates", "tm8.pdf"))));
const loadFont = () => (cachedFont ??= new Uint8Array(fs.readFileSync(path.join(process.cwd(), "public", "fonts", "Sarabun-Regular.ttf"))));

/** Fill the TM.8 template. */
export async function generateTm8Pdf(data: Tm8Data): Promise<Uint8Array> {
  const doc = await PDFDocument.load(loadTemplate());
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  doc.registerFontkit(fontkit);
  const font: PDFFont = await doc.embedFont(loadFont());
  const pages: PDFPage[] = doc.getPages();
  const C = rgb(0.1, 0.2, 0.8);
  const up = (s?: string) => (s ?? "").trim().toUpperCase();

  const put = (run: Run, v: string) => {
    if (!v) return;
    const [p, x0, x1, base] = run;
    const maxW = x1 - x0 - 4;
    let s = 11;
    while (s > 6.5 && font.widthOfTextAtSize(v, s) > maxW) s -= 0.5;
    const w = font.widthOfTextAtSize(v, s);
    pages[p].drawText(v, { x: (x0 + x1) / 2 - w / 2, y: PAGE_H - base, size: s, font, color: C });
  };
  const putDate = (runs: readonly [Run, Run, Run], iso?: string) => {
    if (!isIso(iso)) return;
    const [y, m, d] = iso.split("-").map(Number);
    put(runs[0], String(d)); put(runs[1], MONTHS[m - 1] ?? ""); put(runs[2], String(data.buddhistYear ? y + 543 : y));
  };
  const tick = (t: readonly [0 | 1, number, number]) => {
    const [p, cx, top] = t, cy = PAGE_H - top;
    const opt = { thickness: 1.8, color: C } as const;
    pages[p].drawLine({ start: { x: cx - 6, y: cy - 1 }, end: { x: cx - 1.5, y: cy - 7 }, ...opt });
    pages[p].drawLine({ start: { x: cx - 1.5, y: cy - 7 }, end: { x: cx + 7, y: cy + 8 }, ...opt });
  };

  put(TEXT.writtenAt, up(data.writtenAt));
  put(TEXT.lastName, up(data.lastName)); put(TEXT.firstName, up(data.firstName)); put(TEXT.middleName, up(data.middleName) || "-");
  put(TEXT.nationality, up(data.nationality)); put(TEXT.age, age(data.dateOfBirth, data.date));
  put(TEXT.placeOfBirth, up(data.placeOfBirth)); put(TEXT.countryOfBirth, up(data.countryOfBirth));
  put(TEXT.occupation, up(data.occupation));
  put(TEXT.houseNo, up(data.houseNo)); put(TEXT.road, up(data.road) || (data.houseNo ? "-" : ""));
  put(TEXT.subDistrict, up(data.subDistrict)); put(TEXT.district, up(data.district)); put(TEXT.province, up(data.province));
  put(TEXT.travelTo, up(data.travelTo)); put(TEXT.transport, up(data.transport)); put(TEXT.purpose, up(data.purpose));
  put(TEXT.passportCountry, up(data.passportCountry)); put(TEXT.passportIssuedAt, up(data.passportIssuedAt)); put(TEXT.passportNo, up(data.passportNo));
  put(TEXT.visaIssuedAt, up(data.visaIssuedAt));
  for (const k of Object.keys(DATES) as (keyof typeof DATES)[]) putDate(DATES[k], data[k]);
  if (data.entry) tick(TICKS[data.entry]);
  if (data.visaCategory) tick(TICKS[data.visaCategory]);
  if (data.visaCategory === "other") put(TEXT.visaOther, up(data.visaOther));
  const phone = (data.phone ?? "").trim();
  if (phone) put(TEXT.phone, `TEL. ${phone}`);
  return doc.save();
}
