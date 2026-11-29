// =============================================================
// ย้ายเล่ม — what the customer has to send, and how the papers are put in order
// =============================================================
// One description for three uses: the chips on the card (which pages have arrived), the message
// asking the customer for them (Thai / Chinese), and the printed cover sheet that lists both
// sets of papers in filing order. The order and the "×2" / "sign" marks follow the office's own
// sorting guide; items still to be confirmed with immigration are marked `confirm`.
import type { DocType } from "@/app/actions/analyzeDoc";

export type TransferCase = "lost" | "cancel";

/** What the customer sends (photos / scans). `kind` is the file kind it is kept under on the card. */
export type AskDoc = { kind: DocType; th: string; zh: string; hint?: string; hintZh?: string };
export function transferDocs(c: TransferCase): AskDoc[] {
  const newBio: AskDoc = { kind: "passport", th: "เล่มใหม่: หน้า Biodata", zh: "新护照：资料页" };
  const newP2: AskDoc = { kind: "newPage2", th: "เล่มใหม่: หน้า 2 (ระบุเลขเล่มเดิม)", zh: "新护照：第2页（备注页，注明旧护照号码）" };
  const selfie: AskDoc = { kind: "selfie", th: "รูปเซลฟี่", zh: "本人自拍照（用于制作白底证件照）" };
  const tm30: AskDoc = { kind: "tm30", th: "TM30 / ที่อยู่ที่พัก", zh: "住址信息 / TM30 住宿申报" };
  return c === "lost"
    ? [
        { kind: "embassy", th: "หนังสือสถานทูต", zh: "中国大使馆证明函", hint: "ระบุว่าออกเล่มใหม่แทนเล่มเดิมที่หาย", hintZh: "注明原护照遗失并已补发新护照" },
        { kind: "police", th: "บันทึกประจำวัน (ใบแจ้งความ)", zh: "警察局报案记录（护照遗失）" },
        newBio, newP2,
        { kind: "tdac", th: "TDAC ขาเข้าครั้งล่าสุด", zh: "最近一次入境的 TDAC 入境卡", hint: "ใช้ดูวันเข้าไทยและ flight", hintZh: "需要入境日期和航班号" },
        selfie, tm30,
      ]
    : [
        { kind: "embassy", th: "หนังสือสถานทูต (ตัวจริง)", zh: "中国大使馆证明函（原件）" },
        newBio, newP2,
        { kind: "oldPassport", th: "เล่มเก่า: หน้า Biodata", zh: "旧护照：资料页" },
        { kind: "oldCancel", th: "เล่มเก่า: หน้า 4–5 ที่ปั๊ม Cancel", zh: "旧护照：第4–5页（盖有注销章 Cancel）" },
        { kind: "stamp", th: "เล่มเก่า: หน้า Entry Stamp ล่าสุด", zh: "旧护照：最近一次入境章那一页" },
        selfie, tm30,
      ];
}

/** The message to send the customer: everything, or only what has not arrived yet. */
export function askMessage(c: TransferCase, lang: "th" | "zh", missingOnly: DocType[] | null, name = ""): string {
  const docs = transferDocs(c).filter((d) => !missingOnly || missingOnly.includes(d.kind));
  const head = lang === "zh"
    ? (missingOnly ? "还需要补发以下资料：" : c === "lost" ? "办理【护照遗失 · 新护照转签】请发送以下资料（拍照要清晰、四角完整）：" : "办理【换新护照 · 转签】请发送以下资料（拍照要清晰、四角完整）：")
    : (missingOnly ? "ยังขาดเอกสารต่อไปนี้ รบกวนส่งเพิ่มค่ะ:" : c === "lost" ? "งานย้ายเล่ม (พาสปอร์ตหาย) รบกวนส่งเอกสารต่อไปนี้ ถ่ายให้ชัด เห็นครบ 4 มุม:" : "งานย้ายเล่ม (เล่มเดิมถูกยกเลิก) รบกวนส่งเอกสารต่อไปนี้ ถ่ายให้ชัด เห็นครบ 4 มุม:");
  const lines = docs.map((d, i) => { const h = lang === "zh" ? d.hintZh : d.hint; return `${i + 1}. ${lang === "zh" ? d.zh : d.th}${h ? (lang === "zh" ? `（${h}）` : ` (${h})`) : ""}`; });
  return [name, head, ...lines].filter(Boolean).join("\n");
}

