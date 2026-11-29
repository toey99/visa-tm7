// =============================================================
// ย้ายเล่ม — moving the stamps to a new passport (IT Square, สว.กก.2 บก.ตม.1)
// =============================================================
// Two official one-page forms, picked by what happened to the old passport:
//   lost    "LOST OR STOLEN PASSPORT FORM" (ผนวก ก. หมายเลข ๑) — the old book is gone, so the
//           entry is described from the TDAC: date, how, airport / border, flight, last port
//   cancel  "TRANSFER STAMP TO NEW PASSPORT FORM" — the old book exists but the embassy
//           cancelled it; old and new passport details side by side, and the reason
// Templates: public/templates/lost-passport.pdf (text layer — positions read from it) and
// transfer-stamp.pdf (a scan — positions measured against a 10 pt grid). Only the applicant's
// half is filled; "FOR OFFICIAL ONLY" and the signature are left for the counter.
// Units: PDF points, origin bottom-left; (x, y) is the text baseline.
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, rgb } from "pdf-lib";

export type TransferKind = "lost" | "cancel";
export type TransferData = {
  kind: TransferKind;
  date: string;                 // ISO — the day the form is filed
  writtenAt?: string;           // "BANGKOK"
  title?: string; firstName: string; lastName: string;
  nationality: string;
  dateOfBirth?: string;         // ISO
  // the passport the stamps move to (the one on the card)
  passportNo: string; passportIssuedAt?: string; passportIssueDate?: string; passportExpiryDate?: string;
  // the passport they come from
  oldPassportNo?: string; oldPassportIssuedAt?: string; oldPassportIssueDate?: string; oldPassportExpiryDate?: string;
  reason?: string;              // cancel form: "BECAUSE"
  // lost form: the last entry
  arrivalDate?: string;         // ISO
  arrivedBy?: string;           // AIRPLANE / BUS / TRAIN / BOAT … (free text from the card)
  portOfArrival?: string;       // airport or border
  flightNo?: string;
  lastPort?: string;            // last port before Thailand
  visaType?: string;            // ผ.30 / ผผ.30 / TR / NON-… as on the card
};

const MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
const isIso = (s?: string): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
function parts(iso?: string): { d: string; m: string; y: string } {
  if (!isIso(iso)) return { d: "", m: "", y: "" };
  const [y, m, d] = iso.split("-");
  return { d: String(Number(d)), m: MONTHS[Number(m) - 1] ?? "", y };
}
const longDate = (iso?: string) => { const p = parts(iso); return p.d ? `${p.d} ${p.m} ${p.y}` : ""; };
function age(iso?: string, at?: string): string {
  if (!isIso(iso)) return "";
  const b = new Date(`${iso}T00:00:00Z`), n = isIso(at) ? new Date(`${at}T00:00:00Z`) : new Date();
  let a = n.getUTCFullYear() - b.getUTCFullYear();
  if (n.getUTCMonth() < b.getUTCMonth() || (n.getUTCMonth() === b.getUTCMonth() && n.getUTCDate() < b.getUTCDate())) a--;
  return a >= 0 ? String(a) : "";
}

/** How the person came in, from the card's free text ("AIRPLANE", "BY AIR", "เครื่องบิน", "BUS" …). */
export function entryMode(arrivedBy?: string): "air" | "bus" | "train" | "boat" {
  const s = (arrivedBy ?? "").toLowerCase();
  if (/bus|car|coach|van|รถ(?!ไฟ)/.test(s)) return "bus";
  if (/train|rail|รถไฟ/.test(s)) return "train";
  if (/boat|ship|ferry|เรือ/.test(s)) return "boat";
  return "air";
}
/** Which box of "6. Type of Visa" to tick. Exemption stamps are the day boxes; visas the left column. */
export function visaBox(visaType?: string): "nonImm" | "tourist" | "transit" | "tr15" | "d30" | "d90" | null {
  const s = (visaType ?? "").toUpperCase().replace(/\s+/g, "");
  if (!s) return null;
  if (/TR-?15/.test(s)) return "tr15";
  if (/NON|^B$|^O$|^ED$|^O-?A$/.test(s)) return "nonImm";
  if (/TRANSIT|^TS$/.test(s)) return "transit";
  if (/90/.test(s)) return "d90";
  if (/60|^TR$|TOURIST/.test(s)) return "tourist";
  if (/30|15/.test(s)) return "d30";      // ผ.30 / ผผ.30 and the short exemptions
  return null;
}

const tpl: Record<TransferKind, Uint8Array | null> = { lost: null, cancel: null };
const FILE: Record<TransferKind, string> = { lost: "lost-passport.pdf", cancel: "transfer-stamp.pdf" };
const loadTemplate = (k: TransferKind) => (tpl[k] ??= new Uint8Array(fs.readFileSync(path.join(process.cwd(), "public", "templates", FILE[k]))));
let cachedFont: Uint8Array | null = null;
const loadFont = () => (cachedFont ??= new Uint8Array(fs.readFileSync(path.join(process.cwd(), "public", "fonts", "Sarabun-Regular.ttf"))));

