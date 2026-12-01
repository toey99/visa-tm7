// =============================================================
// Immigration offices served by tm7.toyka.net
// =============================================================
// One entry per office: which TM.7 generator produces its packet, what
// is printed in the form-location box, the folder label the user keeps
// on disk, and the colour of the daily one-page summary (each office
// gets its own so the right sheet is recognisable at a glance).

export const OFFICES = {
  BANGKOK: {
    label: "กรุงเทพ (IT Square)",
    short: "IT",
    formLocation: "BANGKOK",
    generator: "bangkok",
    summaryTitle: "IT SQUARE ชั้น 3",
    emoji: "🏙️",
    subtitle: "IT Square ชั้น 3 · แจ้งวัฒนะ",
    summaryBg: "linear-gradient(135deg,#fce7f3,#fff5fa 40%,#fbcfe8)",
    summaryAccent: "#ec4899",
    pages: "TM.7 5 หน้า + TM30",
  },
  TR_BANGKOK: {
    label: "TR ศูนย์ราชการ (ตึก B)",
    short: "TR",
    formLocation: "BANGKOK",
    generator: "bangkok",          // same form as IT Square, printed as a tourist visa
    summaryTitle: "TR ศูนย์ราชการ ตึก B",
    emoji: "🎫",
    subtitle: "Tourist Visa (TR) · ศูนย์ราชการแจ้งวัฒนะ อาคาร B",
    summaryBg: "linear-gradient(135deg,#fef9c3,#fffdf0 40%,#fde68a)",
    summaryAccent: "#eab308",
    pages: "TM.7 5 หน้า + e-Visa 1 ใบ + TM30",
  },
  NONTHABURI: {
    label: "นนทบุรี",
    short: "NON",
    formLocation: "NONTHABURI",
    generator: "nonthaburi",
    summaryTitle: "ตม.นนทบุรี",
    emoji: "🏛️",
    subtitle: "ตม.จังหวัดนนทบุรี",
    summaryBg: "linear-gradient(135deg,#dbeafe,#f0f7ff 40%,#c7dcff)",
    summaryAccent: "#3b82f6",
    pages: "TM.7 5 หน้า (นนท์) + TM30",
  },
  RAYONG: {
    label: "ระยอง",
    short: "RAY",
    formLocation: "RAYONG",
    generator: "rayong",
    summaryTitle: "ตม.ระยอง",
    emoji: "🌊",
    subtitle: "ตม.จังหวัดระยอง",
    summaryBg: "linear-gradient(135deg,#d1fae5,#f0fdf7 40%,#bbf2d6)",
    summaryAccent: "#10b981",
    pages: "TM.7 2 หน้า + STM.2 + TM30",
  },
  CHIANG_SAEN: {
    label: "เชียงแสน",
    short: "CSN",
    formLocation: "CHIANG SAEN",
    generator: "rayong",
    summaryTitle: "ตม.เชียงแสน",
    emoji: "⛰️",
    subtitle: "ด่าน ตม.เชียงแสน",
    summaryBg: "linear-gradient(135deg,#ffe8d6,#fff7f0 40%,#ffd9b3)",
    summaryAccent: "#f97316",   // bright orange — the visa-run board lives here
    pages: "TM.7 2 หน้า + STM.2 + STM.9 + TM30",
  },
  VFS_BANGKOK: {
    label: "VFS ศูนย์ราชการ (ตึก B)",
    short: "VFS",
    formLocation: "BANGKOK",
    generator: "none",
    summaryTitle: "VFS ศูนย์ราชการ ตึก B",
    emoji: "🏢",
    subtitle: "VFS Global · ศูนย์ราชการแจ้งวัฒนะ อาคาร B",
    summaryBg: "linear-gradient(135deg,#f3e8ff,#faf5ff 40%,#e4ccff)",
    summaryAccent: "#a855f7",
    pages: "ไม่ต้องทำ TM.7 (ยื่นผ่าน VFS)",
  },
  VFS_PATTAYA: {
    label: "VFS พัทยา",
    short: "VFSPTY",
    formLocation: "PATTAYA",
    generator: "none",
    summaryTitle: "VFS พัทยา",
    emoji: "🏖️",
    subtitle: "VFS Global · พัทยา",
    summaryBg: "linear-gradient(135deg,#ccfbf1,#f0fdfa 40%,#a7f3eb)",
    summaryAccent: "#14b8a6",
    pages: "ไม่ต้องทำ TM.7 (ยื่นผ่าน VFS)",
  },
} as const;

export type OfficeId = keyof typeof OFFICES;
export const OFFICE_IDS = Object.keys(OFFICES) as OfficeId[];
export const DEFAULT_OFFICE: OfficeId = "BANGKOK";

// Boards whose customers all hold one kind of visa: the type printed on their TM.7.
export const OFFICE_VISA_TYPE: Partial<Record<OfficeId, string>> = { TR_BANGKOK: "TOURIST VISA (TR60)" };
// Boards whose packet carries the customer's e-Visa (one sheet) between the TM.7 and the TM.30.
export const needsEvisa = (o: OfficeId) => o === "TR_BANGKOK";

export function isOfficeId(v: unknown): v is OfficeId {
  return typeof v === "string" && Object.hasOwn(OFFICES, v);
}