/** One line of a filing set on the cover sheet. */
export type SetItem = { th: string; sub?: string; book?: "new" | "old"; x2?: boolean; confirm?: boolean };
export type FilingSet = { title: string; items: SetItem[] };
const SIGN = "เซ็นชื่อ";
const newBio: SetItem = { th: "หน้า Biodata", sub: `Passport เล่มใหม่ · ${SIGN}`, book: "new", x2: true };
const newP2: SetItem = { th: "หน้า 2", sub: `ที่ระบุเลข Passport เล่มเดิม · ${SIGN}`, book: "new", x2: true };
const tm30: SetItem = { th: "TM30", sub: `แจ้งที่พักด้วย Passport เล่มใหม่ · ${SIGN}`, x2: true };
const oldBio: SetItem = { th: "หน้า Biodata", sub: `Passport เล่มเก่า · ${SIGN}`, book: "old", x2: true };
const oldEntry: SetItem = { th: "หน้า Entry Stamp ล่าสุด", sub: `Passport เล่มเก่า · ${SIGN}`, book: "old", x2: true };
const EXT_HEAD: SetItem[] = [{ th: "TM7", sub: "หน้า 1 และ 2" }, { th: "STM2" }, { th: "STM9" }, { th: "STM11" }];
const BLANK: SetItem = { th: "กระดาษ A4 เปล่า 1 แผ่น", sub: SIGN };

/** The papers in filing order: set 1 (the transfer itself) and, unless it is a transfer on its own, set 2 (the extension). */
export function filingSets(c: TransferCase, withExtension: boolean): FilingSet[] {
  const one: FilingSet = c === "lost"
    ? { title: "ชุดที่ 1 · แจ้งหาย", items: [
        { th: "แบบฟอร์ม Lost or Stolen Passport", sub: "แบบฟอร์มแจ้งหนังสือเดินทางหาย" },
        { th: "สำเนาใบแจ้งความ", sub: "จากสถานีตำรวจ", x2: true },
        { th: "หนังสือรับรองจากสถานทูต" },
        newBio, { ...newP2, confirm: true }, { ...tm30, confirm: true },
      ] }
    : { title: "ชุดที่ 1 · ย้ายตรา", items: [
        { th: "แบบฟอร์ม Transfer Stamp", sub: "Transfer Stamp to New Passport Form" },
        { th: "หนังสือสถานทูตจีน", sub: "ตัวจริง" },
        newBio, newP2, oldBio,
        { th: "หน้า 4–5 ที่ปั๊ม Cancel", sub: `Passport เล่มเก่า · ${SIGN}`, book: "old" },
        oldEntry, tm30,
      ] };
  if (!withExtension) return [one];
  const two: FilingSet = c === "lost"
    ? { title: "ชุดที่ 2 · ขออยู่ต่อ", items: [...EXT_HEAD, newBio, newP2, BLANK, { th: "สำเนาใบแจ้งความ", sub: "ใช้แทนสำเนาเล่มเก่า", x2: true, confirm: true }, tm30] }
    : { title: "ชุดที่ 2 · ขออยู่ต่อ", items: [...EXT_HEAD, newBio, newP2, BLANK, oldBio, oldEntry, tm30] };
  return [one, two];
}

/** What the card hands to the cover sheet page (kept in localStorage for the new tab, never in the URL). */
export type SheetJob = { case: TransferCase; withExtension: boolean; name: string; cn: string; passportNo: string; oldPassportNo: string; date: string; office: string; agent: string };
export const SHEET_KEY = "tm7-transfer-sheet";