type Pt = { x: number; y: number; w?: number };   // w = room on the dotted line (the text shrinks to fit)
const LOST = {
  name: { x: 200, y: 766.5, w: 318 }, nationality: { x: 162, y: 745, w: 350 }, lostNo: { x: 222, y: 723.5, w: 290 },
  day: { x: 250, y: 702 }, month: { x: 312, y: 702, w: 62 }, year: { x: 392, y: 702 },
  airport: { x: 314, y: 648, w: 78 }, flight: { x: 448, y: 648, w: 62 },
  bus: { x: 316, y: 626.5, w: 190 }, train: { x: 321, y: 604.8, w: 185 }, boat: { x: 320, y: 583.2, w: 186 },
  lastPort: { x: 216, y: 561.5, w: 290 },
  sDay: { x: 352, y: 432 }, sMonth: { x: 412, y: 432, w: 44 }, sYear: { x: 474, y: 432 },
} satisfies Record<string, Pt>;
// tick marks: (x, y) = lower-left of a 10 × 12 pt check drawn inside the printed box
const LOST_TICK = {
  air: { x: 188, y: 644.5 }, bus: { x: 188, y: 624.5 }, train: { x: 188, y: 604.5 }, boat: { x: 188, y: 584 },
  nonImm: { x: 225.5, y: 532 }, tourist: { x: 225.5, y: 512 }, transit: { x: 225.5, y: 494.5 },
  tr15: { x: 439, y: 534 }, d30: { x: 439, y: 513.5 }, d90: { x: 439, y: 493.5 },
} as const;
const CANCEL = {
  writtenAt: { x: 470, y: 715, w: 74 }, day: { x: 292, y: 698 }, month: { x: 408, y: 698, w: 40 }, year: { x: 506, y: 698 },
  name: { x: 186, y: 603, w: 184 }, age: { x: 438, y: 603 },
  nationality: { x: 166, y: 584, w: 250 },
  oldNo: { x: 182, y: 565, w: 160 }, oldPlace: { x: 481, y: 565, w: 64 },
  oldIssue: { x: 176, y: 546, w: 168 }, oldExpiry: { x: 484, y: 546, w: 61 },
  newNo: { x: 208, y: 507.5, w: 286 },
  newPlace: { x: 136, y: 489, w: 134 }, newIssue: { x: 408, y: 489, w: 88 },
  newExpiry: { x: 138, y: 470.5, w: 178 }, because: { x: 411, y: 470.5, w: 134 }, because2: { x: 48, y: 452, w: 496 },
} satisfies Record<string, Pt>;

/** Fill the form for this case and return the one-page PDF. */
export async function generateTransferPdf(data: TransferData): Promise<Uint8Array> {
  const doc = await PDFDocument.load(loadTemplate(data.kind));
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(loadFont());
  const page = doc.getPages()[0];
  const C = rgb(0.1, 0.2, 0.8);
  const S = 10.5;
  const up = (s?: string) => (s ?? "").trim().toUpperCase();
  const draw = (f: Pt, v: string, size = S) => {
    if (!v) return;
    let s = size;
    if (f.w) while (s > 6.5 && font.widthOfTextAtSize(v, s) > f.w) s -= 0.5;
    page.drawText(v, { x: f.x, y: f.y, size: s, font, color: C });
  };
  const tick = (t: { x: number; y: number }) => {
    page.drawLine({ start: { x: t.x, y: t.y + 5 }, end: { x: t.x + 3.5, y: t.y + 1 }, thickness: 1.6, color: C });
    page.drawLine({ start: { x: t.x + 3.5, y: t.y + 1 }, end: { x: t.x + 10, y: t.y + 12 }, thickness: 1.6, color: C });
  };
  const name = [up(data.title), up(data.firstName), up(data.lastName)].filter(Boolean).join(" ");
  const fd = parts(data.date);

  if (data.kind === "lost") {
    draw(LOST.name, name);
    draw(LOST.nationality, up(data.nationality));
    draw(LOST.lostNo, up(data.oldPassportNo));
    const arr = parts(data.arrivalDate);
    draw(LOST.day, arr.d); draw(LOST.month, arr.m); draw(LOST.year, arr.y);
    const mode = entryMode(data.arrivedBy);
    tick(LOST_TICK[mode]);
    const port = up(data.portOfArrival);
    if (mode === "air") { draw(LOST.airport, port); draw(LOST.flight, up(data.flightNo)); }
    else draw(LOST[mode], port);
    draw(LOST.lastPort, up(data.lastPort));
    const box = visaBox(data.visaType);
    if (box) tick(LOST_TICK[box]);
    draw(LOST.sDay, fd.d); draw(LOST.sMonth, fd.m); draw(LOST.sYear, fd.y);
  } else {
    draw(CANCEL.writtenAt, up(data.writtenAt) || "BANGKOK");
    draw(CANCEL.day, fd.d); draw(CANCEL.month, fd.m); draw(CANCEL.year, fd.y);
    draw(CANCEL.name, name); draw(CANCEL.age, age(data.dateOfBirth, data.date));
    draw(CANCEL.nationality, up(data.nationality));
    draw(CANCEL.oldNo, up(data.oldPassportNo)); draw(CANCEL.oldPlace, up(data.oldPassportIssuedAt));
    draw(CANCEL.oldIssue, longDate(data.oldPassportIssueDate)); draw(CANCEL.oldExpiry, longDate(data.oldPassportExpiryDate));
    draw(CANCEL.newNo, up(data.passportNo));
    draw(CANCEL.newPlace, up(data.passportIssuedAt)); draw(CANCEL.newIssue, longDate(data.passportIssueDate));
    draw(CANCEL.newExpiry, longDate(data.passportExpiryDate));
    // the reason starts after "BECAUSE" and runs on along the next dotted line
    const reason = up(data.reason);
    if (reason) {
      const fits = (s: string) => font.widthOfTextAtSize(s, S) <= (CANCEL.because.w ?? 130);
      if (fits(reason)) draw(CANCEL.because, reason);
      else {
        const words = reason.split(/\s+/); let l1 = "";
        while (words.length && fits(`${l1} ${words[0]}`.trim())) l1 = `${l1} ${words.shift()}`.trim();
        if (l1) draw(CANCEL.because, l1);
        draw(CANCEL.because2, words.join(" "));
      }
    }
  }
  return doc.save();
}
