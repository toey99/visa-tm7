// =============================================================
// Who can get a 30-day extension where (as told by the offices, 29/11/2026)
// =============================================================
// The board reads these to warn while a case is being prepared. The same
// rules, Thai + Chinese, are the picture at /rules/extension-rules.png
// (public — it is what we send to agents).
//
//  IT Square    no limit, no passport check · not: India (case), China/Xinjiang
//  Nonthaburi   no limit, no passport check · takes India + Xinjiang · not: Vietnam
//  Rayong, Chonburi (= VFS Pattaya)  not when ผผ.60 / ผผ.30 were already extended twice this year (any office)
//  Chiang Saen  run + extension: ผผ.30 never extended, or ผผ.60 · ผผ.30 extended once → run only
//  Everywhere   blacklist or other records → the officer decides
import type { OfficeId } from "@/lib/offices";

export const RULES_IMAGE = "/rules/extension-rules.png";
export const RULES_UPDATED = "29/11/2026";

export type OfficeWarning = { level: "stop" | "check"; text: string };
type RuleFields = { nationality?: string; placeOfBirth?: string; passportIssuedAt?: string; visaType?: string; run?: string };

const up = (s?: string) => (s ?? "").toUpperCase();
export const isIndian = (f: RuleFields) => /INDIA/.test(up(f.nationality));
export const isVietnamese = (f: RuleFields) => /VIET/.test(up(f.nationality));
/** Chinese passport born in, or issued in, Xinjiang. */
export const isXinjiang = (f: RuleFields) => /CHIN|中国/.test(up(f.nationality) || "CHIN") && /XIN\s*JIANG|SINKIANG|新疆/.test(`${up(f.placeOfBirth)} ${up(f.passportIssuedAt)}`);
/** Visa exemption (ผผ.30 / ผผ.60) — or not filled in yet, which is the usual case. */
const exempt = (f: RuleFields) => !f.visaType || /ผผ|EXEMPT|^\s*(30|60)\b/.test(up(f.visaType));

export function officeWarnings(office: OfficeId, f: RuleFields, opts: { isRun: boolean; year: string }): OfficeWarning[] {
  const out: OfficeWarning[] = [];
  if (opts.isRun) {
    if (f.run === "RUN30" && exempt(f)) out.push({ level: "check", text: "เช็กพาส: ผผ.30 เคยต่อแล้ว 1 ครั้ง (ที่ไหนก็ตาม) → วนได้อย่างเดียว ไม่ต่อ 30 วัน" });
    return out;
  }
  if (office === "BANGKOK") {
    if (isXinjiang(f)) out.push({ level: "stop", text: "พาสจีนซินเจียง (เกิด/ออกเล่มที่ Xinjiang) ต่อที่ IT ไม่ได้ → ย้ายไป VFS กรุงเทพ หรือ นนทบุรี" });
    if (isIndian(f)) out.push({ level: "stop", text: "พาสอินเดีย เข้าเคสที่ IT ไม่ได้ → ย้ายไปนนทบุรี (ถ้าจะต่อที่ IT ลูกค้าต้องต่อแถวเอง + แสดงตั๋วขากลับ)" });
  }
  if (office === "NONTHABURI" && isVietnamese(f)) out.push({ level: "stop", text: "พาสเวียดนาม ต่อที่นนทบุรีไม่ได้" });
  // Chonburi is VFS Pattaya on our boards — same rule as Rayong
  if ((office === "RAYONG" || office === "VFS_PATTAYA") && exempt(f)) out.push({ level: "check", text: `เช็กพาส: ปี ${opts.year} ต่อ ผผ.60 / ผผ.30 ครบ 2 ครั้งแล้ว (ด่านไหนก็ตาม) → ต่อที่${office === "RAYONG" ? "ระยอง" : "ชลบุรี (VFS พัทยา)"}ไม่ได้` });
  return out;
}
