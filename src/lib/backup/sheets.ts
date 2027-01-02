// The monthly backup workbook: the same four sheets whether the browser builds the file (download)
// or the server does (Google Drive). No server imports here — the page uses this too.
export type Cell = string | number | null;
export type MonthData = { month: string; customers: Cell[][]; boardDays: string[]; ledgerDays: Cell[][]; ledgerLines: Cell[][]; jobs: Cell[][] };
export type Sheet = { name: string; widths: number[]; rows: Cell[][] };

export const backupFileName = (month: string) => `${month} TM7 สำรองข้อมูล.xlsx`;
export const DRIVE_ROOT = "TM7 สำรองข้อมูล";

export function backupSheets(d: MonthData): Sheet[] {
  return [
    { name: "ลูกค้า", widths: [11, 9, 22, 5, 26, 10, 12, 12, 11, 10, 14, 10, 9, 11, 9, 9, 18, 11, 11, 20, 13, 30],
      rows: [["วันที่", "บอร์ด", "สำนักงาน", "ลำดับ", "ชื่อ (นามสกุลก่อน)", "ชื่อจีน", "สัญชาติ", "พาสปอร์ต", "วันเกิด", "เอเจนต์", "เอเจนต์ย่อย", "สถานะ", "ยอดเก็บ", "จ่ายแบบ", "รับจริง", "ฝากเก็บเพิ่ม", "โน้ตฝากเก็บ", "อนุญาตถึง", "วันหมดอายุใหม่", "หมายเหตุพิเศษ", "โทร", "โน้ต"], ...d.customers] },
    { name: "บัญชีรายวัน", widths: [11, 10, 12, 12, 12, 12, 13, 10, 40],
      rows: [["วันที่", "เอเจนต์", "ยกมา", "ค่างาน", "เงินเข้า", "ปรับยอด", "ยกไป", "สถานะ", "หมายเหตุ"], ...d.ledgerDays] },
    { name: "รายการบัญชี", widths: [11, 10, 14, 28, 10, 12, 44, 12],
      rows: [["วันที่", "เอเจนต์", "ประเภท", "รายการ / ชื่อ", "ชื่อจีน", "พาสปอร์ต", "รายละเอียด", "จำนวนเงิน (+เข้า / −ค่างาน)"], ...d.ledgerLines] },
    { name: "วีซ่ายาว", widths: [11, 16, 26, 10, 12, 12, 10, 14, 10, 10, 26, 10, 11, 30],
      rows: [["วันที่", "ประเภท", "ลูกค้า", "ชื่อจีน", "พาสปอร์ต", "สัญชาติ", "เอเจนต์", "สำนักงาน", "ราคาขาย", "ต้นทุน", "โน้ตต้นทุน", "สถานะ", "นัดรับ", "โน้ต"], ...d.jobs] },
  ];
}
