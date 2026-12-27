// =============================================================
// Visa-run fleet
// =============================================================
// The cars that drive customers to the border. Each car gets its own
// seating card (one PNG per car) so the customers know which car to look
// for at the airport. Photos live in public/cars/.

export type Car = {
  id: string;        // stored on the person ("1".."14")
  name: string;      // make/model shown on the card
  plate: string;     // licence plate as printed
  province: string;  // plate province
  color: string;     // colour word for the card (TH / ZH)
  colorZh: string;
  image: string;     // public path
  seats: number;     // max passengers
  accent: string;    // card accent colour
};

export const CARS: Car[] = [
  { id: "1", name: "MG ZS", plate: "ขง 4967", province: "เชียงราย", color: "สีขาว", colorZh: "白色", image: "/cars/mg.jpg", seats: 4, accent: "#2563eb" },
  { id: "2", name: "Nissan March", plate: "กร 2322", province: "เชียงราย", color: "สีขาว", colorZh: "白色", image: "/cars/march.jpg", seats: 4, accent: "#16a34a" },
  { id: "3", name: "Toyota Vios", plate: "กล 1858", province: "เชียงราย", color: "สีเงิน", colorZh: "银色", image: "/cars/vios.jpg", seats: 4, accent: "#7c3aed" },
  { id: "4", name: "Toyota Camry", plate: "ขท 7397", province: "เชียงราย", color: "สีดำ", colorZh: "黑色", image: "/cars/camry.jpg", seats: 4, accent: "#dc2626" },
  { id: "5", name: "Toyota Altis แท็กซี่", plate: "ทข 236", province: "เชียงราย", color: "สีเหลือง-แดง", colorZh: "黄红色(出租车)", image: "/cars/taxi236.jpg", seats: 4, accent: "#d97706" },
  { id: "6", name: "BYD Atto 3", plate: "ก 2896", province: "เชียงราย", color: "สีขาว", colorZh: "白色", image: "/cars/byd2896.jpg", seats: 4, accent: "#0891b2" },
  { id: "7", name: "Toyota Altis แท็กซี่", plate: "ทข 329", province: "เชียงราย", color: "สีเหลือง-น้ำเงิน", colorZh: "黄蓝色(出租车)", image: "/cars/taxi329.jpg", seats: 4, accent: "#4f46e5" },
  { id: "8", name: "MG4 Electric", plate: "อ 9261", province: "กรุงเทพมหานคร", color: "สีขาว ป้ายแดง", colorZh: "白色(红色车牌)", image: "/cars/mg9261.jpg", seats: 4, accent: "#65a30d" },
  { id: "9", name: "Toyota Innova แท็กซี่", plate: "ทข 226", province: "เชียงราย", color: "สีเหลือง-แดง", colorZh: "黄红色(出租车)", image: "/cars/taxi226.jpg", seats: 4, accent: "#be123c" },
  { id: "10", name: "Toyota Altis แท็กซี่", plate: "ทข 285", province: "เชียงราย", color: "สีเหลือง-ฟ้า", colorZh: "黄蓝色(出租车)", image: "/cars/taxi285.jpg", seats: 4, accent: "#2563eb" },
  { id: "11", name: "Isuzu D-Max 4 ประตู", plate: "8784", province: "", color: "สีเทา ป้ายแดง", colorZh: "灰色皮卡(红色车牌)", image: "/cars/dmax8784.jpg", seats: 4, accent: "#0d9488" },
  { id: "12", name: "Jaecoo EV", plate: "ขน 9986", province: "เชียงราย", color: "สีขาว", colorZh: "白色", image: "/cars/jaecoo9986.jpg", seats: 4, accent: "#c026d3" },
  { id: "13", name: "Toyota Prius แท็กซี่", plate: "ทข 304", province: "เชียงราย", color: "สีเหลือง-น้ำเงิน", colorZh: "黄蓝色(出租车)", image: "/cars/taxi304.jpg", seats: 4, accent: "#ea580c" },
  { id: "14", name: "Toyota Fortuner", plate: "งต 9242", province: "สงขลา", color: "สีขาว", colorZh: "白色", image: "/cars/fortuner9242.jpg", seats: 4, accent: "#4f46e5" },
];

export function carById(id: string | undefined): Car | undefined {
  return CARS.find((c) => c.id === id);
}

// A car can do two rounds in one day (drops the first flight's riders back at
// the airport, then picks up the next flight). carTrip "2" on the person marks
// the second round; a car + round is one ride: its own card, its own seat
// count and its own per-head price. "" = no car yet.
export function carKey(f: { car?: unknown; carTrip?: unknown } | undefined | null): string {
  const car = typeof f?.car === "string" ? f.car : "";
  return car && f?.carTrip === "2" ? `${car}#2` : car;
}
export const tripTh = (f: { carTrip?: unknown } | undefined | null) => (f?.carTrip === "2" ? " รอบ 2" : "");

// Time-of-day slot shown on the card ("05 พ.ย. เช้า" / "11月05号早上").
export const RUN_SLOTS: { id: string; th: string; zh: string }[] = [
  { id: "morning", th: "เช้า", zh: "早上" },
  { id: "noon", th: "เที่ยง", zh: "中午" },
  { id: "afternoon", th: "บ่าย", zh: "下午" },
  { id: "evening", th: "เย็น", zh: "傍晚" },
];

// Meeting point after landing (Chiang Rai airport, gate 2) — drawn at the
// bottom of every car card so the customer gets one picture, not two.
export const MEETING_POINT = {
  gate: "2",
  insideImage: "/cars/gate-inside.jpg",
  outsideImage: "/cars/gate-outside.jpg",
};
