// The document checklists the site offers. One page component (DocChecklist)
// draws any of them; each is saved in its own file checklists/<kind>.json.
import { NONB90_GROUPS, type CheckGroup, type CheckItem } from "./nonb90";
import { NONB1Y_GROUPS } from "./nonb1y";

export type ExpVerdict = { tone: "none" | "ok" | "bad"; blocked: boolean; text: string; msgTh: string; msgZh: string };
export type ChecklistDef = {
  kind: string;
  title: string; sub: string;
  msgTh: string; msgZh: string;        // first line of the copied message
  groups: CheckGroup[]; items: CheckItem[];
  expLabel: string;
  exp: (daysLeft: number | null) => ExpVerdict;
};

const nonb90Exp = (d: number | null): ExpVerdict =>
  d === null ? { tone: "none", blocked: false, text: "ใส่วันที่อนุญาตให้อยู่ เพื่อเช็คว่าเหลือมากกว่า 15 วันหรือไม่ (เงื่อนไขของ ตม.)", msgTh: "", msgZh: "" }
  : d < 0 ? { tone: "bad", blocked: true, text: `อยู่เกินกำหนดแล้ว ${-d} วัน — ยื่นเปลี่ยนวีซ่าประเภทนี้ไม่ได้`, msgTh: `⚠ วันอนุญาตเหลือ ${d} วัน (ต้องเหลือมากกว่า 15 วัน)`, msgZh: `⚠ 停留期只剩 ${d} 天（须超过15天才能递交）` }
  : d <= 15 ? { tone: "bad", blocked: true, text: `เหลือ ${d} วัน — ต้องเหลือมากกว่า 15 วัน ยื่นไม่ได้`, msgTh: `⚠ วันอนุญาตเหลือ ${d} วัน (ต้องเหลือมากกว่า 15 วัน)`, msgZh: `⚠ 停留期只剩 ${d} 天（须超过15天才能递交）` }
  : { tone: "ok", blocked: false, text: `เหลือ ${d} วัน — ยื่นได้ · ต้องยื่นก่อนเหลือ 15 วัน (อีก ${d - 15} วัน)`, msgTh: `วันอนุญาตเหลือ ${d} วัน`, msgZh: `停留期剩余 ${d} 天` };

// An extension is filed before the current permission runs out; nothing on the form sets a minimum.
const nonb1yExp = (d: number | null): ExpVerdict =>
  d === null ? { tone: "none", blocked: false, text: "ใส่วันที่อนุญาตให้อยู่ถึง เพื่อดูว่าเหลืออีกกี่วันก่อนหมด", msgTh: "", msgZh: "" }
  : d < 0 ? { tone: "bad", blocked: false, text: `วันอนุญาตหมดไปแล้ว ${-d} วัน (overstay)`, msgTh: `⚠ วันอนุญาตหมดไปแล้ว ${-d} วัน`, msgZh: `⚠ 停留期已过期 ${-d} 天` }
  : d <= 7 ? { tone: "bad", blocked: false, text: `เหลือ ${d} วันก่อนวันอนุญาตหมด — ต้องรีบยื่น`, msgTh: `⚠ วันอนุญาตเหลือ ${d} วัน`, msgZh: `⚠ 停留期只剩 ${d} 天` }
  : { tone: "ok", blocked: false, text: `เหลือ ${d} วันก่อนวันอนุญาตหมด`, msgTh: `วันอนุญาตเหลือ ${d} วัน`, msgZh: `停留期剩余 ${d} 天` };

const flat = (g: CheckGroup[]) => g.flatMap((x) => x.items);
export const CHECKLISTS: Record<string, ChecklistDef> = {
  nonb90: {
    kind: "nonb90", title: "✅ ตรวจเอกสารเปลี่ยนวีซ่าเป็น Non-B 90 วัน", sub: "ตามรายการของ ตม. (ทำงานในบริษัท / หจก. รหัส B) · 转换 NON-B 签证 90天 文件核对",
    msgTh: "ตรวจเอกสารเปลี่ยนวีซ่า Non-B 90 วัน", msgZh: "【转换 NON-B 签证 90天】文件核对",
    groups: NONB90_GROUPS, items: flat(NONB90_GROUPS), expLabel: "อนุญาตให้อยู่ถึงวันที่ (ตราประทับล่าสุด)", exp: nonb90Exp,
  },
  nonb1y: {
    kind: "nonb1y", title: "✅ ตรวจเอกสารขออยู่ต่อ วีซ่า Non-B 1 ปี", sub: "ตามรายการของ ตม. กรณีเพื่อการธุรกิจ (ปีแรก / ปีถัดไป) · NON-B 签证延期1年 文件核对",
    msgTh: "ตรวจเอกสารขออยู่ต่อ วีซ่า Non-B 1 ปี", msgZh: "【NON-B 签证延期1年】文件核对",
    groups: NONB1Y_GROUPS, items: flat(NONB1Y_GROUPS), expLabel: "อนุญาตให้อยู่ถึงวันที่ (วีซ่า / ตราต่ออายุล่าสุด)", exp: nonb1yExp,
  },
};
