"use client";

// =============================================================
// DayBoard — the daily board behind /today (30-day extensions) and
// /visarun (visa runs by car). Same intake, photos, summary and
// bookkeeping; the mode switches the server namespace, the defaults,
// the per-person fields (run type / car / flight) and the car cards.
// =============================================================
// Drop every image the agents sent for the day; each is classified and
// read by Gemini, grouped into people (a passport starts a new person,
// the stamp / selfie / TM.30 that follow belong to that person), and the
// day can then be turned into TM.7 packets, the TM.30 upload Excel and a
// folder tree zip — all from one screen. State lives in IndexedDB.

import { forwardRef, useCallback, useEffect, useRef, useState } from "react";
import { analyzeDoc, type AnalyzedDoc } from "@/app/actions/analyzeDoc";
import { analyzeTm30 } from "@/app/actions/analyzeTm30";
import { compressPdf } from "@/lib/compressPdf";
import type { Tm7FormData } from "@/lib/tm7-generator";
import {
  DEFAULT_META, DEFAULT_META_RUN, EMPTY_FIELDS, ddmmyyyyToIso, extensionExpiry, fmtDdmmyyyy, parseDdmmyyyy, runExpiry, loadHolidays, newId, overstayInfo, saveHolidays,
  personFolderName, todayDdmmyyyy,
  type DayMeta, type DocFile, type DocType, type Person, type PersonFields,
} from "@/lib/today/types";
import { daysStore, runStore, type PersonRef } from "@/lib/today/store";
import RecoverPanel from "@/components/RecoverPanel";
import RunPlanner from "@/components/RunPlanner";
import { baseOf, extraOf, groupColor, groupExtra, groupTotal, payGroups, unpaidOf, type PayGroup } from "@/lib/today/groups";
import { Crown, SnowmanMark, TransferMark, isSpecialCare } from "@/lib/summary/crown";
import { askMessage, transferDocs } from "@/lib/transfer/checklist";
import { officeWarnings, RULES_IMAGE } from "@/lib/rules/extension";
import { runAgentTheme } from "@/lib/summary/agentTheme";
import { CARS, RUN_SLOTS, carById, carKey, tripTh } from "@/lib/visarun/cars";
import CarCard, { carCardLang, type CarCardLang } from "@/components/CarCard";
import CollectCard from "@/components/CollectCard";
import RunDaySheet from "@/components/RunDaySheet";
import RunCostSheet, { type RunCostRow } from "@/components/RunCostSheet";
import type { Pricing } from "@/lib/stats/pricing";
import Tm30BotPanel from "@/components/Tm30BotPanel";
import { FestiveStrip } from "@/components/Festive";
import { stackCoverHtml } from "@/lib/today/stackCover";
import VfsPending from "@/components/VfsPending";
import { collectSheetHtml, type CollectLine } from "@/lib/today/collectSheet";
import { seenKey, seenLabel, useSeenBefore, type Seen } from "@/lib/history/client";
import { DIRECT_CUSTOMER, MAIN_AGENTS } from "@/lib/today/agents";
import ExpiryReport, { thDate, zhDate, type ReportRow } from "@/components/ExpiryReport";
import { OFFICES, OFFICE_IDS, OFFICE_VISA_TYPE, isOfficeId, needsEvisa, type OfficeId } from "@/lib/offices";
import {
  billUrl, buildAgentExcel, buildCollectImage, buildDayZip, buildTm30Excel, captureNode, downloadBlob, type RunSheetRow, downscaleImage, mergePdfs, plusDaysDdmmyyyy,
  jpegPreview,
 chatJpeg } from "@/lib/today/clientTools";
import {
  DEFAULT_CROP, buildPhotoSheetPdf, cropPassportPhoto, drawCrop, findHeadByBackground, loadImage, renderPhoto,
  type Crop, type HeadBox,
} from "@/lib/today/photoTools";

// ---------- photo prompts (editable in the settings panel, kept in localStorage) ----------
const PROMPT_SELFIE_DEFAULT =
  "ปรับแสงภาพเดิม ให้เหมือนเป็นภาพถ่ายออกจากสตูดิโอ พื้นหลังสีขาว ด้วยกล้องคุณภาพสูง ภาพคนเดิมนะ ปรับภาพหน้าตรงเหมือนถ่ายรูปไปสมัครงาน ใส่เสื้อผ้าตัวเดิม แต่เพิ่มสัดส่วนของเสื้อผ้าให้มากขึ้นด้วยนะ สุภาพสีเดิม จัดเสื้อให้เรียบร้อยเหมือนรูปติดบัตร ลบกระเป๋าสะพาย สายกระเป๋า หมวก หูฟัง แว่นกันแดด และสิ่งของอื่นออกให้หมด เหลือแต่เสื้อ มุมกล้องหน้าตรง มองกล้อง ห้ามเห็นฟัน พื้นหลังสีขาวล้วนเรียบ ไม่มีเงา ไม่มีลวดลาย ภาพแนวตั้ง ครึ่งตัวบน เห็นหัวถึงไหล่ ตัวอยู่กลางภาพ";
const PROMPT_PASSPORT_DEFAULT =
  "แก้ไขรูปภาพ หน้าคนเดิม ขอทรงผม พื้นหลังขาว หน้าตรง นำรูปไปทำวีซ่า ห้ามเห็นฟัน ไม่ใส่แว่นตา ขอเพิ่มสัดส่วนให้มีเสื้อผ้าเยอะขึ้นด้วยนะ {เสื้อผ้า} พื้นหลังสีขาวล้วนเรียบ ไม่มีเงา ภาพแนวตั้ง ครึ่งตัวบน เห็นหัวถึงไหล่ ตัวอยู่กลางภาพ คมชัดเหมือนถ่ายในสตูดิโอ";
const CLOTHES_DEFAULT = "เสื้อยืดคอโปโลสีกรมท่า\nเสื้อยืดคอกลมสีดำ\nเสื้อยืดคอกลมสีขาว\nเสื้อเชิ้ตคอปกสีดำ\nเสื้อเชิ้ตคอปกสีขาว\nเสื้อยืดคอโปโลสีเทาเข้ม";

type PhotoSettings = { provider: "openai" | "gemini"; model: string; promptSelfie: string; promptPassport: string; clothes: string };
const PHOTO_SETTINGS_DEFAULT: PhotoSettings = { provider: "openai", model: "gpt-image-1.5", promptSelfie: PROMPT_SELFIE_DEFAULT, promptPassport: PROMPT_PASSPORT_DEFAULT, clothes: CLOTHES_DEFAULT };
function loadPhotoSettings(): PhotoSettings {
  try { return { ...PHOTO_SETTINGS_DEFAULT, ...JSON.parse(localStorage.getItem("today-photo-settings") || "{}") }; } catch { return { ...PHOTO_SETTINGS_DEFAULT }; }
}

const MAX_PDF_BYTES = 4 * 1024 * 1024;
const CONCURRENCY = 3;

export type BoardMode = "ext" | "run";

export default function DayBoard({ mode }: { mode: BoardMode }) {
  const isRun = mode === "run";
  const store = isRun ? runStore : daysStore;
  const DEFAULTS = isRun ? DEFAULT_META_RUN : DEFAULT_META;
  const { loadDay, flush, savePerson, deletePerson, saveMeta, listDays, movePersonToDay, movePersonToOffice, isLoading, isSaving, lastError: storeError, lastSavedAt, loadProgress } = store;
  const clearDayRemote = store.clearDay;
  const dayKey = isRun ? "tm7-open-day-run" : "tm7-open-day";
  const officeKey = dayKey + "-office";
  // the office is part of the board's address (date + office), not just a label on the day
  const officeRef = useRef<OfficeId>(DEFAULTS.office);
  const [people, setPeople] = useState<Person[]>([]);
  const [meta, setMeta] = useState<DayMeta>({ ...DEFAULTS });
  // 🔁 returning customers: earlier visits on record for the passports on this board
  const seenMap = useSeenBefore(people.map((p) => p.fields.passportNo), /^\d{2}\/\d{2}\/\d{4}$/.test(meta.date) ? `${meta.date.slice(6)}-${meta.date.slice(3, 5)}-${meta.date.slice(0, 2)}` : "");
  const [loaded, setLoaded] = useState(false);
  // names shown while the day's pictures are still downloading (read-only; the real cards replace it)
  const [preview, setPreview] = useState<{ id: string; order: number; name: string; cn: string; sub: string; arrived: boolean }[]>([]);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [photoSettings, setPhotoSettings] = useState<PhotoSettings>(PHOTO_SETTINGS_DEFAULT);
  const [showSettings, setShowSettings] = useState(false);
  const [showRecover, setShowRecover] = useState(false);
  const [holidays, setHolidays] = useState<string[]>([]);
  const [days, setDays] = useState<{ date: string; files: number }[]>([]);
  const [saveState, setSaveState] = useState("");
  const [summaryBlob, setSummaryBlob] = useState<Blob | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const peopleRef = useRef<Person[]>([]);
  useEffect(() => { peopleRef.current = people; }, [people]);

  // ---------- load / persist ----------
  const openDay = useCallback(async (date: string, office?: OfficeId) => {
    const off = office ?? officeRef.current;
    officeRef.current = off;
    setLoaded(false);
    setStatus(`กำลังโหลดข้อมูลวัน ${date} · ${OFFICES[off].label}…`);
    setPeople([]);
    setPreview([]);
    const { people: p, meta: m, stale } = await loadDay(date, off, (refs) => setPreview(
      refs.filter((r) => !r.cancelled && !r.movedTo).sort((a, b) => a.order - b.order).map((r) => ({
        id: r.id, order: r.order, arrived: !!r.arrived,
        name: [r.fields?.lastName, r.fields?.firstName].filter(Boolean).join(" ") || "(ยังไม่มีชื่อ)", cn: r.fields?.chineseName ?? "",
        sub: [r.fields?.passportNo, r.fields?.agent, r.fields?.pay === "collect" && r.fields?.amount ? `เก็บ ${r.fields.amount}` : ""].filter(Boolean).join(" · "),
      }))));
    if (stale) return; // user switched to another day meanwhile
    setPreview([]);
    setPeople(p);
    // the office we navigated to always wins over whatever the saved meta says
    const merged = { ...DEFAULTS, ...(m ?? {}), date, office: off };
    if (!m || m.office !== off) { merged.jobType = OFFICES[off].short; merged.formLocation = OFFICES[off].formLocation; }
    setMeta(merged);
    setLoaded(true);
    setStatus(storeError() ? "โหลดจากเซิร์ฟเวอร์ไม่สำเร็จ: " + storeError() : "");
    try { sessionStorage.setItem(dayKey, date); sessionStorage.setItem(officeKey, off); } catch {}
    listDays().then(setDays);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    let initial = todayDdmmyyyy();
    let office: OfficeId = DEFAULTS.office;
    try {
      initial = sessionStorage.getItem(dayKey) || initial;
      const o = sessionStorage.getItem(officeKey);
      if (o && isOfficeId(o)) office = o;
    } catch {}
    void openDay(initial, office);
    setPhotoSettings(loadPhotoSettings());
    setHolidays(loadHolidays());
    const t = window.setInterval(() => setSaveState(isLoading() ? `กำลังโหลด… ${loadProgress()}` : isSaving() ? "กำลังบันทึก…" : storeError() ? storeError() : lastSavedAt() ? `บันทึกแล้ว ${new Date(lastSavedAt()).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })}` : ""), 1000);
    const onLeave = () => { void flush(); };
    window.addEventListener("beforeunload", onLeave);
    // pull in what the other device saved (new people, ticks, removals): on
    // every return to the tab, and every 3 min while it stays open — a cheap
    // manifest read each time, records only for what changed
    const applySync = (res: { people: Person[]; meta: DayMeta | null } | null) => {
      if (!res) return;
      setPeople(res.people);
      // day settings changed on the other device (extension days, flight, …) — keep our date/office
      if (res.meta) setMeta((prev) => ({ ...prev, ...res.meta, date: prev.date, office: prev.office }));
    };
    const sync = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      store.refreshFromServer().then(applySync).catch(() => {});
    }, 180_000);
    // leaving the tab (iPhone: switching apps) → push pending edits right away; coming back → pull theirs
    const onVis = () => {
      if (document.visibilityState === "hidden") { void flush(); return; }
      store.refreshFromServer().then(applySync).catch(() => {});
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onLeave);
    // the store tells us when a save came back merged with the other device's changes
    const unsub = store.subscribe(applySync);
    return () => { unsub(); window.clearInterval(t); window.clearInterval(sync); window.removeEventListener("beforeunload", onLeave); window.removeEventListener("pagehide", onLeave); document.removeEventListener("visibilitychange", onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openDay]);

  // shown in place of the cards until every file of the day is here
  const loadingPreview = !preview.length ? <div className="py-10 text-center text-slate-500">กำลังโหลด…</div> : (
    <div className="mb-3 rounded-2xl border border-sky-200 bg-sky-50/60 p-3">
      <p className="text-sm font-semibold text-sky-800">⏳ กำลังโหลดรูปและเอกสาร {saveState.replace("กำลังโหลด… ", "")} — รายชื่อ {preview.length} คน ดูได้ก่อน แก้ไขได้เมื่อโหลดครบ</p>
      <ol className="mt-2 grid gap-1 sm:grid-cols-2">
        {preview.map((x) => (
          <li key={x.id} className="flex items-center gap-2 rounded-lg bg-white px-2 py-1.5 text-sm">
            <span className="inline-flex h-6 w-6 flex-none items-center justify-center rounded-full bg-sky-200 text-xs font-bold text-sky-900">{x.order}</span>
            <span className="min-w-0 flex-1"><span className="font-mono font-semibold">{x.name}</span> {x.cn}<span className="block truncate text-xs text-slate-500">{x.sub}</span></span>
            {x.arrived && <span className="flex-none text-emerald-600">✅</span>}
          </li>
        ))}
      </ol>
    </div>
  );

  function updatePhotoSettings(patch: Partial<PhotoSettings>) {
    setPhotoSettings((prev) => {
      const next = { ...prev, ...patch };
      try { localStorage.setItem("today-photo-settings", JSON.stringify(next)); } catch {}
      return next;
    });
  }

  // Switching boards while OCR / photo jobs are still running would file their
  // results under the new board, so navigation waits for them. A failed save is
  // confirmed before the unsaved edits are dropped by the load.
  function canLeaveBoard(): boolean {
    if (working) { setError("รอให้งานที่กำลังทำ (อ่านเอกสาร/ทำรูป) เสร็จก่อน แล้วค่อยเปลี่ยนวันหรือหน้างาน"); return false; }
    return true;
  }
  async function leaveBoard(then: () => void) {
    await flush();
    if (storeError() && !window.confirm(`บันทึกหน้านี้ไม่สำเร็จ (${storeError()})\nถ้าเปลี่ยนตอนนี้ การแก้ไขล่าสุดจะหาย — ไปต่อไหม?`)) return;
    then();
  }
  function commitDate(v: string) {
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(v)) return;
    if (v !== metaRefDate.current && canLeaveBoard()) { void leaveBoard(() => openDay(v)); }
  }
  const metaRefDate = useRef("");
  useEffect(() => { if (loaded) metaRefDate.current = meta.date; }, [meta.date, loaded]);
  const calendarRef = useRef<HTMLInputElement>(null);
  function openCalendar() {
    const el = calendarRef.current;
    if (!el) return;
    const withPicker = el as HTMLInputElement & { showPicker?: () => void };
    try { withPicker.showPicker ? withPicker.showPicker() : el.click(); } catch { el.click(); }
  }
  // DD/MM/YYYY <-> YYYY-MM-DD for the native date picker
  const toIso = (d: string) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d) ? `${d.slice(6, 10)}-${d.slice(3, 5)}-${d.slice(0, 2)}` : "");
  const fromIso = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : "");
  function shiftDay(delta: number) {
    const [dd, mm, yy] = metaRefDate.current.split("/").map(Number);
    const d = new Date(yy, mm - 1, dd);
    d.setDate(d.getDate() + delta);
    commitDate(`${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`);
  }

  function changeOffice(office: OfficeId) {
    if (office === officeRef.current || !canLeaveBoard()) return;
    // each office is its own board for the day: save this one, then open the other
    void leaveBoard(() => openDay(metaRefDate.current || meta.date, office));
  }

  function updateMeta(patch: Partial<DayMeta>) {
    setMeta((prev) => {
      const next = { ...prev, ...patch };
      saveMeta(next);
      return next;
    });
  }

  const upsertPerson = useCallback((p: Person) => {
    setPeople((prev) => {
      const i = prev.findIndex((x) => x.id === p.id);
      const next = i >= 0 ? prev.map((x) => (x.id === p.id ? p : x)) : [...prev, p];
      next.sort((a, b) => a.order - b.order);
      return next;
    });
    savePerson(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  function patchPerson(id: string, fn: (p: Person) => Person) {
    const cur = peopleRef.current.find((x) => x.id === id);
    if (!cur) return;
    upsertPerson(fn(cur));
  }

  function removePerson(id: string) {
    setPeople((prev) => prev.filter((x) => x.id !== id));
    deletePerson(id);
  }

  const active = people.filter((p) => !p.cancelled && !p.movedTo);

  async function moveDay(p: Person) {
    const [dd, mm, yy] = meta.date.split("/").map(Number);
    const d = new Date(yy, mm - 1, dd); d.setDate(d.getDate() + 1);
    const def = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
    const target = window.prompt(`ย้าย ${personFolderName(p)} ไปวันที่ (DD/MM/YYYY)`, def);
    if (!target || !/^\d{2}\/\d{2}\/\d{4}$/.test(target) || target === meta.date) return;
    setWorking(true); setStatus(`กำลังย้ายไปวัน ${target}…`);
    try {
      await movePersonToDay(p, target);
      setPeople((prev) => prev.map((x) => (x.id === p.id ? { ...x, movedTo: target, arrived: false } : x)));
      setStatus(`ย้าย ${personFolderName(p)} ไปวัน ${target} แล้ว`);
      listDays().then(setDays);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setStatus(""); }
    finally { setWorking(false); }
  }
  async function moveOffice(p: Person, office: OfficeId) {
    if (office === meta.office) return;
    if (!window.confirm(`ย้าย ${personFolderName(p)} ไปหน้างาน ${OFFICES[office].label} (วัน ${meta.date})?\nTM7 PDF เดิมจะถูกทิ้ง ต้องกดทำใหม่ที่หน้างานใหม่`)) return;
    setWorking(true); setStatus(`กำลังย้ายไป ${OFFICES[office].label}…`);
    try {
      await movePersonToOffice(p, office);
      setPeople((prev) => prev.filter((x) => x.id !== p.id));
      setStatus(`ย้าย ${personFolderName(p)} ไป ${OFFICES[office].label} แล้ว`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setStatus(""); }
    finally { setWorking(false); }
  }
  function openOverstayCalc(p: Person) {
    const f = p.fields;
    const q = new URLSearchParams();
    if (f.admittedUntil) q.set("until", f.admittedUntil);
    else if (f.arrivalDate) {
      q.set("entry", f.arrivalDate);
      const v = (f.visaType || "").toUpperCase();
      q.set("type", /VOA|ON ARRIVAL/.test(v) ? "15" : /\bTR\b|TOURIST/.test(v) ? "60t" : /NON/.test(v) ? "90" : /30/.test(v) ? "30" : "60");
    }
    if (meta.extensionDays) q.set("ext", meta.extensionDays);
    q.set("name", [f.lastName, f.firstName].filter(Boolean).join(" "));
    if (f.chineseName) q.set("zh", f.chineseName);
    q.set("check", meta.date);
    window.open(`/tools/overstay.html?${q.toString()}`, "_blank");
  }
  function toggleArrived(p: Person) {
    patchPerson(p.id, (x) => ({ ...x, arrived: !x.arrived }));
  }
  function toggleCancelled(p: Person) {
    patchPerson(p.id, (x) => ({ ...x, cancelled: !x.cancelled }));
  }

  // New person defaults: on the extension board everyone starts ticked for the
  // evening expiry report (untick the few who shouldn't be in it); on the
  // visa-run board the factory group is ticked by hand / by agent.
  function freshFields(): PersonFields {
    const visa = !isRun ? OFFICE_VISA_TYPE[meta.office] : undefined;   // e.g. the TR board: everyone is a tourist visa
    return { ...EMPTY_FIELDS, report: !isRun, ...(visa ? { visaType: visa } : {}) };
  }

  function nextOrder(): number {
    return peopleRef.current.reduce((m, p) => Math.max(m, p.order), 0) + 1;
  }

  function addEmptyPerson(): Person {
    const p: Person = { id: newId(), order: nextOrder(), fields: freshFields(), files: [], createdAt: Date.now() };
    upsertPerson(p);
    return p;
  }

  // ---------- intake ----------
  async function handleFiles(fileList: FileList | File[]) {
    const files = [...fileList]
      .filter((f) => f.type.startsWith("image/") || /\.pdf$/i.test(f.name) || f.type === "application/pdf")
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!files.length) return;
    setError("");
    setWorking(true);

    // 1) downscale + register every file first (so the user sees them immediately)
    type Pending = { doc: DocFile; file: File; result?: AnalyzedDoc; address?: Partial<PersonFields>; tm30Who?: { firstName: string; lastName: string; passportNo: string } };
    const pending: Pending[] = [];
    for (const f of files) {
      const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
      let blob: Blob = f;
      if (isPdf) {
        if (f.size > MAX_PDF_BYTES) {
          try { blob = await compressPdf(f); } catch { blob = f; }
        }
      } else {
        blob = await downscaleImage(f);
      }
      // Copy the bytes into a plain Blob: a File stored in IndexedDB keeps
      // pointing at the file on disk, and reading it later fails with
      // NotReadableError once the OS handle is gone (e.g. after a reload).
      blob = new Blob([await blob.arrayBuffer()], { type: isPdf ? "application/pdf" : "image/jpeg" });
      pending.push({
        doc: { id: newId(), kind: isPdf ? "tm30" : "other", name: f.name, mime: isPdf ? "application/pdf" : "image/jpeg", blob, status: "queued" },
        file: f,
      });
    }

    // 2) analyze with limited concurrency
    let done = 0;
    const queue = [...pending];
    async function worker() {
      while (queue.length) {
        const item = queue.shift()!;
        item.doc.status = "analyzing";
        try {
          if (item.doc.mime === "application/pdf") {
            if (item.doc.blob.size > MAX_PDF_BYTES) throw new Error("PDF ใหญ่เกิน 4 MB หลังบีบอัด");
            const fd = new FormData();
            fd.append("document", new File([item.doc.blob], item.file.name, { type: "application/pdf" }));
            const r = await analyzeTm30(fd);
            if (!r.ok) throw new Error(r.error);
            item.address = r.data;
            item.tm30Who = { firstName: r.data.firstName, lastName: r.data.lastName, passportNo: r.data.passportNo };
            item.doc.kind = "tm30";
          } else {
            const fd = new FormData();
            fd.append("image", new File([item.doc.blob], item.file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }));
            const r = await analyzeDoc(fd);
            if (!r.ok) throw new Error(r.error);
            item.result = r.data;
            item.doc.kind = r.data.docType;
            if (r.data.docType === "passport" && r.data.photoBox) item.doc.photoBox = r.data.photoBox;
            if (r.data.docType === "tm30") item.address = pickAddress(r.data);
          }
          item.doc.status = "done";
        } catch (e) {
          item.doc.status = "error";
          item.doc.error = e instanceof Error ? e.message : String(e);
        }
        done++;
        setStatus(`กำลังอ่านรูป ${done}/${pending.length}`);
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, pending.length) }, worker));

    // 3) group into people, in filename order: passport = new person; the
    //    files after it belong to that person until the next passport.
    let current: Person | null = null;
    const touched = new Map<string, Person>();
    const existing = () => [...peopleRef.current.filter((p) => !touched.has(p.id)), ...touched.values()];

    for (const item of pending) {
      const d = item.result;
      if (item.doc.kind === "passport" && d) {
        const byNo = d.passportNo ? existing().find((p) => p.fields.passportNo && p.fields.passportNo === d.passportNo) : undefined;
        const base: Person = byNo ?? { id: newId(), order: nextOrder() + touched.size, fields: freshFields(), files: [], createdAt: Date.now() };
        current = applyPassport(base, d);
        current = { ...current, files: [...current.files, item.doc] };
        touched.set(current.id, current);
        continue;
      }
      // TM.30 receipts: match by the passport number printed on the receipt,
      // then by the name on the receipt, then by the filename; a receipt that
      // matches nobody becomes its own person (a later passport scan with the
      // same number merges into it).
      let target: Person | null = null;
      if (item.doc.kind === "tm30") {
        const who = item.tm30Who;
        if (who?.passportNo) target = existing().find((p) => p.fields.passportNo === who.passportNo) ?? null;
        const nameTokens = [
          ...(who ? `${who.firstName} ${who.lastName}` : "").toUpperCase().split(/[^A-Z]+/),
          ...item.file.name.toUpperCase().replace(/\.[^.]+$/, "").split(/[^A-Z]+/),
        ].filter((t) => t.length > 1 && t !== "TM" && t !== "PDF");
        if (!target && nameTokens.length) {
          target = existing().find((p) => {
            const own = `${p.fields.firstName} ${p.fields.lastName}`.toUpperCase().split(/[^A-Z]+/).filter(Boolean);
            return own.length > 0 && own.every((t) => nameTokens.includes(t));
          }) ?? null;
        }
        if (!target) {
          target = { id: newId(), order: nextOrder() + touched.size, fields: { ...freshFields(), firstName: who?.firstName ?? "", lastName: who?.lastName ?? "", passportNo: who?.passportNo ?? "" }, files: [], createdAt: Date.now() };
        }
      }
      if (!target) target = current ?? existing().slice(-1)[0] ?? null;
      if (!target) {
        target = { id: newId(), order: nextOrder() + touched.size, fields: freshFields(), files: [], createdAt: Date.now() };
      }
      let next: Person = { ...target, files: [...target.files, item.doc] };
      if (item.doc.kind === "stamp" && d) next = applyStamp(next, d);
      if (item.address) next = applyAddress(next, item.address);
      touched.set(next.id, next);
      if (current && current.id === next.id) current = next;
    }

    for (const p of touched.values()) upsertPerson(p);
    const errs = pending.filter((x) => x.doc.status === "error").length;
    setStatus(errs ? `อ่านเสร็จ มี ${errs} ไฟล์อ่านไม่ได้ (ดูป้ายแดงในการ์ด)` : `อ่านเสร็จ ${pending.length} ไฟล์`);
    setWorking(false);
  }

  function applyPassport(p: Person, d: AnalyzedDoc): Person {
    const f = p.fields;
    return {
      ...p,
      fields: {
        ...f,
        title: (d.title || f.title) as PersonFields["title"],
        firstName: d.firstName || f.firstName,
        lastName: d.lastName || f.lastName,
        chineseName: d.chineseName || f.chineseName,
        nationality: d.nationality || f.nationality,
        dateOfBirth: d.dateOfBirth || f.dateOfBirth,
        placeOfBirth: d.placeOfBirth || f.placeOfBirth,
        passportNo: d.passportNo || f.passportNo,
        passportIssueDate: d.passportIssueDate || f.passportIssueDate,
        passportExpiryDate: d.passportExpiryDate || f.passportExpiryDate,
        passportIssuedAt: d.passportIssuedAt || f.passportIssuedAt,
      },
    };
  }
  function applyStamp(p: Person, d: AnalyzedDoc): Person {
    const f = p.fields;
    return {
      ...p,
      fields: {
        ...f,
        arrivalDate: d.arrivalDate || f.arrivalDate,
        admittedUntil: d.admittedUntil || f.admittedUntil,
        portOfArrival: d.portOfArrival || f.portOfArrival,
        arrivedBy: d.arrivedBy || f.arrivedBy,
      },
    };
  }
  function pickAddress(a: AnalyzedDoc): Partial<PersonFields> {
    return { houseNo: a.houseNo, road: a.road, subDistrict: a.subDistrict, district: a.district, province: a.province, postalCode: a.postalCode };
  }
  function applyAddress(p: Person, a: Partial<PersonFields>): Person {
    const f = p.fields;
    return {
      ...p,
      fields: {
        ...f,
        houseNo: a.houseNo || f.houseNo,
        road: a.road || f.road,
        subDistrict: a.subDistrict || f.subDistrict,
        district: a.district || f.district,
        province: a.province || f.province,
        postalCode: a.postalCode || f.postalCode,
      },
    };
  }

  // ---------- TM.7 ----------
  /**
   * The person's printed packet. Normally the TM.7 set (with the TM.30 receipt). For a ย้ายเล่ม case,
   * one file in filing order: cover sheet (papers to check off) → transfer form → TM.30 → the TM.7 set
   * with its own TM.30 — or, for a transfer on its own, a second TM.30 instead of the TM.7 set.
   */
  async function generateTm7(p: Person): Promise<Blob> {
    const f = p.fields;
    const transfer = !isRun && f.transfer ? f.transfer : "";
    const wantTm7 = OFFICES[meta.office].generator !== "none" && !(transfer && f.transferOnly);
    const tm7 = wantTm7 ? await generateTm7Only(p) : null;
    if (!transfer) { if (!tm7) throw new Error("หน้างานนี้ไม่มีแบบฟอร์ม TM7"); return tm7; }
    const res = await fetch("/api/transfer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      kind: transfer, date: ddmmyyyyToIso(meta.date), writtenAt: "BANGKOK",
      title: f.title, firstName: f.firstName, lastName: f.lastName, nationality: f.nationality, dateOfBirth: ddmmyyyyToIso(f.dateOfBirth),
      passportNo: f.passportNo, passportIssuedAt: f.passportIssuedAt, passportIssueDate: ddmmyyyyToIso(f.passportIssueDate), passportExpiryDate: ddmmyyyyToIso(f.passportExpiryDate),
      oldPassportNo: f.oldPassportNo, oldPassportIssuedAt: f.oldPassportIssuedAt, oldPassportIssueDate: ddmmyyyyToIso(f.oldPassportIssueDate ?? ""), oldPassportExpiryDate: ddmmyyyyToIso(f.oldPassportExpiryDate ?? ""),
      reason: f.transferReason || TRANSFER_REASON,
      arrivalDate: ddmmyyyyToIso(f.arrivalDate), arrivedBy: f.arrivedBy, portOfArrival: f.portOfArrival, flightNo: f.arrFlight, lastPort: f.lastPort || f.fromCountry, visaType: f.visaType,
      sheet: { withExtension: !f.transferOnly, name: [f.lastName, f.firstName].filter(Boolean).join(" "), date: meta.date, office: OFFICES[meta.office].label, agent: f.agent ?? "" },
    }) });
    if (!res.ok) { const j = (await res.json().catch(() => ({}))) as { error?: string }; throw new Error(j.error || `ฟอร์มย้ายเล่ม: HTTP ${res.status}`); }
    const pack = await res.blob();
    const tm30 = p.files.find((x) => x.kind === "tm30" && x.mime === "application/pdf")?.blob;
    return mergePdfs([pack, ...(tm30 ? [tm30] : []), ...(tm7 ? [tm7] : tm30 ? [tm30] : [])]);
  }
  async function generateTm7Only(p: Person): Promise<Blob> {
    const f = p.fields;
    const boardVisa = OFFICE_VISA_TYPE[meta.office];   // a person moved here from another board still prints this board's visa type
    const payload: Tm7FormData = {
      title: f.title,
      firstName: f.firstName,
      lastName: f.lastName,
      nationality: f.nationality,
      dateOfBirth: ddmmyyyyToIso(f.dateOfBirth),
      placeOfBirth: f.placeOfBirth || undefined,
      passportNo: f.passportNo,
      passportIssueDate: ddmmyyyyToIso(f.passportIssueDate),
      passportExpiryDate: ddmmyyyyToIso(f.passportExpiryDate),
      passportIssuedAt: f.passportIssuedAt || undefined,
      arrivalDate: ddmmyyyyToIso(f.arrivalDate),
      fromCountry: f.fromCountry || undefined,
      portOfArrival: f.portOfArrival || undefined,
      arrivedBy: f.arrivedBy || undefined,
      visaType: (boardVisa && (!f.visaType || f.visaType === EMPTY_FIELDS.visaType) ? boardVisa : f.visaType) || undefined,
      houseNo: f.houseNo || undefined,
      road: f.road || undefined,
      subDistrict: f.subDistrict || undefined,
      district: f.district || undefined,
      province: f.province || undefined,
      postalCode: f.postalCode || undefined,
      phone: f.phone || undefined,
      appointmentDate: ddmmyyyyToIso(meta.date),
      formLocation: meta.formLocation || undefined,
      extensionDays: meta.extensionDays ? Number(meta.extensionDays) : undefined,
      extensionReason: meta.extensionReason || undefined,
    };
    const payloadWithOffice = { ...payload, office: meta.office };
    const body = new FormData();
    body.append("payload", JSON.stringify(payloadWithOffice));
    const tm30 = p.files.find((x) => x.kind === "tm30" && x.mime === "application/pdf");
    if (tm30) body.append("tm30", new File([tm30.blob], "tm30.pdf", { type: "application/pdf" }));
    // e-Visa: one sheet between the TM.7 and the TM.30 (boards that need it)
    const evisa = needsEvisa(meta.office) ? p.files.find((x) => x.kind === "evisa") : undefined;
    if (evisa) body.append("evisa", new File([evisa.blob], evisa.mime === "application/pdf" ? "evisa.pdf" : "evisa.jpg", { type: evisa.mime }));
    const res = await fetch("/api/generate-tm7", { method: "POST", body });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      throw new Error(errBody.error || `HTTP ${res.status}`);
    }
    return res.blob();
  }

  async function tm7One(p: Person, open = true) {
    setError("");
    try {
      const blob = await generateTm7(p);
      patchPerson(p.id, (x) => ({ ...x, tm7Pdf: blob }));
      if (open) window.open(URL.createObjectURL(blob), "_blank");
    } catch (e) {
      setError(`${personFolderName(p)}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // One person's TM.7 as a download link in this office's LINE group (the group
  // tagged for this board, just the two of us + the bot) — for the counter or a
  // straggler, when the PDF is needed on the phone right away. Bulk printing
  // still goes through "TM7 ทุกคน".
  const [lineBusy, setLineBusy] = useState("");
  async function tm7ToLine(p: Person) {
    if (lineBusy) return;
    setError("");
    setLineBusy(p.id);
    try {
      // always a fresh packet: an earlier one may predate the TM.30 receipt or an edit
      const blob = await generateTm7(p);
      patchPerson(p.id, (x) => ({ ...x, tm7Pdf: blob }));
      const hasTm30 = p.files.some((x) => x.kind === "tm30" && x.mime === "application/pdf");
      const fd = new FormData();
      fd.set("ns", isRun ? "run" : "days");
      fd.set("day", meta.date.replace(/\//g, ""));
      fd.set("office", meta.office);
      fd.set("personId", p.id);
      fd.set("name", [p.fields.lastName, p.fields.firstName].filter(Boolean).join(" "));
      fd.set("cn", p.fields.chineseName || "");
      fd.set("file", new File([blob], "tm7.pdf", { type: "application/pdf" }));
      const r = await fetch("/api/line/send-tm7", { method: "POST", body: fd });
      const j = (await r.json().catch(() => ({}))) as { error?: string; groups?: string[] };
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setStatus(`ส่งลิงก์ TM7 ของ ${personFolderName(p)} เข้ากลุ่ม LINE แล้ว${j.groups?.length ? ` (${j.groups.join(", ")})` : ""}${hasTm30 ? "" : " — ยังไม่มีใบ TM30 แนบในชุดนี้"}`);
    } catch (e) {
      setError(`${personFolderName(p)}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLineBusy("");
    }
  }

  // Which people need a TM.7 packet: everyone on the extension board (when the
  // office has a generator); on the visa-run board only "run + 30 days".
  const needsTm7 = (p: Person) => (OFFICES[meta.office].generator !== "none" && (!isRun || p.fields.run === "RUN30")) || (!isRun && !!p.fields.transfer);   // a ย้ายเล่ม case always has a packet

  // Day outputs (TM7 packet, TM30 Excel, photo sheet, zip) are cut into
  // batches of at most BATCH people, in board order, so a big day prints and
  // files in manageable pieces: "ชุด1 (01-20)", "ชุด2 (21-40)", …
  const BATCH = 20;
  type Batch = { k: number; from: number; to: number; people: Person[] };
  // batches are cut on the board (active people, in order) so membership is
  // stable: person 21 is always in batch 2 whatever filter a button applies
  const allBatches: Batch[] = [];
  for (let i = 0; i < active.length; i += BATCH) allBatches.push({ k: allBatches.length, from: i + 1, to: Math.min(i + BATCH, active.length), people: active.slice(i, i + BATCH) });
  // which batch the output buttons work on: a specific one, or everything
  const [batchSel, setBatchSel] = useState<number | "all">("all");
  // hand-picked people (☐ เลือก on the cards): while any are ticked, the
  // output buttons work on exactly those — e.g. the 5 late arrivals that
  // still need their TM7 after the rest of the day was already printed
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const pickedPeople = active.filter((p) => picked.has(p.id));
  const picking = pickedPeople.length > 0;
  const togglePick = (id: string) => setPicked((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const selBatches: Batch[] = picking
    ? [{ k: -1, from: 0, to: 0, people: pickedPeople }]
    : batchSel === "all" ? allBatches : allBatches.filter((b) => b.k === batchSel);
  // apply a button's own readiness filter inside the chosen batch(es)
  function groupsFor(filter: (p: Person) => boolean): Batch[] {
    return selBatches.map((b) => ({ ...b, people: b.people.filter(filter) })).filter((b) => b.people.length);
  }
  // file-name tag: "" when the day fits in one batch; "_เลือกNคน" for a hand-picked set
  const tagOf = (b: Batch) => (b.k < 0 ? `_เลือก${b.people.length}คน` : allBatches.length <= 1 ? "" : `_ชุด${b.k + 1}(${String(b.from).padStart(2, "0")}-${String(b.to).padStart(2, "0")})`);
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

  async function tm7All() {
    const groups = groupsFor((p) => needsTm7(p) && !!p.fields.firstName && !!p.fields.lastName && !!p.fields.passportNo);
    const total = groups.reduce((n, b) => n + b.people.length, 0);
    if (!total) { setError(isRun ? "ยังไม่มีคน 'ไปต่อ 30 วัน' ที่ข้อมูลครบ (ชื่อ นามสกุล เลขพาสปอร์ต)" : "ยังไม่มีคนที่ข้อมูลครบ (ชื่อ นามสกุล เลขพาสปอร์ต)"); return; }
    setWorking(true); setError("");
    try {
      let done = 0;
      for (const b of groups) {
        const blobs: Blob[] = [];
        for (const p of b.people) {
          done++;
          setStatus(`กำลังทำ TM7 ${done}/${total} — ${personFolderName(p)}`);
          const blob = await generateTm7(p);
          patchPerson(p.id, (x) => ({ ...x, tm7Pdf: blob }));
          blobs.push(blob);
        }
        setStatus(allBatches.length > 1 ? `กำลังรวม PDF ชุด ${b.k + 1}…` : "กำลังรวม PDF…");
        const merged = await mergePdfs(blobs);
        downloadBlob(merged, `TM7-${meta.jobType}-${meta.date.replace(/\//g, "")}-${b.people.length}คน${tagOf(b)}.pdf`);
        if (groups.length > 1) await pause(400);
      }
      setStatus(allBatches.length > 1 ? `TM7 ${total} คน · ${groups.map((b) => `ชุด ${b.k + 1}`).join(", ")}` : `TM7 ครบ ${total} คน รวมเป็นไฟล์เดียวแล้ว`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  }

  // ---------- photos ----------
  function clothesList(): string[] {
    return photoSettings.clothes.split("\n").map((x) => x.trim()).filter(Boolean);
  }

  async function makePhoto(p: Person): Promise<Person> {
    const selfie = p.files.find((x) => x.kind === "selfie");
    const passport = p.files.find((x) => x.kind === "passport");
    let source: Blob;
    let mode: "selfie" | "passport";
    let cloth = p.cloth || "";
    if (selfie) { source = selfie.blob; mode = "selfie"; }
    else if (passport) {
      source = await cropPassportPhoto(passport.blob, passport.photoBox || "");
      mode = "passport";
      if (!cloth) { const list = clothesList(); cloth = list[Math.floor(Math.random() * list.length)] || ""; }
    } else throw new Error("ไม่มีเซลฟี่หรือพาสปอร์ตให้ทำรูป");
    const base = mode === "selfie" ? photoSettings.promptSelfie : photoSettings.promptPassport.replace("{เสื้อผ้า}", cloth);
    const prompt = p.photoExtra ? `${base} ${p.photoExtra}` : base;
    const body = new FormData();
    body.append("image", new File([source], "in.jpg", { type: "image/jpeg" }));
    body.append("prompt", prompt);
    body.append("provider", photoSettings.provider);
    body.append("model", photoSettings.model);
    const res = await fetch("/api/make-photo", { method: "POST", body });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      throw new Error(errBody.error || `HTTP ${res.status}`);
    }
    const aiPhoto = await res.blob();
    const photo = await renderPhoto(aiPhoto, DEFAULT_CROP);
    return { ...p, aiPhoto, photo, crop: { ...DEFAULT_CROP }, photoMode: mode, cloth };
  }

  async function photoOne(p: Person) {
    setError("");
    setStatus(`กำลังทำรูป ${personFolderName(p)}… (20–50 วินาที)`);
    try {
      const next = await makePhoto(p);
      // merge into the CURRENT person — the counter may have ticked/edited them during the 20–50 s
      patchPerson(p.id, (cur) => ({ ...cur, aiPhoto: next.aiPhoto, photo: next.photo, crop: next.crop, photoMode: next.photoMode, cloth: next.cloth }));
      setStatus("");
    } catch (e) {
      setError(`${personFolderName(p)}: ${e instanceof Error ? e.message : String(e)}`);
      setStatus("");
    }
  }

  async function photosAll() {
    const todo = active.filter((p) => !p.photo && p.files.some((x) => x.kind === "selfie" || x.kind === "passport"));
    if (!todo.length) { setStatus("ทุกคนมีรูปแล้ว"); return; }
    setWorking(true); setError("");
    let done = 0;
    const queue = [...todo];
    const failures: string[] = [];
    async function worker() {
      while (queue.length) {
        const p = queue.shift()!;
        try {
          const next = await makePhoto(p);
          // merge into the CURRENT person — the counter may have ticked/edited them during the 20–50 s
      patchPerson(p.id, (cur) => ({ ...cur, aiPhoto: next.aiPhoto, photo: next.photo, crop: next.crop, photoMode: next.photoMode, cloth: next.cloth }));
        } catch (e) {
          failures.push(`${personFolderName(p)}: ${e instanceof Error ? e.message : String(e)}`);
        }
        done++;
        setStatus(`ทำรูปแล้ว ${done}/${todo.length}`);
      }
    }
    await Promise.all(Array.from({ length: Math.min(2, todo.length) }, worker));
    if (failures.length) setError(failures.join(" · "));
    setStatus(`ทำรูปเสร็จ ${todo.length - failures.length}/${todo.length} คน`);
    setWorking(false);
  }

  async function usePhotoAsIs(p: Person, fileId: string) {
    const f = p.files.find((x) => x.id === fileId);
    if (!f || f.mime === "application/pdf") return;
    setError("");
    try {
      const photo = await renderPhoto(f.blob, DEFAULT_CROP);
      patchPerson(p.id, (x) => ({ ...x, aiPhoto: f.blob, photo, crop: { ...DEFAULT_CROP }, photoMode: "selfie" }));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  function updateCrop(id: string, crop: Crop, photo: Blob) {
    patchPerson(id, (x) => ({ ...x, crop, photo }));
  }

  async function photoSheet(): Promise<Blob | null> {
    const photos = active.filter((p) => p.photo).map((p) => p.photo as Blob);
    if (!photos.length) return null;
    return buildPhotoSheetPdf(photos);
  }
  async function downloadPhotoSheet() {
    setError("");
    try {
      const groups = groupsFor((p) => !!p.photo);
      if (!groups.length) { setError("ยังไม่มีรูปพื้นขาวของใครเลย"); return; }
      for (const b of groups) {
        const blob = await buildPhotoSheetPdf(b.people.map((p) => p.photo as Blob));
        downloadBlob(blob, `photo-sheet_${meta.date.replace(/\//g, "")}${tagOf(b)}.pdf`);
        if (groups.length > 1) await pause(400);
      }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  // Summary can be drawn for everyone or for one main agent only (the agent
  // then gets a picture with just their customers, each labelled with the
  // sub-agent note they gave us).
  const [summaryAgent, setSummaryAgent] = useState("");
  // customer car card second language per car ("" = auto from the riders' nationalities)
  const [carLangs, setCarLangs] = useState<Record<string, CarCardLang | undefined>>({});
  const summaryAgents = Array.from(new Set(active.map((p) => p.fields.agent).filter(Boolean)));
  async function makeSummary(): Promise<Blob | null> {
    const el = summaryRef.current;
    if (!el || !people.length) return null;
    // html-to-image renders through the browser's own layout engine (SVG
    // foreignObject), so Thai text and pills come out exactly as on screen —
    // html2canvas re-implements layout and sat Thai glyphs too low.
    const blob = await captureNode(el);
    if (blob) setSummaryBlob(blob);
    return blob;
  }
  async function downloadSummary() {
    setError("");
    try {
      const blob = await makeSummary();
      if (!blob) return;
      downloadBlob(blob, `summary_${meta.date.replace(/\//g, "")}_${meta.jobType}${summaryAgent ? "_" + summaryAgent : ""}.png`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }
  // ---------- counter-money sheet: only the people to collect from, big type ----------
  // On a busy day the amounts on the summary are too small to read on a phone;
  // this one lists just the collect / hold people so nobody leaves unpaid.
  const moneySheetRef = useRef<HTMLDivElement>(null);
  const [moneySheetOn, setMoneySheetOn] = useState(false);
  const moneyPeople = active.filter((p) => p.fields.pay === "collect" || p.fields.pay === "hold");
  async function makeMoneySheet(): Promise<Blob> {
    if (!moneyPeople.length) throw new Error("วันนี้ไม่มีรายการเก็บเงินหน้างาน");
    setMoneySheetOn(true);
    try {
      await new Promise((r) => setTimeout(r, 700));   // let the sheet mount and the photos decode
      const blob = moneySheetRef.current ? await captureNode(moneySheetRef.current) : null;
      if (!blob) throw new Error("สร้างรูปเก็บเงินไม่สำเร็จ");
      return blob;
    } finally { setMoneySheetOn(false); }
  }
  async function downloadMoneySheet() {
    setError(""); setWorking(true); setStatus("กำลังทำรูปเก็บเงินหน้างาน…");
    try { downloadBlob(await makeMoneySheet(), `เก็บเงิน_${meta.date.replace(/\//g, "")}_${meta.jobType}.png`); setStatus(""); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); setStatus(""); }
    finally { setWorking(false); }
  }
  async function sendMoneySheetToLine() {
    setError(""); setWorking(true);
    try {
      const blob = await makeMoneySheet();
      const left = moneyPeople.filter((p) => p.fields.pay === "collect" && p.fields.paidHow !== "cash" && p.fields.paidHow !== "transfer" && p.fields.paidHow !== "agent").length;
      await sendImagesToLine([{ name: "collect.png", blob }], `💰 เก็บเงินหน้างาน · ${OFFICES[meta.office].label} ${meta.date} · ยังไม่ได้รับ ${left} คน`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setWorking(false); }
  }
  // one summary per main agent: switch the filter, let React paint, capture, repeat
  async function makeAgentSummaries(): Promise<{ name: string; blob: Blob }[]> {
    const out: { name: string; blob: Blob }[] = [];
    const prev = summaryAgent;
    for (const a of summaryAgents) {
      setSummaryAgent(a);
      await new Promise((r) => setTimeout(r, 400));
      const blob = await makeSummary();
      if (blob) out.push({ name: `summary-${a.replace(/[\\/:*?"<>|]+/g, "_")}.png`, blob });
    }
    setSummaryAgent(prev);
    return out;
  }
  async function downloadAgentSummaries() {
    setError("");
    if (!summaryAgents.length) { setError("ยังไม่มีใครใส่ชื่อเอเจนซี่"); return; }
    setWorking(true); setStatus("กำลังทำ summary แยกเอเจนซี่…");
    try {
      const list = await makeAgentSummaries();
      for (const s of list) { downloadBlob(s.blob, `${meta.date.replace(/\//g, "")}_${s.name}`); await new Promise((r) => setTimeout(r, 300)); }
      setStatus(`summary ${list.length} เอเจนซี่`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setStatus(""); }
    finally { setWorking(false); }
  }

  // ---------- visa-run car cards (one PNG per car) ----------
  const carRefs = useRef<Record<string, HTMLDivElement | null>>({});          // customer cards
  const driverRefs = useRef<Record<string, HTMLDivElement | null>>({});       // driver cards (rendered off-screen)
  const [carView, setCarView] = useState<"customer" | "driver">("customer");
  const carsInUse = CARS.filter((c) => active.some((p) => p.fields.car === c.id));
  const unassigned = active.filter((p) => !p.fields.car);
  // one card per ride: a car that runs twice (รอบ 2) gets a second card
  const rides = carsInUse.flatMap((c) => (["", "2"] as const)
    .map((trip) => ({ car: c, trip, key: trip ? `${c.id}#2` : c.id, riders: active.filter((p) => carKey(p.fields) === (trip ? `${c.id}#2` : c.id)) }))
    .filter((r) => r.riders.length > 0));
  async function makeCarCards(which: ("customer" | "driver")[] = ["customer", "driver"]): Promise<{ name: string; blob: Blob }[]> {
    const out: { name: string; blob: Blob }[] = [];
    for (const v of which) {
      for (const { car: c, trip, key } of rides) {
        const el = (v === "driver" ? driverRefs : carRefs).current[key];
        if (!el) continue;
        const blob = await captureNode(el);
        if (blob) out.push({ name: `car-${c.id}-${c.plate.replace(/\s+/g, "")}${trip ? "-รอบ2" : ""}-${v === "driver" ? "คนขับ" : "ลูกค้า"}.png`, blob });
      }
    }
    return out;
  }
  // one card of one car — phones drop all but the first file when several downloads fire at once
  async function oneCarCard(key: string, which: "customer" | "driver", how: "share" | "download") {
    const ride = rides.find((r) => r.key === key);
    const el = (which === "driver" ? driverRefs : carRefs).current[key];
    if (!ride || !el) return;
    setError(""); setWorking(true); setStatus(which === "driver" ? "กำลังทำการ์ดคนขับ…" : "กำลังทำการ์ดลูกค้า…");
    try {
      const blob = await captureNode(el);
      if (!blob) throw new Error("ทำรูปไม่สำเร็จ ลองอีกครั้ง");
      const name = `${meta.date.replace(/\//g, "")}_car-${ride.car.id}-${ride.car.plate.replace(/\s+/g, "")}${ride.trip ? "-รอบ2" : ""}-${which === "driver" ? "คนขับ" : "ลูกค้า"}.jpg`;
      const jpg = await chatJpeg(blob).catch(() => blob);   // small enough for chat apps to treat as a photo
      const file = new File([jpg], jpg === blob ? name.replace(/\.jpg$/, ".png") : name, { type: jpg.type || "image/jpeg" });
      if (how === "share" && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {});
      else downloadBlob(jpg, file.name);
      setStatus(`การ์ด${which === "driver" ? "คนขับ" : "ลูกค้า"} ${ride.car.plate}${ride.trip ? " รอบ 2" : ""}`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setStatus(""); }
    finally { setWorking(false); }
  }
  async function downloadCarCards(which: "customer" | "driver") {
    setError("");
    if (!carsInUse.length) { setError("ยังไม่ได้จัดใครลงรถเลย — เลือกคันในการ์ดแต่ละคนก่อน"); return; }
    setWorking(true); setStatus(which === "driver" ? "กำลังทำการ์ดคนขับ…" : "กำลังทำการ์ดลูกค้า…");
    try {
      const cards = await makeCarCards([which]);
      for (const c of cards) {
        const jpg = await chatJpeg(c.blob).catch(() => null);
        downloadBlob(jpg ?? c.blob, `${meta.date.replace(/\//g, "")}_${jpg ? c.name.replace(/\.png$/, ".jpg") : c.name}`);
        await new Promise((r) => setTimeout(r, 300));
      }
      setStatus(`การ์ดรถ ${cards.length} คัน`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setStatus(""); }
    finally { setWorking(false); }
  }

  // ---------- send pictures to the board's LINE group ----------
  // The bot posts them in the group tagged for this board; from there one tap
  // forwards them to the driver / the agent — no download, no upload.
  async function sendImagesToLine(items: { name: string; blob: Blob }[], caption: string) {
    if (!items.length) { setError("ยังไม่มีรูปให้ส่ง"); return; }
    setLineBusy("send"); setError(""); setStatus("กำลังส่งเข้า LINE…");
    try {
      const fd = new FormData();
      fd.set("ns", isRun ? "run" : "days"); fd.set("day", meta.date.replace(/\//g, "")); fd.set("office", meta.office); fd.set("caption", caption);
      for (const [i, it] of items.entries()) {
        fd.set(`img_${i}`, new File([it.blob], it.name, { type: it.blob.type || "image/png" }));
        try { fd.set(`prev_${i}`, new File([await jpegPreview(it.blob)], it.name.replace(/\.png$/i, "") + "-p.jpg", { type: "image/jpeg" })); } catch { /* full picture doubles as preview */ }
      }
      const r = await fetch("/api/line/send-images", { method: "POST", body: fd });
      const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setStatus(`📲 ส่ง ${j.count} รูปเข้า LINE แล้ว (${(j.groups as string[]).join(", ")})`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setStatus(""); }
    finally { setLineBusy(""); }
  }
  async function sendCarCardsToLine(which: "customer" | "driver") {
    if (!carsInUse.length) { setError("ยังไม่ได้จัดใครลงรถเลย"); return; }
    setWorking(true);
    try {
      const cards = await makeCarCards([which]);
      await sendImagesToLine(cards, `${which === "driver" ? "🧑‍✈️ การ์ดคนขับ" : "🚗 การ์ดลูกค้า"} · ${OFFICES[meta.office].label} ${meta.date} · ${cards.length} ใบ`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setWorking(false); }
  }
  async function sendSummaryToLine() {
    setWorking(true);
    try {
      const blob = await makeSummary();
      if (!blob) throw new Error("ทำรูป summary ไม่สำเร็จ");
      await sendImagesToLine([{ name: "summary.png", blob }], `📋 Summary · ${OFFICES[meta.office].label} ${meta.date}${summaryAgent ? ` · ${summaryAgent}` : ""} · ${active.length} คน`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setWorking(false); }
  }

  // 🐢 on the driver card: ticked by hand on the person (overstay history seen
  // in the passport); the number after the turtle is the day count typed in
  const overstayByPerson: Record<string, number> = {};
  if (isRun) for (const p of active) if (p.fields.overstay) overstayByPerson[p.id] = Math.max(0, Number(p.fields.overstayDays) || 0);

  // ---------- visa-run day sheet for the checkpoint partner (Excel, rows tinted per car) ----------
  const runSheetRef = useRef<HTMLDivElement>(null);
  const [runSheetRows, setRunSheetRows] = useState<RunSheetRow[] | null>(null);
  async function runDaySheet() {
    if (!active.length) { setError("ยังไม่มีคนในบอร์ด"); return; }
    setError(""); setWorking(true); setStatus("กำลังทำตารางส่งด่าน…");
    try {
      const rows: RunSheetRow[] = active.map((p) => {
        const f = p.fields;
        const car = carById(f.car);
        const ov = overstayInfo(f.arrivalDate, f.admittedUntil, f.visaType, meta.date, holidays, false);
        const osDays = Number(f.overstayDays) || (ov?.days ?? 0);
        const indian = /india/i.test(f.nationality || "");
        const detail = [f.run === "RUN30" ? "ต่ออายุ 30 วัน" : "", f.overstay ? `🐢 อยู่เกิน${osDays ? ` ${osDays} วัน` : ""}` : "", indian ? "🇮🇳 อินเดีย · วีซ่าลาว +2,000" : "", f.dtv ? "DTV" : "", f.wetPassport ? "💧 พาสปอร์ตเปียกน้ำ" : "", f.runVip ? "⏰ VIP นอกช่วงเวลา" : ""].filter(Boolean).join(" + ");
        const e = expiryOf(p);
        const cashAtDriver = f.pay === "collect" && f.paidHow !== "transfer" && f.paidHow !== "agent" ? Number(f.amount) || 0 : 0;
        return {
          name: [f.lastName, f.firstName].filter(Boolean).join(" "),
          flight: f.flight || meta.flight || "", land: f.landTime || meta.landTime || "", returnBy: f.returnBy || meta.returnBy || "",
          expiry: e.expiry ? fmtDdmmyyyy(e.expiry) : "",
          carId: f.car || "", carLabel: car ? `${car.color} ${car.plate.replace(/\D/g, "")}${tripTh(f)}` : "",
          detail, bear: !!f.cambodia, cash: cashAtDriver,
          fine: f.overstay ? 2000 + 500 * osDays : 0,
        };
      });
      setRunSheetRows(rows);
      await new Promise((r) => setTimeout(r, 450));
      const blob = runSheetRef.current ? await captureNode(runSheetRef.current) : null;
      if (!blob) throw new Error("สร้างรูปตารางไม่สำเร็จ");
      downloadBlob(blob, `visarun_${meta.date.replace(/\//g, "")}_ส่งด่าน.png`);
      setStatus("");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setStatus(""); }
    finally { setRunSheetRows(null); setWorking(false); }
  }

  // ---------- visa-run cost sheet: what we owe the checkpoint partner today ----------
  const costSheetRef = useRef<HTMLDivElement>(null);
  const [costSheet, setCostSheet] = useState<{ rows: RunCostRow[]; pricing: Pricing } | null>(null);
  async function runCostSheet() {
    if (!active.length) { setError("ยังไม่มีคนในบอร์ด"); return; }
    setError(""); setWorking(true); setStatus("กำลังทำตารางต้นทุนด่าน…");
    try {
      const r = await fetch("/api/stats?from=2000-01-01&to=2000-01-01", { cache: "no-store" });
      const j = (await r.json()) as { pricing?: Pricing; error?: string };
      if (!r.ok || !j.pricing) throw new Error(j.error || "โหลดตารางราคาไม่ได้");
      const perCar = new Map<string, number>();
      for (const p of active) if (p.fields.car) perCar.set(carKey(p.fields), (perCar.get(carKey(p.fields)) ?? 0) + 1);   // car + round = one ride
      const rows: RunCostRow[] = active.map((p) => {
        const f = p.fields;
        const ov = overstayInfo(f.arrivalDate, f.admittedUntil, f.visaType, meta.date, holidays, false);
        const osDays = f.overstay ? (Number(f.overstayDays) || (ov?.days ?? 0)) : 0;
        return {
          name: [f.lastName, f.firstName].filter(Boolean).join(" "), cn: f.chineseName || "",
          carId: f.car || "", trip: f.carTrip === "2" ? "2" : "", carSize: perCar.get(carKey(f)) ?? 0,
          run30: f.run === "RUN30", cambodia: !!f.cambodia, indian: /india/i.test(f.nationality || ""), overstayDays: osDays, wet: !!f.wetPassport,
          cash: f.pay === "collect" && f.paidHow !== "transfer" && f.paidHow !== "agent" ? Number(f.amount) || 0 : 0,
        };
      });
      setCostSheet({ rows, pricing: j.pricing });
      await new Promise((r) => setTimeout(r, 450));
      const blob = costSheetRef.current ? await captureNode(costSheetRef.current) : null;
      if (!blob) throw new Error("สร้างรูปตารางไม่สำเร็จ");
      downloadBlob(blob, `visarun_${meta.date.replace(/\//g, "")}_ต้นทุนด่าน.png`);
      setStatus("");
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setStatus(""); }
    finally { setCostSheet(null); setWorking(false); }
  }

  // ---------- visa-run expiry report (sent back to the factory / agent in the evening) ----------
  const reportRef = useRef<HTMLDivElement>(null);
  const reportPeople = active.filter((p) => p.fields.report);
  const reportCompany = (() => { const names = Array.from(new Set(reportPeople.map((p) => p.fields.agent).filter(Boolean))); return names.length === 1 ? names[0] : ""; })();
  // entry + new expiry per person: run board = the run day / run + visa days (+30);
  // extension board = the arrival stamp / admitted-until + extension days
  function expiryOf(p: Person): { entry: Date | null; expiry: Date | null; kind: "run" | "run30" | "ext"; tag: string } {
    const f = p.fields;
    if (isRun) {
      const kind = f.run === "RUN30" ? "run30" : "run";
      return { entry: parseDdmmyyyy(meta.date), expiry: runExpiry(meta.date, f.visaType, f.run || "RUN", f.newUntil), kind, tag: kind === "run30" ? "วีซ่ารัน + ต่อ 30 วัน · 过境+延期30天" : "" };
    }
    return { entry: parseDdmmyyyy(f.arrivalDate), expiry: extensionExpiry(f.arrivalDate, f.admittedUntil, f.visaType, meta.extensionDays, f.newUntil), kind: "ext", tag: `ต่อวีซ่า ${meta.extensionDays || 30} วัน · 延期${meta.extensionDays || 30}天` };
  }
  const reportRows: ReportRow[] = reportPeople.map((p) => {
    const e = expiryOf(p);
    return { id: p.id, name: [p.fields.lastName, p.fields.firstName].filter(Boolean).join(" "), cn: p.fields.chineseName, passportNo: p.fields.passportNo, entry: e.entry, expiry: e.expiry, tag: e.tag, person: p };
  });
  const reportDay = parseDdmmyyyy(meta.date);
  const reportHeader = {
    title: "สรุปวันหมดอายุวีซ่า · 签证到期日汇总",
    subtitle: `${reportCompany ? `${reportCompany} · ` : ""}${isRun ? `วีซ่ารัน ${reportDay ? thDate(reportDay) : meta.date} · 过境日期 ${reportDay ? zhDate(reportDay) : meta.date}` : `ต่อวีซ่า ${meta.extensionDays || 30} วัน ${OFFICES[meta.office].label} ${reportDay ? thDate(reportDay) : meta.date} · 延期${meta.extensionDays || 30}天 ${reportDay ? zhDate(reportDay) : meta.date}`}`,
    badge: isRun ? "VISA RUN REPORT" : "VISA EXTENSION REPORT",
    count: `👥 ${reportPeople.length} คน · ${reportPeople.length} 人`,
    note: isRun ? "วันหมดอายุคำนวณจากตราเข้าเมืองวันนี้ กรุณาตรวจกับตราในพาสปอร์ตอีกครั้ง · 到期日按今日入境章计算，请再次核对护照上的印章" : "วันหมดอายุคำนวณจากตราต่อวีซ่าวันนี้ กรุณาตรวจกับตราในพาสปอร์ตอีกครั้ง · 到期日按今日延期章计算，请再次核对护照上的印章",
  };
  // write the ticked people into the expiry ledger (one record per passport, latest wins) — feeds /expiry
  const [ledgerState, setLedgerState] = useState("");
  async function saveToLedger(list: Person[]) {
    const records = list.map((p) => { const e = expiryOf(p); return {
      passportNo: p.fields.passportNo, name: [p.fields.lastName, p.fields.firstName].filter(Boolean).join(" "), cn: p.fields.chineseName, agent: p.fields.agent, phone: p.fields.phone,
      kind: e.kind, office: meta.office, jobDate: meta.date, entry: e.entry ? fmtDdmmyyyy(e.entry) : "", expiry: e.expiry ? fmtDdmmyyyy(e.expiry) : "",
    }; }).filter((r) => r.passportNo && r.expiry);
    if (!records.length) { setLedgerState("ไม่มีคนที่มีเลขพาสปอร์ต + วันหมดอายุ"); return; }
    setLedgerState("กำลังบันทึกทะเบียน…");
    try {
      const r = await fetch("/api/expiry", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ records }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({ error: `HTTP ${r.status}` }))).error);
      setLedgerState(`บันทึกทะเบียนหมดอายุ ${records.length} คน ${new Date().toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })}`);
    } catch (e) { setLedgerState("บันทึกทะเบียนไม่สำเร็จ: " + (e instanceof Error ? e.message : String(e))); }
  }
  function tickReport(filter: (p: Person) => boolean, on: boolean) {
    for (const p of peopleRef.current) if (!p.cancelled && !p.movedTo && filter(p)) upsertPerson({ ...p, fields: { ...p.fields, report: on } });
  }
  async function makeExpiryReport(): Promise<Blob | null> {
    const el = reportRef.current;
    if (!el || !reportPeople.length) return null;
    return captureNode(el);
  }
  async function downloadExpiryReport() {
    setError("");
    if (!reportPeople.length) { setError("ยังไม่ได้ติ๊ก 📅 ใส่ในสรุปหมดอายุ ให้ใครเลย"); return; }
    try {
      const blob = await makeExpiryReport();
      if (blob) downloadBlob(blob, `expiry_${meta.date.replace(/\//g, "")}_${reportCompany || "report"}.png`);
      void saveToLedger(reportPeople);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  // ---------- collect-amount image + bill ----------
  // The card is a React component rendered off-screen: set the target, let it
  // paint, capture with html-to-image. Falls back to the old passport-page
  // image if the card could not be captured.
  const collectRef = useRef<HTMLDivElement>(null);
  const [collectTarget, setCollectTarget] = useState<Person | null>(null);
  async function collectOne(p: Person, download = true): Promise<Blob | null> {
    const passport = p.files.find((x) => x.kind === "passport");
    const amount = Number(p.fields.amount) || 0;
    if (!amount) { setError(`${personFolderName(p)}: ยังไม่ใส่ยอดเงิน`); return null; }
    let blob: Blob | null = null;
    try {
      setCollectTarget(p);
      await new Promise((r) => setTimeout(r, 450));
      if (collectRef.current) blob = await captureNode(collectRef.current);
    } catch { blob = null; }
    finally { setCollectTarget(null); }
    if (!blob) {
      if (!passport) { setError(`${personFolderName(p)}: ไม่มีรูปพาสปอร์ต`); return null; }
      blob = await buildCollectImage(passport.blob, amount, p.fields.agent ? p.fields.agent : "");
    }
    patchPerson(p.id, (x) => ({ ...x, collectImage: blob as Blob }));
    if (download) downloadBlob(blob, `เก็บ-${amount}-${personFolderName(p)}.png`);
    return blob;
  }
  async function collectAll() {
    const todo = active.filter((p) => p.fields.pay === "collect" && Number(p.fields.amount) > 0 && p.files.some((x) => x.kind === "passport"));
    if (!todo.length) { setError("ยังไม่มีคนที่ต้องเก็บเงิน + มียอด + มีพาสปอร์ต"); return; }
    setError("");
    for (const p of todo) await collectOne(p, true);
    setStatus(`รูปเรียกเก็บ ${todo.length} รูป`);
  }
  function openBill(list: Person[]) {
    const amount = list.length === 1 ? Number(list[0].fields.amount) || 0 : list.reduce((s, p) => s + (Number(p.fields.amount) || 0), 0);
    window.open(billUrl(list, amount), "_blank");
    // register the bill so it can be re-issued later (kept 1 year on the server)
    void fetch("/api/bills", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      date: meta.date, office: meta.office, amount,
      customers: list.map((p) => ({ en: [p.fields.lastName, p.fields.firstName].filter(Boolean).join(" "), cn: p.fields.chineseName, pp: p.fields.passportNo })),
    }) }).catch(() => {});
  }

  // ---------- agent settlement ----------
  const [showAgents, setShowAgents] = useState(false);
  // field mode: the stripped-down view for the person at the counter —
  // face, names, agent, amount, arrived / paid / no-show — nothing else
  const [fieldMode, setFieldMode] = useState(false);
  useEffect(() => { try { setFieldMode(sessionStorage.getItem("tm7-field-mode") === "1"); } catch {} }, []);
  function setField(v: boolean) { setFieldMode(v); try { sessionStorage.setItem("tm7-field-mode", v ? "1" : "0"); } catch {} }
  function setPaidHow(p: Person, k: PersonFields["paidHow"]) {
    patchPerson(p.id, (x) => ({ ...x, fields: { ...x.fields, paidHow: k, paidAmount: k === "cash" || k === "transfer" ? (x.fields.paidAmount || x.fields.amount) : "" } }));
  }
  const num = (v: string | undefined) => Number(v) || 0;
  const agentGroups = (() => {
    const m = new Map<string, Person[]>();
    for (const p of active) { const k = p.fields.agent || "(ไม่ระบุ)"; m.set(k, [...(m.get(k) ?? []), p]); }
    return [...m.entries()];
  })();
  // The number a customer carries on the agent's own summary picture: position among that agent's people on the board
  // (cancelled / moved ones keep their place, exactly as the summary draws them). The printed sheets are split by agent,
  // so they use this number — not the board-wide card number.
  function agentNumbers(): Map<string, number> {
    const seen = new Map<string, number>(), out = new Map<string, number>();
    for (const p of people) { const k = p.fields.agent ?? ""; const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); out.set(p.id, n); }
    return out;
  }

  // ใบปะหน้าปึกเอกสาร: one cover per main agent + an A–Z index — opens ready to print
  function printStackCovers() {
    const num = agentNumbers();
    const html = stackCoverHtml(
      active.map((p) => ({ order: num.get(p.id) ?? p.order, name: [p.fields.lastName, p.fields.firstName].filter(Boolean).join(" ").toUpperCase(), cn: p.fields.chineseName ?? "", agent: [p.fields.agent, p.fields.subAgent].filter(Boolean).join(" ↳ "), main: String(p.fields.agent ?? "").trim() || DIRECT_CUSTOMER, vip: !!p.fields.vip })),
      { date: meta.date, office: OFFICES[meta.office].label },
    );
    window.open(URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" })), "_blank");
  }

  // ใบเก็บเงินหน้างาน: what to take from each customer — service money, VIP (customer / agent's bill), overstay fine (customer / agent's bill)
  function printCollectSheet() {
    const groups = payGroups(people);
    const num = agentNumbers();
    const VIP_FEE = 500;
    const HOW: Record<string, string> = { cash: "เงินสด", transfer: "โอน" };
    const lines: CollectLine[] = active.map((p) => {
      const f = p.fields;
      const direct = !String(f.agent ?? "").trim() || f.agent === DIRECT_CUSTOMER;
      const collecting = f.pay === "collect";
      const amount = collecting ? Number(f.amount) || 0 : 0;
      const extra = collecting ? extraOf(f) : 0;
      const baseNote = collecting ? (extra > 0 ? `รวมฝากเก็บ ${extra.toLocaleString()}${f.extraNote ? ` (${f.extraNote})` : ""}` : "เก็บจากลูกค้า")
        : f.pay === "hold" ? "HOLD พาส รอโอน" : f.pay === "paid" ? "จ่ายแล้ว ไม่เก็บ" : direct ? "ไม่เก็บ" : "บิลเอเจ้น ไม่เก็บ";
      // VIP: the customer pays it himself → already inside the amount when we collect, otherwise taken on its own
      const vipSelf = !!f.vip && (f.vipPay === "customer" || direct);
      const vip = !f.vip ? null : vipSelf ? (collecting ? { collect: 0, note: "ลค.จ่ายเอง · รวมในค่าบริการแล้ว" } : { collect: VIP_FEE, note: "ลค.จ่ายเอง" }) : { collect: 0, note: "บิลเอเจ้น ไม่เก็บ" };
      const ov = overstayInfo(f.arrivalDate, f.admittedUntil, f.visaType, meta.date, holidays, true);
      const fineAmt = ov?.fine ?? 0;
      const fine = fineAmt <= 0 ? null : f.finePay === "agent" && !direct ? { collect: 0, note: `${ov!.days} วัน ${fineAmt.toLocaleString()} · บิลเอเจ้น` } : { collect: fineAmt, note: `${ov!.days} วัน · ลค.จ่ายเอง` };
      const received = f.paidHow === "cash" || f.paidHow === "transfer";
      return {
        order: num.get(p.id) ?? p.order, name: [f.lastName, f.firstName].filter(Boolean).join(" ").toUpperCase(), cn: f.chineseName ?? "", agent: f.subAgent ? `↳ ${f.subAgent}` : "", main: String(f.agent ?? "").trim() || DIRECT_CUSTOMER,
        base: amount, baseNote, vip: vip && vip.collect === 0 && vipSelf && collecting ? { collect: 0, note: "ลค.จ่ายเอง · รวมแล้ว" } : vip, fine,
        total: amount + (vip?.collect ?? 0) + (fine?.collect ?? 0),
        got: received ? Number(f.paidAmount || f.amount) || 0 : 0, gotHow: received ? HOW[f.paidHow] ?? "" : "",
        group: groups.of.get(p.id)?.letter ?? "", hold: f.pay === "hold",
      };
    });
    const html = collectSheetHtml(lines, { date: meta.date, office: OFFICES[meta.office].label });
    window.open(URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" })), "_blank");
  }

  async function agentExcel() {
    try { downloadBlob(await buildAgentExcel(active, meta.date, OFFICES[meta.office].label), `agents_${meta.date.replace(/\//g, "")}_${meta.jobType}.xlsx`); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  // ---------- bill history ----------
  type BillRow = { id: string; createdAt: string; date: string; office: string; amount: number; customers: { en: string; cn: string; pp: string }[] };
  const [showBills, setShowBills] = useState(false);
  const [billQuery, setBillQuery] = useState("");
  const [bills, setBills] = useState<BillRow[] | null>(null);
  async function searchBills(q: string) {
    setBills(null);
    const r = await fetch(`/api/bills?q=${encodeURIComponent(q)}`, { cache: "no-store" });
    setBills(r.ok ? ((await r.json()) as { bills: BillRow[] }).bills : []);
  }
  function reopenBill(b: BillRow) {
    const fake = b.customers.map((c, i) => ({ id: String(i), order: i + 1, createdAt: 0, files: [], fields: { ...EMPTY_FIELDS, firstName: c.en.split(" ").slice(0, -1).join(" ") || c.en, lastName: c.en.split(" ").slice(-1)[0] || "", chineseName: c.cn, passportNo: c.pp } })) as Person[];
    window.open(billUrl(fake, b.amount), "_blank");
  }

  // the same people the "Excel TM30" button would export, per batch — handed to the TM.30 bot panel
  function tm30BotGroups() {
    return groupsFor((p) => !!p.fields.firstName && !!p.fields.passportNo && (!isRun || p.fields.run === "RUN30")).map((b) => ({ tag: tagOf(b), people: b.people }));
  }
  // the bot filed receipts on the server → pull them onto the cards (retry while a save of ours is in flight)
  function pullTm30Receipts(attempt = 0) {
    store.refreshFromServer().then((res) => {
      if (res) setPeople(res.people);
      else if (attempt < 3) window.setTimeout(() => pullTm30Receipts(attempt + 1), 4000);
    }).catch(() => {});
  }

  async function excelTm30() {
    // on the visa-run board only people going on to the 30-day extension need a TM.30
    const groups = groupsFor((p) => !!p.fields.firstName && !!p.fields.passportNo && (!isRun || p.fields.run === "RUN30"));
    if (!groups.length) { setError(isRun ? "ยังไม่มีคน 'ไปต่อ 30 วัน' ที่มีชื่อและเลขพาสปอร์ต (run อย่างเดียวไม่ต้องทำ TM30)" : "ยังไม่มีคนที่มีชื่อและเลขพาสปอร์ต"); return; }
    try {
      for (const b of groups) {
        const blob = await buildTm30Excel(b.people, plusDaysDdmmyyyy(10));
        downloadBlob(blob, `TM30_${meta.date.replace(/\//g, "")}_${b.people.length}คน${tagOf(b)}.xls`);
        if (groups.length > 1) await pause(400);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function dayZip() {
    if (!people.length) return;
    setWorking(true); setStatus("กำลังสร้าง zip โฟลเดอร์…");
    try {
      const sheet = await photoSheet();
      const summary = summaryBlob ?? (await makeSummary().catch(() => null));
      const cars = isRun ? await makeCarCards().catch(() => []) : [];
      const report = await makeExpiryReport().catch(() => null);
      if (report) cars.push({ name: "expiry-report.png", blob: report });
      if (summaryAgents.length > 1) cars.push(...(await makeAgentSummaries().catch(() => [])));
      // one zip per batch of BATCH people; the day-level extras (photo sheet,
      // summary, car cards, report) ride along in the first zip only
      for (const b of selBatches) {
        if (allBatches.length > 1) setStatus(`กำลังสร้าง zip ชุด ${b.k + 1}…`);
        const extras = b.k === 0 ? { photoSheet: sheet ?? undefined, summary: summary ?? undefined, cars } : { cars: [] };
        const blob = await buildDayZip(b.people, meta, extras);
        downloadBlob(blob, `${meta.date.replace(/\//g, "")}_${meta.jobType}${tagOf(b)}.zip`);
        if (selBatches.length > 1) await pause(600);
      }
      setStatus("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  }

  async function clearDay() {
    if (!window.confirm(`ลบข้อมูลวัน ${meta.date} ของ ${OFFICES[meta.office].label} ทั้งหมดออกจากเซิร์ฟเวอร์? (หน้างานอื่นในวันเดียวกันไม่กระทบ)`)) return;
    await clearDayRemote(meta.date);
    setPeople([]);
    setStatus("");
    listDays().then(setDays);
  }

  // ---------- file moves ----------
  function moveFile(fromId: string, fileId: string, toId: string) {
    const from = peopleRef.current.find((p) => p.id === fromId);
    const to = peopleRef.current.find((p) => p.id === toId);
    if (!from || !to || fromId === toId) return;
    const f = from.files.find((x) => x.id === fileId);
    if (!f) return;
    upsertPerson({ ...from, files: from.files.filter((x) => x.id !== fileId) });
    upsertPerson({ ...to, files: [...to.files, f] });
  }

  // ---------- render ----------
  const collect = active.filter((p) => p.fields.pay === "collect");
  const collectSum = collect.reduce((s, p) => s + (Number(p.fields.amount) || 0), 0);
  const receivedSum = collect.reduce((s, p) => s + ((p.fields.paidHow === "cash" || p.fields.paidHow === "transfer") ? (Number(p.fields.paidAmount || p.fields.amount) || 0) : 0), 0);
  const pendingCount = collect.filter((p) => (p.fields.paidHow ?? "pending") === "pending").length;
  const waitingCount = collect.filter((p) => p.fields.paidHow === "waiting").length;
  const pay = payGroups(people);   // customers who pay in one lump (factory groups)

  if (fieldMode) {
    const accent = OFFICES[meta.office].summaryAccent;
    const PAY: { k: PersonFields["paidHow"]; label: string; on: string }[] = [
      { k: "cash", label: "💵 เงินสด", on: "bg-emerald-600 text-white" },
      { k: "transfer", label: "📲 โอน", on: "bg-sky-600 text-white" },
      { k: "waiting", label: "🕓 รอโอน", on: "bg-violet-600 text-white" },
      { k: "agent", label: "🏢 เอเจนซี่", on: "bg-indigo-600 text-white" },
      { k: "pending", label: "⏳ ยังไม่จ่าย", on: "bg-amber-500 text-white" },
    ];
    return (
      <div className="mx-auto w-full max-w-7xl px-3 py-4 sm:px-6">
        <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-xl px-3 py-1.5 text-lg font-extrabold text-white" style={{ background: accent }}>{OFFICES[meta.office].emoji} {OFFICES[meta.office].label}</span>
            <div className="flex items-center gap-1">
              <button type="button" className={btnCls + " px-2"} onClick={() => shiftDay(-1)}>◀</button>
              <span className="rounded-lg bg-white px-3 py-1.5 text-base font-bold text-slate-900 ring-1 ring-slate-300">{meta.date}</span>
              <button type="button" className={btnCls + " px-2"} onClick={() => shiftDay(1)}>▶</button>
            </div>
            <select value={meta.office} onChange={(e) => changeOffice(e.target.value as OfficeId)} className={inputCls + " w-40 text-sm"}>
              {OFFICE_IDS.map((id) => <option key={id} value={id}>{OFFICES[id].label}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-2 text-sm">
            {status && <span className="text-slate-500">{status}</span>}
            <button type="button" onClick={() => setField(false)} className={btnCls}>🖥 โหมดเต็ม</button>
          </div>
        </header>

        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded-lg bg-slate-900 px-3 py-1 font-bold text-white">👥 {active.length} คน</span>
          <span className="rounded-lg bg-emerald-50 px-3 py-1 font-semibold text-emerald-900">✅ มาแล้ว {active.filter((p) => p.arrived).length}/{active.length}</span>
          {collect.length > 0 && <span className="rounded-lg bg-amber-50 px-3 py-1 font-semibold text-amber-900">💰 ต้องเก็บ {collect.length} คน · {collectSum.toLocaleString()} บาท</span>}
          {collect.length > 0 && <span className="rounded-lg bg-sky-50 px-3 py-1 font-semibold text-sky-900">รับแล้ว {receivedSum.toLocaleString()} บาท</span>}
          {pendingCount > 0 && <span className="rounded-lg bg-red-50 px-3 py-1 font-semibold text-red-900">⏳ ค้าง {pendingCount} คน</span>}
          {waitingCount > 0 && <span className="rounded-lg bg-violet-50 px-3 py-1 font-semibold text-violet-900">🕓 รอโอน {waitingCount} คน</span>}
          {active.some((p) => p.fields.pay === "hold") && <span className="rounded-lg bg-violet-600 px-3 py-1 font-semibold text-white">🔒 hold พาสปอร์ต {active.filter((p) => p.fields.pay === "hold").length} คน (รอเอเจนซี่ยืนยันโอน)</span>}
        </div>
        {error && <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {!loaded && loadingPreview}

        {/* groups that pay in one lump: one tap marks everyone still unpaid */}
        {pay.groups.length > 0 && (
          <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {pay.groups.map((g) => {
              const left = unpaidOf(g);
              const leftSum = left.reduce((s, x) => s + (Number(x.fields.amount) || 0), 0);
              const total = g.members.reduce((s, x) => s + (Number(x.fields.amount) || 0), 0);
              return (
                <div key={g.key} className={`rounded-2xl border-2 p-3 ${left.length ? "border-pink-300 bg-pink-50" : "border-emerald-300 bg-emerald-50"}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-pink-500 px-2.5 py-1 text-sm font-extrabold text-white">กลุ่ม {g.letter}</span>
                    <span className="font-bold text-slate-900">{g.label}</span>
                    <span className="text-sm text-slate-600">{g.members.length} คน · รวม {total.toLocaleString()}</span>
                    {g.members.filter((m) => extraOf(m.fields) > 0).map((m) => <span key={m.id} className="rounded-lg bg-amber-200 px-2 py-0.5 text-sm font-bold text-amber-900">➕ ฝากเก็บเพิ่ม {extraOf(m.fields).toLocaleString()}{m.fields.extraNote ? ` · ${m.fields.extraNote}` : ""}</span>)}
                    <span className={`ml-auto text-lg font-extrabold ${left.length ? "text-red-700" : "text-emerald-700"}`}>{left.length ? `ค้าง ${leftSum.toLocaleString()}` : "✅ ครบแล้ว"}</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-600">เลข {g.members.map((m) => String(m.order).padStart(2, "0")).join(" · ")}{left.length && left.length < g.members.length ? ` — ยังไม่จ่าย: ${left.map((m) => String(m.order).padStart(2, "0")).join(" · ")}` : ""}</div>
                  {left.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      <button type="button" onClick={() => left.forEach((m) => setPaidHow(m, "cash"))} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white">💵 รับเงินสดทั้งกลุ่ม ({left.length} คน)</button>
                      <button type="button" onClick={() => left.forEach((m) => setPaidHow(m, "transfer"))} className="rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-semibold text-white">📲 โอนทั้งกลุ่ม</button>
                      <button type="button" onClick={() => left.forEach((m) => setPaidHow(m, "waiting"))} className={btnCls}>🕓 รอโอน</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {people.map((p) => {
            const f = p.fields;
            const amount = Number(f.amount) || 0;
            const ghost = !!p.movedTo;
            const grp = pay.of.get(p.id);
            return (
              <div key={p.id} className={`relative flex gap-3 rounded-2xl border p-3 shadow-sm ${p.cancelled ? "border-red-200 bg-red-50/60 opacity-70" : p.arrived ? "border-emerald-300 bg-emerald-50/60" : "border-slate-200 bg-white"} ${ghost ? "opacity-50" : ""}`}>
                <div className="relative shrink-0">
                  <SummaryPhoto person={p} />
                  <span className="absolute -left-2 -top-2 inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-extrabold text-white shadow" style={{ background: accent }}>{String(p.order).padStart(2, "0")}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-lg font-bold leading-tight text-slate-900">{[f.lastName, f.firstName].filter(Boolean).join(" ") || "—"}</div>
                  <div className="text-xl leading-tight text-slate-900">{f.chineseName || "\u00a0"}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1 text-xs">
                    {f.vip && <span className="rounded bg-yellow-300 px-2 py-0.5 font-extrabold text-yellow-900">👑 VIP +500{f.vipPay === "customer" ? " · ลูกค้าจ่ายเอง" : ""}</span>}
                    {f.transfer && <span className="rounded bg-sky-200 px-2 py-0.5 font-extrabold text-sky-900">📕 ย้ายเล่ม</span>}
                    {grp && <span className="rounded bg-pink-500 px-2 py-0.5 font-extrabold text-white">กลุ่ม {grp.letter}</span>}
                    {f.agent && <span className="rounded bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-900">🏢 {f.agent}</span>}
                    {isRun && <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">{f.run === "RUN30" ? "🐰 run+30" : "run"}</span>}
                    {ghost && <span className="rounded bg-blue-50 px-2 py-0.5 font-semibold text-blue-900">➡ เลื่อนไป {p.movedTo}</span>}
                  </div>
                  <div className="mt-1 text-base font-extrabold">
                    {f.pay === "collect" && amount > 0 ? <span className="text-red-700">💰 เก็บ {amount.toLocaleString()} บาท</span>
                      : f.pay === "paid" ? <span className="text-emerald-700">✅ จ่ายแล้ว</span>
                      : f.pay === "hold" ? <span className="text-violet-800">🔒 รอโอน — hold พาสปอร์ตไว้ก่อน</span>
                      : <span className="text-slate-400">ไม่เก็บ</span>}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    <button type="button" onClick={() => toggleArrived(p)} className={p.arrived ? "rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white" : btnCls}>{p.arrived ? "✅ มาแล้ว" : "☐ มาแล้ว?"}</button>
                    <button type="button" onClick={() => patchPerson(p.id, (x) => ({ ...x, fields: { ...x.fields, vip: !x.fields.vip } }))} className={p.fields.vip ? "rounded-lg bg-yellow-400 px-3 py-1.5 text-sm font-extrabold text-yellow-950" : btnCls} title="VIP จ่ายเพิ่ม 500">👑{p.fields.vip ? " VIP" : ""}</button>
                    {p.fields.vip && <button type="button" onClick={() => patchPerson(p.id, (x) => ({ ...x, fields: { ...x.fields, vipPay: x.fields.vipPay === "customer" ? "agent" : "customer" } }))} className={p.fields.vipPay === "customer" ? "rounded-lg bg-emerald-200 px-2 py-1.5 text-xs font-bold text-emerald-900" : "rounded-lg bg-yellow-100 px-2 py-1.5 text-xs font-bold text-yellow-900"} title="ค่า VIP 500 เก็บจากใคร — กดเพื่อสลับ">{p.fields.vipPay === "customer" ? "VIP: ลูกค้าจ่ายเอง" : "VIP: บิลเอเย่นต์"}</button>}
                    <button type="button" onClick={() => toggleCancelled(p)} className={p.cancelled ? "rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white" : btnCls}>{p.cancelled ? "🚫 ไม่มา" : "ไม่มา"}</button>
                  </div>
                  {f.pay === "collect" && amount > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {PAY.map((o) => (
                        <button key={o.k} type="button" onClick={() => setPaidHow(p, o.k)} className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${(f.paidHow ?? "pending") === o.k ? o.on : "bg-white text-slate-700 ring-1 ring-slate-300"}`}>{o.label}</button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {loaded && !people.length && <div className="py-10 text-center text-slate-500">ยังไม่มีคนในวันนี้ — เปิด "โหมดเต็ม" เพื่อลงรูป</div>}

        {/* live summary — updates as people are ticked; one tap sends the agent's own sheet */}
        {people.length > 0 && (
          <div className="mt-6">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-700">📸 Summary สด (อัปเดตตามที่ติ๊ก)</h2>
              <button type="button" onClick={() => setSummaryAgent("")} className={`rounded-full px-3 py-0.5 text-xs ${!summaryAgent ? "bg-indigo-600 text-white" : "border border-slate-300 bg-white text-slate-700"}`}>ทุกคน</button>
              {summaryAgents.map((a) => (
                <button key={a} type="button" onClick={() => setSummaryAgent(a)} className={`rounded-full px-3 py-0.5 text-xs ${summaryAgent === a ? "bg-indigo-600 text-white" : "border border-slate-300 bg-white text-slate-700"}`}>
                  🏢 {a} · มาแล้ว {active.filter((p) => p.fields.agent === a && p.arrived).length}/{active.filter((p) => p.fields.agent === a).length}
                </button>
              ))}
              <button onClick={downloadMoneySheet} disabled={working || !moneyPeople.length} className="ml-auto rounded-lg bg-pink-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-pink-600 disabled:cursor-not-allowed disabled:bg-slate-300" title="รูปเฉพาะคนที่ต้องเก็บเงินหน้างาน ตัวใหญ่ อ่านได้ไม่ต้องซูม">💰 รูปเก็บเงิน ({moneyPeople.length})</button>
              <button onClick={sendMoneySheetToLine} disabled={working || !!lineBusy || !moneyPeople.length} className={btnCls}>💰 → LINE</button>
              <button onClick={sendSummaryToLine} disabled={working || !!lineBusy} className={btnCls}>📲 → LINE</button>
              <button onClick={downloadSummary} disabled={working} className={btnPrimaryCls}>⬇ ส่งรูป Summary{summaryAgent ? ` · ${summaryAgent}` : ""}</button>
            </div>
            <div className="overflow-auto rounded-2xl ring-1 ring-slate-200">
              <SummarySheet ref={summaryRef} people={summaryAgent ? people.filter((p) => p.fields.agent === summaryAgent) : people} meta={meta} mode={mode} agentFilter={summaryAgent} />
            </div>
            {moneySheetOn && (
              <div style={{ position: "absolute", left: -20000, top: 0 }}>
                <MoneySheet ref={moneySheetRef} people={people} meta={meta} mode={mode} />
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{isRun ? "🚗 Visa Run" : "งานวันนี้"}{" "}<button type="button" onClick={() => setField(true)} className="ml-2 align-middle rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white" title="หน้าย่อสำหรับคนหน้างาน: รูป ชื่อ เอเจนซี่ ยอดเก็บ มาแล้ว/จ่ายแล้ว/ไม่มา">👷 โหมดหน้างาน</button></h1>
          <p className="text-sm text-slate-600">{isRun ? "โยนรูปลูกค้าวีซ่ารันลงทีเดียว → แยกคน อ่านข้อมูล จัดคนลงรถ ทำการ์ดรถ summary และ TM7 เฉพาะคนไปต่อ 30 วัน" : "โยนรูปจาก LINE ทั้งวันลงทีเดียว → ระบบแยกคน อ่านข้อมูล ทำฟอร์ม ทำ Excel TM30 และโฟลเดอร์ให้"}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="block">
            <span className="mb-1 block text-xs text-slate-500">วันที่ยื่น</span>
            <div className="flex items-center gap-1">
              <button type="button" className={btnCls + " px-2"} title="วันก่อนหน้า" onClick={() => shiftDay(-1)}>◀</button>
              <input value={meta.date} onChange={(e) => setMeta((m) => ({ ...m, date: formatDateMask(e.target.value) }))} onBlur={(e) => commitDate(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") commitDate((e.target as HTMLInputElement).value); }} className={inputCls + " w-32 text-center"} placeholder="DD/MM/YYYY" />
              <button type="button" className={btnCls + " px-2"} title="วันถัดไป" onClick={() => shiftDay(1)}>▶</button>
              <button type="button" className={btnCls + " px-2"} title="เลือกจากปฏิทิน" onClick={openCalendar}>📅</button>
              <input ref={calendarRef} type="date" value={toIso(meta.date)} onChange={(e) => { const v = fromIso(e.target.value); if (v) commitDate(v); }} className="sr-only" tabIndex={-1} aria-hidden />
            </div>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-slate-500">ชื่อโฟลเดอร์</span>
            <input value={meta.jobType} onChange={(e) => updateMeta({ jobType: e.target.value.toUpperCase() })} className={inputCls + " w-24"} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-slate-500">หน้างาน / ด่าน</span>
            <select value={meta.office} onChange={(e) => changeOffice(e.target.value as OfficeId)} className={inputCls + " w-44 font-semibold"} style={{ borderColor: OFFICES[meta.office].summaryAccent, color: OFFICES[meta.office].summaryAccent }}>
              {OFFICE_IDS.map((id) => <option key={id} value={id}>{OFFICES[id].label}</option>)}
            </select>
            <span className="mt-0.5 block text-[10px] text-slate-400">{OFFICES[meta.office].pages}</span>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-slate-500">วันที่ขอต่อ</span>
            <input value={meta.extensionDays} onChange={(e) => updateMeta({ extensionDays: e.target.value })} className={inputCls + " w-16"} />
          </label>
          {isRun && (
            <>
              <label className="block">
                <span className="mb-1 block text-xs text-slate-500">รอบ</span>
                <select value={meta.slot || "morning"} onChange={(e) => updateMeta({ slot: e.target.value })} className={inputCls + " w-24"}>
                  {RUN_SLOTS.map((s) => <option key={s.id} value={s.id}>{s.th}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-slate-500">เที่ยวบิน</span>
                <input value={meta.flight || ""} onChange={(e) => updateMeta({ flight: e.target.value.toUpperCase() })} className={inputCls + " w-24"} placeholder="DD102" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-slate-500">เครื่องลง</span>
                <input value={meta.landTime || ""} onChange={(e) => updateMeta({ landTime: formatTimeMask(e.target.value) })} className={inputCls + " w-20 text-center"} placeholder="10:00" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-slate-500">กลับถึงสนามบินก่อน</span>
                <input value={meta.returnBy || ""} onChange={(e) => updateMeta({ returnBy: formatTimeMask(e.target.value) })} className={inputCls + " w-20 text-center"} placeholder="18:45" />
              </label>
            </>
          )}
        </div>
      </header>

      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-slate-500">วันที่มีข้อมูลในสัปดาห์นี้:</span>
        {days.length === 0 && <span className="text-slate-400">— ยังไม่มี —</span>}
        {days.map((d) => {
          const label = `${d.date.slice(0, 2)}/${d.date.slice(2, 4)}/${d.date.slice(4)}`;
          const active = label === meta.date;
          return <button key={d.date} type="button" onClick={() => commitDate(label)} className={`rounded-full border px-2.5 py-0.5 ${active ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>{label}</button>;
        })}
        <span className={`ml-auto ${saveState.startsWith("บันทึกไม่") ? "text-red-600" : "text-slate-400"}`}>{saveState}</span>
        <a href="/api/day/debug" target="_blank" className="text-[10px] text-slate-300 hover:text-slate-500" title="ทดสอบที่เก็บไฟล์">ตรวจที่เก็บ</a>
      </div>

      <DropZone onFiles={handleFiles} disabled={working || !loaded} />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-slate-700">
          <span className="font-semibold">{active.length}</span> คน{people.some((p) => p.cancelled) && <span className="text-slate-400"> · ไม่มา {people.filter((p) => p.cancelled).length}</span>}{people.some((p) => p.movedTo) && <span className="text-slate-400"> · เลื่อนวัน {people.filter((p) => p.movedTo).length}</span>}
          {collect.length > 0 && <span className="ml-3 rounded bg-yellow-100 px-2 py-0.5 text-yellow-900">แผนเก็บ {collect.length} คน {collectSum.toLocaleString()} บาท</span>}
          {collect.length > 0 && <span className="ml-2 rounded bg-emerald-100 px-2 py-0.5 text-emerald-900">รับแล้ว {receivedSum.toLocaleString()} บาท</span>}
          {pendingCount > 0 && <span className="ml-2 rounded bg-red-100 px-2 py-0.5 text-red-900">ค้าง {pendingCount} คน</span>}
          {active.length > 0 && <span className="ml-2 rounded bg-emerald-50 px-2 py-0.5 text-emerald-900">✅ มาแล้ว {active.filter((p) => p.arrived).length}/{active.length}</span>}
          {isRun && active.length > 0 && <span className="ml-2 rounded bg-indigo-50 px-2 py-0.5 text-indigo-900">🚗 {carsInUse.length} คัน{unassigned.length ? ` · ยังไม่ลงรถ ${unassigned.length}` : ""} · ไปต่อ 30 วัน {active.filter((p) => p.fields.run === "RUN30").length}</span>}
          {(() => { const n = active.filter((p) => officeWarnings(meta.office, p.fields, { isRun, year: meta.date.slice(-4) }).some((w) => w.level === "stop")).length; return n > 0 ? <span className="ml-2 rounded bg-red-600 px-2 py-0.5 font-bold text-white">⛔ ติดเกณฑ์ด่าน {n} คน</span> : null; })()}
          {status && <span className="ml-3 text-slate-500">{status}</span>}
        </div>
        {picking && (
          <div className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm">
            <span className="font-semibold text-emerald-900">☑ ทำเอกสารเฉพาะที่เลือก {pickedPeople.length} คน</span>
            <span className="text-xs text-emerald-800">ปุ่ม TM7 ทุกคน · Excel TM30 · แผ่น A4 รูป · zip จะออกเฉพาะคนที่ติ๊ก — ไฟล์เดียว</span>
            <button type="button" onClick={() => setPicked(new Set())} className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-emerald-900 ring-1 ring-emerald-300">ยกเลิกการเลือก</button>
          </div>
        )}
        {!picking && active.some((p) => !p.tm7Pdf && needsTm7(p)) && active.some((p) => p.tm7Pdf) && (
          <div className="mb-2 text-xs text-slate-600">
            💡 มีคนที่ยังไม่มี TM7 อยู่ {active.filter((p) => !p.tm7Pdf && needsTm7(p)).length} คน —{" "}
            <button type="button" onClick={() => setPicked(new Set(active.filter((p) => !p.tm7Pdf && needsTm7(p)).map((p) => p.id)))} className="font-semibold text-indigo-700 underline">เลือกเฉพาะคนที่ยังไม่มี TM7</button>
          </div>
        )}
        {allBatches.length > 1 && !picking && (
          <div className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm">
            <span className="font-semibold text-amber-900">📦 ทำเอกสารชุด:</span>
            {allBatches.map((b) => (
              <button key={b.k} type="button" onClick={() => setBatchSel(b.k)} className={`rounded-full px-3 py-1 text-xs font-semibold ${batchSel === b.k ? "bg-amber-600 text-white" : "bg-white text-amber-900 ring-1 ring-amber-300"}`}>
                ชุด {b.k + 1} · คน {String(b.from).padStart(2, "0")}–{String(b.to).padStart(2, "0")}
              </button>
            ))}
            <button type="button" onClick={() => setBatchSel("all")} className={`rounded-full px-3 py-1 text-xs font-semibold ${batchSel === "all" ? "bg-amber-600 text-white" : "bg-white text-amber-900 ring-1 ring-amber-300"}`}>ทุกชุด</button>
            <span className="text-xs text-amber-800">ใช้กับ TM7 ทุกคน · Excel TM30 · แผ่น A4 รูป · zip (ชุดละไม่เกิน {BATCH} คน)</span>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button onClick={() => addEmptyPerson()} className={btnCls}>+ เพิ่มคนว่าง</button>
          <button onClick={excelTm30} disabled={working || !people.length} className={btnCls} title={isRun ? "เฉพาะคนที่ไปต่อ 30 วัน" : undefined}>⬇ Excel TM30{isRun ? ` (ต่อ 30 วัน ${active.filter((p) => p.fields.run === "RUN30").length})` : ""}</button>
          {OFFICES[meta.office].generator !== "none" && <button onClick={tm7All} disabled={working || !people.length} className={btnPrimaryCls}>{isRun ? "⬇ TM7 คนไปต่อ 30 วัน (PDF เดียว)" : "⬇ TM7 ทุกคน (PDF เดียว)"}</button>}
          {isRun && <button onClick={() => downloadCarCards("customer")} disabled={working || !people.length} className={btnPrimaryCls} title="มีจุดนัดพบประตู 2 — ส่งให้ลูกค้า">🚗 การ์ดลูกค้า (ทุกคัน)</button>}
          {isRun && <button onClick={() => downloadCarCards("driver")} disabled={working || !people.length} className={btnPrimaryCls} title="ไม่มีจุดนัดพบ รูปหน้าใหญ่ — ส่งให้คนขับ">🧑‍✈️ การ์ดคนขับ (ทุกคัน)</button>}
          {isRun && <button onClick={() => sendCarCardsToLine("driver")} disabled={working || !!lineBusy || !people.length} className={btnCls} title="บอทโพสต์การ์ดคนขับทุกคันเข้ากลุ่ม LINE ของวีซ่ารัน → forward ให้คนขับได้เลย">📲 การ์ดคนขับ → LINE</button>}
          {isRun && <button onClick={() => sendCarCardsToLine("customer")} disabled={working || !!lineBusy || !people.length} className={btnCls} title="บอทโพสต์การ์ดลูกค้าทุกคันเข้ากลุ่ม LINE ของวีซ่ารัน → forward ให้ลูกค้า/เอเจนซี่">📲 การ์ดลูกค้า → LINE</button>}
          <button onClick={downloadExpiryReport} disabled={working || !reportPeople.length} className={btnCls} title="รูปสรุปชื่อ/พาสปอร์ต/วันเข้า/วันหมดอายุ ของคนที่ติ๊ก 📅 — ส่งกลับโรงงาน/เอเจนซี่ตอนเย็น">📅 สรุปหมดอายุ ({reportPeople.length})</button>
          {!isRun && <button onClick={printCollectSheet} disabled={!active.length} className={btnCls} title="ใบพิมพ์สำหรับพนักงานหน้างาน: แต่ละคนต้องเก็บเท่าไร · VIP / ค่าปรับ ลูกค้าจ่ายหรือบิลเอเจ้น · มีช่องเขียนยอดรับจริง">🧾 ใบเก็บเงิน (พิมพ์)</button>}
          {!isRun && <button onClick={printStackCovers} disabled={!active.length} className={btnCls} title="แยกเอกสารตามเอเจ้นต์หลัก ปึกละไม่เกิน 10 คน (เลข 01–10, 11–20 ของเอเจ้นต์นั้น) — ใบปะหน้าบอกว่าแต่ละปึกมีใคร ชื่ออังกฤษ/จีน + ดัชนี A–Z หน้าสุดท้าย">🗂 ใบปะหน้าปึก (แยกเอเจ้นต์)</button>}
          <button onClick={photosAll} disabled={working || !people.length} className={btnPrimaryCls}>✦ ทำรูปพื้นขาวทุกคน</button>
          <button onClick={downloadPhotoSheet} disabled={working || !people.some((p) => p.photo)} className={btnCls}>⬇ แผ่น A4 รูป (PDF)</button>
          <button onClick={downloadSummary} disabled={working || !people.length} className={btnPrimaryCls}>⬇ Summary (PNG){summaryAgent ? ` · ${summaryAgent}` : ""}</button>
          <button onClick={sendSummaryToLine} disabled={working || !!lineBusy || !people.length} className={btnCls} title="บอทโพสต์รูป summary นี้เข้ากลุ่ม LINE ของหน้างานนี้">📲 Summary → LINE</button>
          {summaryAgents.length > 1 && <button onClick={downloadAgentSummaries} disabled={working} className={btnCls} title="ออก summary คนละรูปต่อเอเจนซี่หลัก เห็นเฉพาะลูกค้าของเขา พร้อมโน้ตเอเจนซี่ย่อย">⬇ Summary แยกเอเจนซี่ ({summaryAgents.length})</button>}
          <button onClick={downloadMoneySheet} disabled={working || !moneyPeople.length} className="rounded-lg bg-pink-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-pink-600 disabled:cursor-not-allowed disabled:bg-slate-300" title="รูปเฉพาะคนที่ต้องเก็บเงินหน้างาน ตัวใหญ่ อ่านได้ไม่ต้องซูม — กันหลุดเก็บเงิน">💰 รูปเก็บเงินหน้างาน ({moneyPeople.length})</button>
          <button onClick={sendMoneySheetToLine} disabled={working || !!lineBusy || !moneyPeople.length} className={btnCls} title="บอทโพสต์รูปเก็บเงินเข้ากลุ่ม LINE ของหน้างานนี้">💰 เก็บเงิน → LINE</button>
          <button onClick={collectAll} disabled={working || !people.length} className={btnCls}>฿ รูปเรียกเก็บทุกคน</button>
          <button onClick={() => openBill(active.filter((p) => p.fields.pay === "collect"))} disabled={!active.some((p) => p.fields.pay === "collect")} className={btnCls} title="บิลรวมคนที่ต้องเก็บเงิน (สูงสุด 5 คน)">🧾 บิลรวม</button>
          <button onClick={() => setShowAgents((v) => !v)} disabled={!people.length} className={btnCls} title="สรุปราคาเอเจนซี่/ต้นทุน/กำไรของวันนี้">Σ สรุปเอเจนซี่</button>
          {isRun && <button onClick={runDaySheet} disabled={working || !people.length} className={btnCls} title="รูปตารางรายคนส่งให้ด่าน — แถบสีตามคันรถ, ต่อ 30 วัน/อยู่เกิน, 🐻, เงินสดที่คนขับเก็บ">📊 ตารางส่งด่าน (PNG)</button>}
          {isRun && <button onClick={runCostSheet} disabled={working || !people.length} className={btnCls} title="ต้นทุนที่ต้องเคลียร์กับด่านวันนี้ — ค่าเหมาต่อหัวตามจำนวนคนในรถ + ต่อ 30 วัน + 🐻 + 🇮🇳 วีซ่าลาว + ค่าปรับ, หักเงินสดที่คนขับเก็บ (ราคาจาก ⚙️ Dashboard)">💰 ต้นทุนด่าน (PNG)</button>}
          <button onClick={() => { setShowBills((v) => !v); if (!showBills) void searchBills(""); }} className={btnCls} title="ค้นบิลย้อนหลัง">🧾 ประวัติบิล</button>
          <button onClick={() => setShowSettings((v) => !v)} className={btnCls} title="ตั้งค่ารูป">⚙</button>
          <button onClick={() => setShowRecover((v) => !v)} className={btnCls} title="ดูทุกอย่างที่เซิร์ฟเวอร์ยังเก็บไว้ของวันนี้ (ทุกหน้างาน + สำเนาเก่า) แล้วดึงกลับมาหน้านี้">🧰 กู้ข้อมูล</button>
          <button onClick={dayZip} disabled={working || !people.length} className={btnCls}>⬇ โฟลเดอร์วันนี้ (zip)</button>
          <button onClick={clearDay} disabled={working} className={btnDangerCls}>ล้างวัน</button>
        </div>
        {/* queue this day's TM.30 batch for the Chrome-extension bot on the home PC; receipts come back onto the cards */}
        {/* VFS: who in the coming days still waits for the VFS system to approve the documents */}
        {loaded && !isRun && meta.office.startsWith("VFS") && (
          <div className="mt-3"><VfsPending tick={people.filter((p) => p.fields.vfsDoc).length * 1000 + people.length} /></div>
        )}
        {loaded && (
          <div className="mt-3">
            <Tm30BotPanel
              ns={isRun ? "run" : "days"}
              date={meta.date}
              office={meta.office}
              officeLabel={OFFICES[meta.office].label}
              getGroups={tm30BotGroups}
              disabled={working || !people.length}
              onFiled={pullTm30Receipts}
              onError={setError}
            />
          </div>
        )}
      </div>

      {showAgents && (
        <div className="mt-3 rounded-2xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b>สรุปเอเจนซี่ วันที่ {meta.date} — {OFFICES[meta.office].label}</b>
            <button onClick={agentExcel} className={btnCls}>⬇ Excel เรียกเก็บเอเจนซี่</button>
          </div>
          <div className="mt-3 space-y-3">
            {agentGroups.map(([agent, list]) => {
              const price = list.reduce((s, p) => s + num(p.fields.agentPrice), 0);
              const cost = list.reduce((s, p) => s + num(p.fields.cost), 0);
              const received = list.reduce((s, p) => s + ((p.fields.paidHow === "cash" || p.fields.paidHow === "transfer") ? num(p.fields.paidAmount || p.fields.amount) : 0), 0);
              const invoice = Math.max(0, price - received);
              return (
                <div key={agent} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold">{agent} <span className="font-normal text-slate-500">({list.length} คน)</span></span>
                    <span className="text-xs">ราคาเอเจนซี่ <b>{price.toLocaleString()}</b> − ลูกค้าจ่ายเราตรง <b>{received.toLocaleString()}</b> = <b className="rounded bg-indigo-100 px-1.5 py-0.5 text-indigo-900">เรียกเก็บเอเจนซี่ {invoice.toLocaleString()}</b> · ต้นทุน {cost.toLocaleString()} · กำไร <b className={price - cost < 0 ? "text-red-600" : "text-emerald-700"}>{(price - cost).toLocaleString()}</b></span>
                  </div>
                  <table className="mt-2 w-full text-xs">
                    <tbody>
                      {list.map((p) => (
                        <tr key={p.id} className="border-t border-slate-100">
                          <td className="py-1 w-8 text-slate-400">{String(p.order).padStart(2, "0")}</td>
                          <td>{[p.fields.lastName, p.fields.firstName].filter(Boolean).join(" ")} {p.fields.chineseName}</td>
                          <td className="text-slate-500">{({ pending: "⏳", cash: "💵 เงินสด", transfer: "📲 โอน", waiting: "🕓 รอโอน", agent: "🏢 เอเจนซี่", none: "" } as Record<string, string>)[p.fields.paidHow ?? "none"]}</td>
                          <td className="text-right">{num(p.fields.agentPrice).toLocaleString()}</td>
                          <td className="text-right text-slate-500">−{num(p.fields.cost).toLocaleString()}</td>
                          <td className="text-slate-500">{p.fields.costNote}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-slate-500">รวมทั้งวัน: ราคาเอเจนซี่ {active.reduce((s, p) => s + num(p.fields.agentPrice), 0).toLocaleString()} · ต้นทุน {active.reduce((s, p) => s + num(p.fields.cost), 0).toLocaleString()} · กำไร {(active.reduce((s, p) => s + num(p.fields.agentPrice) - num(p.fields.cost), 0)).toLocaleString()} บาท</p>
        </div>
      )}

      {showBills && (
        <div className="mt-3 rounded-2xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            <input value={billQuery} onChange={(e) => setBillQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void searchBills(billQuery); }} placeholder="ค้นชื่อ / ชื่อจีน / เลขพาสปอร์ต" className={inputCls + " w-72"} />
            <button onClick={() => void searchBills(billQuery)} className={btnCls}>ค้นหา</button>
            <span className="text-xs text-slate-500">บิลที่เคยกดออกจากหน้านี้ เก็บไว้ 1 ปี — กด "เปิดบิล" เพื่อออกใบเดิมให้ลูกค้าอีกครั้ง</span>
          </div>
          <div className="mt-3 max-h-72 overflow-auto">
            {bills === null && <p className="text-xs text-slate-400">กำลังค้นหา…</p>}
            {bills && bills.length === 0 && <p className="text-xs text-slate-400">ไม่พบ</p>}
            {bills && bills.length > 0 && (
              <table className="w-full text-xs">
                <thead><tr className="text-left text-slate-500"><th className="py-1">วันที่</th><th>หน้างาน</th><th>ลูกค้า</th><th className="text-right">บาท</th><th></th></tr></thead>
                <tbody>
                  {bills.map((b) => (
                    <tr key={b.id} className="border-t border-slate-100">
                      <td className="py-1 whitespace-nowrap">{b.date}</td>
                      <td>{OFFICES[b.office as OfficeId]?.short ?? b.office}</td>
                      <td>{b.customers.map((c) => `${c.en}${c.cn ? ` ${c.cn}` : ""} (${c.pp})`).join(", ")}</td>
                      <td className="text-right">{b.amount.toLocaleString()}</td>
                      <td className="text-right"><button onClick={() => reopenBill(b)} className={btnCls + " px-2 py-0.5"}>เปิดบิล</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {showRecover && (
        <RecoverPanel
          ns={isRun ? "run" : "days"}
          date={meta.date}
          office={meta.office}
          currentIds={new Set(people.map((p) => p.id))}
          onImportRef={async (ref, target) => {
            if (target && target !== meta.office) { await store.importRefTo(ref as PersonRef, target); return; }
            const p = await store.importRef(ref as PersonRef); setPeople((prev) => [...prev.filter((x) => x.id !== p.id), p]);
          }}
          onImportFiles={async (paths) => { const files = await store.fetchFiles(paths); await handleFiles(files); }}
          onClose={() => setShowRecover(false)}
        />
      )}
      {showSettings && (
        <div className="mt-3 grid gap-3 rounded-2xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-200 lg:grid-cols-3">
          <div className="flex gap-3 lg:col-span-3">
            <label className="block">
              <span className="mb-1 block text-xs text-slate-500">AI สร้างรูป</span>
              <select value={photoSettings.provider} onChange={(e) => updatePhotoSettings({ provider: e.target.value as PhotoSettings["provider"] })} className={inputCls}>
                <option value="openai">OpenAI</option><option value="gemini">Gemini (gemini-2.5-flash-image)</option>
              </select>
            </label>
            {photoSettings.provider === "openai" && (
              <label className="block">
                <span className="mb-1 block text-xs text-slate-500">โมเดล</span>
                <select value={photoSettings.model} onChange={(e) => updatePhotoSettings({ model: e.target.value })} className={inputCls}>
                  <option>gpt-image-1.5</option><option>gpt-image-2</option><option>chatgpt-image-latest</option><option>gpt-image-1-mini</option>
                </select>
              </label>
            )}
            <p className="self-end text-xs text-slate-500">ต้องมี OPENAI_API_KEY ใน Vercel (Preview + Production)</p>
          </div>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">Prompt กรณีมีเซลฟี่</span>
            <textarea rows={5} value={photoSettings.promptSelfie} onChange={(e) => updatePhotoSettings({ promptSelfie: e.target.value })} className={inputCls} /></label>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">Prompt กรณีใช้รูปพาสปอร์ต — {"{เสื้อผ้า}"} จะถูกสุ่มแทน</span>
            <textarea rows={5} value={photoSettings.promptPassport} onChange={(e) => updatePhotoSettings({ promptPassport: e.target.value })} className={inputCls} /></label>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">วันหยุดราชการ (DD/MM/YYYY บรรทัดละวัน) — ใช้คำนวณค่าปรับ overstay: หมดวันหยุดแล้วมาต่อวันทำการถัดไปไม่เสียค่าปรับ</span>
            <textarea rows={5} value={holidays.join("\n")} onChange={(e) => { const list = e.target.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean); setHolidays(list); saveHolidays(list); }} className={inputCls} /></label>
          <label className="block"><span className="mb-1 block text-xs text-slate-500">รายการเสื้อผ้า (บรรทัดละแบบ)</span>
            <textarea rows={5} value={photoSettings.clothes} onChange={(e) => updatePhotoSettings({ clothes: e.target.value })} className={inputCls} /></label>
        </div>
      )}

      {error && <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {/* off-screen visa-run day table for the checkpoint partner, mounted only while being captured */}
      {runSheetRows && (
        <div style={{ position: "absolute", left: -20000, top: 0 }}>
          <RunDaySheet ref={runSheetRef} rows={runSheetRows} date={meta.date} />
        </div>
      )}
      {moneySheetOn && (
        <div style={{ position: "absolute", left: -20000, top: 0 }}>
          <MoneySheet ref={moneySheetRef} people={people} meta={meta} mode={mode} />
        </div>
      )}
      {costSheet && (
        <div style={{ position: "absolute", left: -20000, top: 0 }}>
          <RunCostSheet ref={costSheetRef} rows={costSheet.rows} date={meta.date} pricing={costSheet.pricing} />
        </div>
      )}
      {/* off-screen "amount to collect" card, mounted only while being captured */}
      {collectTarget && (
        <div style={{ position: "absolute", left: -20000, top: 0 }}>
          <CollectCard ref={collectRef} person={collectTarget} meta={meta} run={isRun} />
        </div>
      )}

      <div className="mt-6 space-y-4">
        {!loaded && preview.length > 0 && loadingPreview}
        {loaded && people.length === 0 && (
          <p className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">ยังไม่มีลูกค้าวันนี้ — ลากรูปลงด้านบน</p>
        )}
        {/* newest first on screen: the person just dropped in sits right under
            the drop zone for OCR checking; numbering (order), summary, Excel and
            PDFs keep the original 01, 02, … sequence */}
        {[...people].reverse().map((p) => (
          <PersonCard
            key={p.id}
            seen={seenMap[seenKey(p.fields.passportNo)]}
            person={p}
            people={people}
            meta={meta}
            onChange={(next) => upsertPerson(next)}
            onRemove={() => removePerson(p.id)}
            onTm7={() => tm7One(p)}
            onTm7Line={() => tm7ToLine(p)}
            lineBusy={lineBusy === p.id}
            onPhoto={() => photoOne(p)}
            onCollect={() => collectOne(p)}
            onBill={() => openBill([p])}
            onCrop={(crop, photo) => updateCrop(p.id, crop, photo)}
            onUseAsPhoto={(fileId) => usePhotoAsIs(p, fileId)}
            onMoveDay={() => moveDay(p)}
            onMoveOffice={(o) => moveOffice(p, o)}
            onToggleArrived={() => toggleArrived(p)}
            picked={picked.has(p.id)}
            onTogglePick={() => togglePick(p.id)}
            onOverstayCalc={() => openOverstayCalc(p)}
            onToggleCancelled={() => toggleCancelled(p)}
            clothes={clothesList()}
            onMoveFile={(fileId, toId) => moveFile(p.id, fileId, toId)}
            holidays={holidays}
            busy={working}
            mode={mode}
            needsTm7={needsTm7(p)}
          />
        ))}
      </div>

      {isRun && (
        <div className="mt-8">
          <RunPlanner people={active} meta={meta} />
          <div className="mb-2 flex items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-700">การ์ดรถ (1 รูปต่อคัน · รถวิ่ง 2 รอบได้ 2 รูป)</h2>
            {(["customer", "driver"] as const).map((v) => (
              <button key={v} type="button" onClick={() => setCarView(v)} className={`rounded-full px-3 py-0.5 text-xs ${carView === v ? "bg-indigo-600 text-white" : "border border-slate-300 bg-white text-slate-700"}`}>{v === "customer" ? "🚗 แบบลูกค้า (มีจุดนัดพบ)" : "🧑‍✈️ แบบคนขับ"}</button>
            ))}
          </div>
          {carsInUse.length === 0 && <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">เลือก "รถ" ในการ์ดของแต่ละคน แล้วการ์ดรถจะโผล่ตรงนี้</p>}
          <div className="flex flex-wrap gap-4">
            {rides.map(({ car: c, trip, key, riders }) => {
              return (
                <div key={key}>
                  {/* per-car buttons: one picture at a time (works on a phone) */}
                  <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-semibold text-slate-700">🚗{c.id} {c.plate}{trip ? " · รอบ 2" : ""}</span>
                    <button type="button" disabled={working} onClick={() => void oneCarCard(key, "customer", "share")} className="rounded-lg bg-orange-500 px-2.5 py-1.5 font-semibold text-white disabled:opacity-50">📤 การ์ดลูกค้า</button>
                    <button type="button" disabled={working} onClick={() => void oneCarCard(key, "driver", "share")} className="rounded-lg bg-sky-500 px-2.5 py-1.5 font-semibold text-white disabled:opacity-50">📤 การ์ดคนขับ</button>
                    <button type="button" disabled={working} onClick={() => void oneCarCard(key, "customer", "download")} className="rounded-lg border border-orange-300 bg-white px-2 py-1.5 text-orange-700 disabled:opacity-50" title="ดาวน์โหลดการ์ดลูกค้าคันนี้">⬇️ ลูกค้า</button>
                    <button type="button" disabled={working} onClick={() => void oneCarCard(key, "driver", "download")} className="rounded-lg border border-sky-300 bg-white px-2 py-1.5 text-sky-700 disabled:opacity-50" title="ดาวน์โหลดการ์ดคนขับคันนี้">⬇️ คนขับ</button>
                  </div>
                  {trip && <p className="mb-1 text-xs font-semibold text-fuchsia-700">🔁 {c.name} {c.plate} · รอบ 2</p>}
                  {riders.length > c.seats && <p className="mb-1 text-xs font-semibold text-red-600">⚠ {c.name}{trip ? " รอบ 2" : ""} นั่งได้ {c.seats} คน แต่จัดไว้ {riders.length} คน</p>}
                  {carView === "customer" && (
                    <div className="mb-1 flex items-center gap-1 text-xs text-slate-600">
                      <span>ภาษาบนการ์ด {c.name}{trip ? " รอบ 2" : ""}:</span>
                      {(["zh", "en", "both"] as const).map((l) => {
                        const auto = carCardLang(riders);
                        const cur = carLangs[key] ?? auto;
                        return <button key={l} type="button" onClick={() => setCarLangs((m) => ({ ...m, [key]: l }))} className={`rounded-full px-2 py-0.5 ${cur === l ? "bg-orange-500 text-white" : "border border-slate-300 bg-white"}`}>{l === "zh" ? "中文" : l === "en" ? "English" : "中文 + English"}{auto === l ? " ·auto" : ""}</button>;
                      })}
                    </div>
                  )}
                  {/* both variants stay mounted so either can be exported; the one not being viewed sits off-screen */}
                  <div className="overflow-auto rounded-2xl ring-1 ring-slate-200" style={carView === "customer" ? undefined : { position: "absolute", left: -20000, top: 0 }}>
                    <CarCard ref={(el) => { carRefs.current[key] = el; }} car={c} people={riders} meta={meta} trip={trip} variant="customer" lang={carLangs[key] ?? carCardLang(riders)} />
                  </div>
                  <div className="overflow-auto rounded-2xl ring-1 ring-slate-200" style={carView === "driver" ? undefined : { position: "absolute", left: -20000, top: 0 }}>
                    <CarCard ref={(el) => { driverRefs.current[key] = el; }} car={c} people={riders} meta={meta} trip={trip} variant="driver" overstayDays={overstayByPerson} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(
        <div className="mt-8">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-700">📅 สรุปวันหมดอายุ (ส่งกลับโรงงาน/เอเจนซี่ตอนเย็น)</h2>
            <span className="text-xs text-slate-500">ติ๊ก 📅 ในการ์ดคน หรือ:</span>
            {Array.from(new Set(active.map((p) => p.fields.agent).filter(Boolean))).map((a) => (
              <button key={a} type="button" onClick={() => tickReport((p) => p.fields.agent === a, true)} className={btnCls + " px-2 py-0.5 text-xs"}>ติ๊กทุกคนของ {a}</button>
            ))}
            <button type="button" onClick={() => tickReport(() => true, true)} className={btnCls + " px-2 py-0.5 text-xs"}>ติ๊กทุกคน</button>
            <button type="button" onClick={() => tickReport(() => true, false)} className={btnCls + " px-2 py-0.5 text-xs"}>ล้าง</button>
            <span className="mx-1 text-slate-300">|</span>
            <button type="button" onClick={() => saveToLedger(active)} disabled={!active.length} className={btnCls + " px-2 py-0.5 text-xs"} title="เก็บ ชื่อ/พาส/เอเจนซี่/วันหมดอายุ ของทุกคนวันนี้ไว้ในทะเบียน (หน้า ใกล้หมดอายุ) — กด export สรุปก็บันทึกให้อัตโนมัติ">💾 บันทึกทะเบียนหมดอายุทุกคน</button>
            <a href="/expiry" className="text-xs text-indigo-700 hover:underline">⏰ ดูหน้าใกล้หมดอายุ</a>
            {ledgerState && <span className={`text-xs ${ledgerState.startsWith("บันทึกทะเบียนไม่") ? "text-red-600" : "text-slate-500"}`}>{ledgerState}</span>}
          </div>
          <div className="overflow-auto rounded-2xl ring-1 ring-slate-200">
            <ExpiryReport ref={reportRef} rows={reportRows} header={reportHeader} today={reportDay ?? new Date()} />
          </div>
        </div>
      )}

      {/* one-page summary (rendered off-screen, exported with html-to-image) */}
      <div className="mt-8">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-700">ตัวอย่าง Summary</h2>
          <span className="text-xs text-slate-500">แสดง:</span>
          <button type="button" onClick={() => setSummaryAgent("")} className={`rounded-full px-3 py-0.5 text-xs ${!summaryAgent ? "bg-indigo-600 text-white" : "border border-slate-300 bg-white text-slate-700"}`}>ทุกคน</button>
          {summaryAgents.map((a) => (
            <button key={a} type="button" onClick={() => setSummaryAgent(a)} className={`rounded-full px-3 py-0.5 text-xs ${summaryAgent === a ? "bg-indigo-600 text-white" : "border border-slate-300 bg-white text-slate-700"}`}>🏢 {a} ({active.filter((p) => p.fields.agent === a).length})</button>
          ))}
          {summaryAgent && <span className="text-xs text-slate-500">— รูปนี้ส่งให้ {summaryAgent} โดยตรง โชว์โน้ตเอเจนซี่ย่อยของเขา</span>}
        </div>
        <div className="overflow-auto rounded-2xl ring-1 ring-slate-200">
          <SummarySheet ref={summaryRef} people={summaryAgent ? people.filter((p) => p.fields.agent === summaryAgent) : people} meta={meta} mode={mode} agentFilter={summaryAgent} />
        </div>
      </div>
    </div>
  );
}

// =============================================================
// Person card
// =============================================================

const TRANSFER_REASON = "OLD PASSPORT WAS CANCELLED BY THE EMBASSY AND A NEW PASSPORT WAS ISSUED";
const KIND_LABEL: Record<DocType, string> = { passport: "พาสปอร์ต", stamp: "ตราเข้าเมือง", selfie: "เซลฟี่", tm30: "TM30", other: "อื่น ๆ", oldPassport: "พาสปอร์ตเล่มเก่า", embassy: "หนังสือสถานทูต", police: "บันทึกประจำวัน (ตำรวจ)", tdac: "TDAC ขาเข้า", newPage2: "เล่มใหม่ หน้า 2", evisa: "e-Visa", oldCancel: "เล่มเก่า หน้า Cancel 4–5" };

function PersonCard({
  seen, person: p, people, meta, onChange, onRemove, onTm7, onTm7Line, lineBusy, onPhoto, onCollect, onBill, onCrop, onUseAsPhoto, onMoveDay, onMoveOffice, onToggleArrived, picked, onTogglePick, onOverstayCalc, onToggleCancelled, clothes, onMoveFile, holidays, busy, mode, needsTm7,
}: {
  seen?: Seen;
  person: Person;
  people: Person[];
  meta: DayMeta;
  onChange: (p: Person) => void;
  onRemove: () => void;
  onTm7: () => void;
  onTm7Line: () => void;
  lineBusy: boolean;
  onPhoto: () => void;
  onCollect: () => void;
  onBill: () => void;
  onCrop: (crop: Crop, photo: Blob) => void;
  onUseAsPhoto: (fileId: string) => void;
  onMoveDay: () => void;
  onMoveOffice: (office: OfficeId) => void;
  onToggleArrived: () => void;
  picked: boolean;
  onTogglePick: () => void;
  onOverstayCalc: () => void;
  onToggleCancelled: () => void;
  clothes: string[];
  onMoveFile: (fileId: string, toPersonId: string) => void;
  holidays: string[];
  busy: boolean;
  mode: BoardMode;
  needsTm7: boolean;
}) {
  const f = p.fields;
  const isRun = mode === "run";
  const car = carById(f.car);
  // counter money = service part + what the agent asked us to collect on top; `amount` keeps the sum so every total stays right
  const setMoney = (baseRaw: string, extraRaw: string) => {
    const base = baseRaw.replace(/[^\d]/g, ""), extra = extraRaw.replace(/[^\d]/g, "").replace(/^0+$/, "");
    const amount = base || extra ? String((Number(base) || 0) + (Number(extra) || 0)) : "";
    const got = p.fields.paidHow === "cash" || p.fields.paidHow === "transfer";
    onChange({ ...p, fields: { ...p.fields, amount, extra, extraNote: extra ? p.fields.extraNote : "", paidAmount: got && p.fields.paidAmount === p.fields.amount ? amount : p.fields.paidAmount } });
  };
  function set<K extends keyof PersonFields>(key: K, value: PersonFields[K]) {
    onChange({ ...p, fields: { ...p.fields, [key]: value } });
  }
  function setFileKind(fileId: string, kind: DocType) {
    onChange({ ...p, files: p.files.map((x) => (x.id === fileId ? { ...x, kind } : x)) });
  }
  function removeFile(fileId: string) {
    onChange({ ...p, files: p.files.filter((x) => x.id !== fileId) });
  }
  // ---- ย้ายเล่ม ----
  const [tfBusy, setTfBusy] = useState("");
  const [tfError, setTfError] = useState("");
  /** Attach a file straight to this person as a given kind (no sorting by the reader). The old passport is also read for its number and dates. */
  async function attachAs(kind: DocType, file: File) {
    setTfBusy("กำลังแนบ…"); setTfError("");
    try {
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      const blob = isPdf ? file : await downscaleImage(file);
      const doc: DocFile = { id: newId(), kind, name: file.name, mime: isPdf ? "application/pdf" : "image/jpeg", blob, status: "done" };
      let fields = p.fields;
      if (kind === "oldPassport" && !isPdf) {
        setTfBusy("กำลังอ่านเล่มเก่า…");
        const fd = new FormData();
        fd.append("image", new File([blob], "old-passport.jpg", { type: "image/jpeg" }));
        const r = await analyzeDoc(fd);
        if (r.ok) fields = { ...fields, oldPassportNo: r.data.passportNo || fields.oldPassportNo, oldPassportIssuedAt: r.data.passportIssuedAt || fields.oldPassportIssuedAt, oldPassportIssueDate: r.data.passportIssueDate || fields.oldPassportIssueDate, oldPassportExpiryDate: r.data.passportExpiryDate || fields.oldPassportExpiryDate };
        else setTfError(`อ่านเล่มเก่าไม่ได้ (${r.error}) — แนบรูปแล้ว กรอกเลขและวันที่เองได้`);
      }
      onChange({ ...p, fields, files: [...p.files, doc] });
    } catch (e) { setTfError(e instanceof Error ? e.message : String(e)); }
    setTfBusy("");
  }
  /** One e-Visa per person: a new file replaces the old one. */
  async function attachEvisa(file: File) {
    setTfBusy("กำลังแนบ…"); setTfError("");
    try {
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      const blob = isPdf ? new Blob([await file.arrayBuffer()], { type: "application/pdf" }) : await downscaleImage(file);
      const doc: DocFile = { id: newId(), kind: "evisa", name: file.name, mime: isPdf ? "application/pdf" : "image/jpeg", blob, status: "done" };
      onChange({ ...p, files: [...p.files.filter((x) => x.kind !== "evisa"), doc], tm7Pdf: undefined });
    } catch (e) { setTfError(e instanceof Error ? e.message : String(e)); }
    setTfBusy("");
  }
  const [tfNote, setTfNote] = useState("");
  /** Copy the "please send these" message — everything, or only the kinds that have not arrived. */
  async function copyAsk(lang: "th" | "zh", missingOnly: boolean) {
    if (!f.transfer) return;
    const missing = transferDocs(f.transfer).map((d) => d.kind).filter((k) => !p.files.some((x) => x.kind === k));
    const text = askMessage(f.transfer, lang, missingOnly ? missing : null);
    try { await navigator.clipboard.writeText(text); setTfNote("คัดลอกแล้ว ✓"); setTfError(""); }
    catch { setTfError(`คัดลอกอัตโนมัติไม่ได้ — ข้อความ:\n${text}`); }
    setTimeout(() => setTfNote(""), 2500);
  }

  // overstay: appointment date after "admitted until"
  const ov = overstayInfo(f.arrivalDate, f.admittedUntil, f.visaType, meta.date, holidays, !isRun);
  const overstayDays = ov?.days ?? 0;
  const fine = ov?.fine ?? 0;
  const missing: string[] = [];
  if (!f.firstName || !f.lastName) missing.push("ชื่อ");
  if (!f.passportNo) missing.push("เลขพาสปอร์ต");
  if (!f.arrivalDate) missing.push("วันเข้าเมือง");
  if (!f.houseNo && !f.province && needsTm7) missing.push("ที่อยู่ (TM30)");
  if (isRun && !f.car) missing.push("รถ");
  const wantEvisa = !isRun && needsEvisa(meta.office), hasEvisa = p.files.some((x) => x.kind === "evisa");
  if (wantEvisa && !hasEvisa) missing.push("e-Visa");
  const hasSelfie = p.files.some((x) => x.kind === "selfie");
  // office rules: passports this office will not take, and what to check in the passport first
  const ruleWarn = officeWarnings(meta.office, f, { isRun, year: meta.date.slice(-4) });

  return (
    <section className={`rounded-2xl bg-white p-4 shadow-sm ring-1 ${p.cancelled || p.movedTo ? "opacity-50 ring-slate-200 grayscale" : fine ? "ring-red-300" : "ring-slate-200"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-sm font-bold text-white">{String(p.order).padStart(2, "0")}</span>
          <div>
            <div className="text-base font-semibold text-slate-900">
              {[f.lastName, f.firstName].filter(Boolean).join(" ") || <span className="text-slate-400">ยังไม่มีชื่อ</span>}
              {f.chineseName && <span className="ml-2 text-slate-600">{f.chineseName}</span>}
              {seen && <span className="ml-2 rounded bg-violet-100 px-2 py-0.5 text-xs font-bold text-violet-800">{seenLabel(seen)}</span>}
              {meta.office.startsWith("VFS") && !p.cancelled && (f.vfsDoc
                ? <span className="ml-2 rounded bg-emerald-200 px-2 py-0.5 text-xs font-extrabold text-emerald-900">✅ เอกสารอนุมัติแล้ว</span>
                : <span className="ml-2 rounded bg-amber-200 px-2 py-0.5 text-xs font-extrabold text-amber-900">⏳ เอกสารยังไม่ออก</span>)}
              {f.vip && <span className="ml-2 rounded bg-yellow-300 px-2 py-0.5 text-xs font-extrabold text-yellow-900">👑 VIP +500</span>}
              {!isRun && f.transfer && <span className="ml-2 rounded bg-sky-200 px-2 py-0.5 text-xs font-extrabold text-sky-900">📕 ย้ายเล่ม{f.transferOnly ? " (ไม่ต่อ 30 วัน)" : ""}</span>}
              {isRun && car && <span className="ml-2 rounded px-2 py-0.5 text-xs font-semibold text-white" style={{ background: car.accent }}>🚗 {car.id} {car.plate}{tripTh(f)}</span>}
              {isRun && f.run === "RUN30" && <span className="ml-2 rounded bg-orange-100 px-2 py-0.5 text-xs font-semibold text-orange-800">🐰 +30 วัน</span>}
              {isRun && f.cambodia && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">🐻 กัมพูชา</span>}
              {isRun && f.overstay && <span className="ml-2 rounded bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-900">🐢 overstay{f.overstayDays ? ` ${f.overstayDays} วัน` : ""}</span>}
              {isRun && Number(f.ticket) > 0 && <span className="ml-2 rounded bg-cyan-100 px-2 py-0.5 text-xs font-semibold text-cyan-800">✈ ตั๋ว {Number(f.ticket).toLocaleString()}</span>}
              {isRun && f.dtv && <span className="ml-2 rounded bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-800">DTV +1,000</span>}
              {isRun && f.wetPassport && <span className="ml-2 rounded bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800">💧 เล่มเปียกน้ำ +3,000</span>}
              {isRun && f.runVip && <span className="ml-2 rounded bg-pink-100 px-2 py-0.5 text-xs font-semibold text-pink-800">⏰ VIP นอกเวลา +2,000</span>}
              {p.cancelled && <span className="ml-2 rounded bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">❌ ไม่มา / ยกเลิก</span>}
              {p.movedTo && <span className="ml-2 rounded bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">➡️ เลื่อนไป {p.movedTo}</span>}
            </div>
            <div className="text-xs text-slate-500">
              {f.passportNo || "—"} · {f.nationality || "—"}
              {p.tm7Pdf && <span className="ml-2 rounded bg-emerald-100 px-1.5 text-emerald-800">TM7 แล้ว</span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={onTogglePick} className={picked ? "rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white" : btnCls} title="เลือกคนนี้เพื่อทำเอกสารเฉพาะกลุ่มที่เลือก (TM7 / TM30 / A4 / zip)">{picked ? "☑ เลือกแล้ว" : "☐ เลือก"}</button>
          <button onClick={onToggleArrived} className={p.arrived ? "rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white" : btnCls} title="ลูกค้ามาถึงหน้างานแล้ว (ขึ้นเครื่องหมายถูกเขียวใน summary)">{p.arrived ? "✅ มาแล้ว" : "☐ มาแล้ว?"}</button>
          {needsTm7 && <button onClick={onTm7} disabled={busy} className={btnCls}>TM7 PDF</button>}
          {needsTm7 && <button onClick={onTm7Line} disabled={busy || lineBusy} className={btnCls} title="เจน TM7 ของคนนี้แล้วส่งลิงก์ดาวน์โหลดเข้ากลุ่ม LINE ของหน้างานนี้ — ใช้ตอนอยู่หน้างาน / เก็บตก">{lineBusy ? "กำลังส่ง…" : "📲 TM7 → LINE"}</button>}
          <button onClick={onPhoto} disabled={busy} className={btnCls}>{p.aiPhoto ? "ทำรูปใหม่" : "✦ ทำรูปพื้นขาว"}</button>
          {f.pay === "collect" && <button onClick={onCollect} disabled={busy} className={btnCls} title="รูปพาสปอร์ตพร้อมยอดที่ต้องเก็บ">฿ รูปเรียกเก็บ</button>}
          <button onClick={onBill} className={btnCls} title="เปิดโปรแกรมบิล ABC พร้อมชื่อ/พาสปอร์ต/ยอด">🧾 ออกบิล</button>
          <button onClick={onOverstayCalc} className={btnCls} title="เปิดหน้าคำนวณวันหมดอายุวีซ่า & Overstay พร้อมข้อมูลคนนี้ เพื่อทำรูปแจ้งเตือนส่งลูกค้า">🗓️ แจ้งวันหมดอายุ</button>
          <button type="button" onClick={() => set("report", !f.report)} title="ใส่คนนี้ในรูปสรุปวันหมดอายุ (ส่งกลับโรงงาน/เอเจนซี่ตอนเย็น)" className={f.report ? "rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-semibold text-white" : btnCls}>📅 {f.report ? "อยู่ในสรุปหมดอายุ" : "ใส่สรุปหมดอายุ"}</button>
          <button onClick={onMoveDay} disabled={busy} className={btnCls} title="ย้ายคนนี้พร้อมไฟล์ไปวันอื่น">📅 ย้ายวัน</button>
          <select value="" disabled={busy} onChange={(e) => { const o = e.target.value; if (isOfficeId(o)) onMoveOffice(o); }} className={btnCls} title="ย้ายคนนี้พร้อมไฟล์ไปหน้างานอื่นในวันเดียวกัน">
            <option value="">🏢 ย้ายหน้างาน…</option>
            {OFFICE_IDS.filter((id) => id !== meta.office).map((id) => <option key={id} value={id}>{OFFICES[id].label}</option>)}
          </select>
          {meta.office.startsWith("VFS") && (
            <button onClick={() => set("vfsDoc", !f.vfsDoc)} className={f.vfsDoc ? "rounded-lg bg-emerald-400 px-3 py-1.5 text-sm font-extrabold text-emerald-950" : "rounded-lg border-2 border-dashed border-amber-400 bg-amber-50 px-3 py-1.5 text-sm font-bold text-amber-800"} title="ติ๊กเมื่อระบบ VFS อนุมัติเอกสารของลูกค้าคนนี้แล้ว — คนที่ยังไม่ติ๊กจะขึ้นในรายชื่อให้ตาม">
              {f.vfsDoc ? "✅ เอกสารอนุมัติแล้ว" : "⏳ รอเอกสารอนุมัติ · กดเมื่อออกแล้ว"}
            </button>
          )}
          <button onClick={() => set("vip", !f.vip)} className={f.vip ? "rounded-lg bg-yellow-400 px-3 py-1.5 text-sm font-extrabold text-yellow-950" : btnCls} title="ช่องทาง VIP ที่หน้างาน — ลูกค้าจ่ายเพิ่ม 500">👑 VIP</button>
          {f.vip && (
            <span className="inline-flex overflow-hidden rounded-lg border border-yellow-300 text-xs font-semibold" title="ค่า VIP 500 เก็บจากใคร — เลือก 'ลูกค้าจ่ายเอง' แล้วจะไม่ลงบิลเอเย่นต์">
              <button type="button" onClick={() => set("vipPay", "agent")} className={f.vipPay === "customer" ? "bg-white px-2 py-1.5 text-slate-500" : "bg-yellow-300 px-2 py-1.5 text-yellow-950"}>VIP ลงบิลเอเย่นต์</button>
              <button type="button" onClick={() => set("vipPay", "customer")} className={f.vipPay === "customer" ? "bg-emerald-300 px-2 py-1.5 text-emerald-950" : "bg-white px-2 py-1.5 text-slate-500"}>VIP ลูกค้าจ่ายเอง</button>
            </span>
          )}
          {!isRun && <button onClick={() => set("transfer", f.transfer ? "" : "lost")} className={f.transfer ? "rounded-lg bg-sky-500 px-3 py-1.5 text-sm font-extrabold text-white" : btnCls} title="ย้ายตราประทับจากพาสปอร์ตเล่มเก่ามาเล่มใหม่ (เล่มหาย หรือเล่มเดิมถูกยกเลิก)">📕 ย้ายเล่ม</button>}
          <button onClick={onToggleCancelled} className={btnCls} title="ลูกค้าไม่มา: คงไว้เป็นประวัติ แต่ไม่นับยอด ไม่ออกฟอร์ม">{p.cancelled ? "↩ กลับมา" : "🚫 ไม่มา"}</button>
          <button onClick={() => { if (window.confirm("ลบคนนี้?")) onRemove(); }} className={btnDangerCls}>ลบ</button>
        </div>
      </div>

      {ruleWarn.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          {ruleWarn.map((w) => (
            <span key={w.text} className={w.level === "stop" ? "rounded-lg border-2 border-red-400 bg-red-50 px-2.5 py-1 text-sm font-extrabold text-red-800" : "rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 font-semibold text-sky-900"}>{w.level === "stop" ? "⛔" : "🔎"} {w.text}</span>
          ))}
          <a href={RULES_IMAGE} target="_blank" rel="noreferrer" className="text-slate-500 underline">ดูเกณฑ์ทุกด่าน</a>
        </div>
      )}
      {(fine > 0 || missing.length > 0 || !hasSelfie || (ov?.graceUntil && ov.days === 0 && (ov.lateDays ?? 0) > 0)) && (
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {fine > 0 && (
            <span className="rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 font-semibold text-red-800">
              ⚠ OVERSTAY {overstayDays} วัน — ค่าปรับ {fine.toLocaleString()} บาท (อยู่ได้ถึง {ov?.until}{ov?.source === "visa" ? " คำนวณจากประเภทวีซ่า" : " ตามตราน้ำเงิน"}) {f.finePay === "agent" ? "ลงบิลเอเย่นต์" : "แจ้งลูกค้าและเก็บเพิ่ม"}
            </span>
          )}
          {fine > 0 && !isRun && (
            <span className="inline-flex overflow-hidden rounded-lg border border-red-300 text-xs font-semibold" title="ค่าปรับ overstay เก็บจากใคร — ขึ้นในใบเก็บเงิน (พิมพ์) ให้พนักงานหน้างานรู้">
              <button type="button" onClick={() => set("finePay", "customer")} className={f.finePay === "agent" ? "bg-white px-2 py-1.5 text-slate-500" : "bg-emerald-300 px-2 py-1.5 text-emerald-950"}>ค่าปรับ ลูกค้าจ่ายเอง</button>
              <button type="button" onClick={() => set("finePay", "agent")} className={f.finePay === "agent" ? "bg-yellow-300 px-2 py-1.5 text-yellow-950" : "bg-white px-2 py-1.5 text-slate-500"}>ค่าปรับ ลงบิลเอเย่นต์</button>
            </span>
          )}
          {ov?.graceUntil && ov.days === 0 && (ov.lateDays ?? 0) > 0 && (
            <span className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-emerald-800">วีซ่าหมด {ov.until} (วันหยุด) ยื่นภายใน {ov.graceUntil} ไม่เสียค่าปรับ</span>
          )}
          {missing.length > 0 && <span className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-amber-800">ขาด: {missing.join(", ")}</span>}
          {!hasSelfie && <span className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-slate-600">ไม่มีเซลฟี่ → ใช้รูปจากพาสปอร์ต</span>}
        </div>
      )}

      {/* ย้ายเล่ม: which case, the old passport, the papers it needs, the form */}
      {!isRun && f.transfer && (() => {
        const lost = f.transfer === "lost";
        const need = transferDocs(lost ? "lost" : "cancel").map((d) => ({ kind: d.kind, label: d.th }));
        const has = (k: DocType) => p.files.some((x) => x.kind === k);
        const exempt30 = /ผผ\.?\s*30/.test(f.visaType || "");
        const formMissing = [!f.oldPassportNo ? "เลขเล่มเก่า" : "", lost && !f.arrivalDate ? "วันเข้าเมือง" : "", lost && !f.portOfArrival ? "ด่าน/สนามบิน" : "", !lost && !f.passportNo ? "เลขเล่มใหม่" : ""].filter(Boolean);
        return (
          <div className="mt-3 rounded-xl bg-sky-50 p-3 ring-1 ring-sky-200">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-extrabold text-sky-900">📕 ย้ายเล่ม</span>
              {([["lost", "🚨 เล่มหาย / ถูกขโมย"], ["cancel", "📕 เล่มเดิมถูกยกเลิก"]] as const).map(([k, label]) => (
                <button key={k} type="button" onClick={() => set("transfer", k)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${f.transfer === k ? "bg-sky-600 text-white" : "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"}`}>{label}</button>
              ))}
              <label className="ml-1 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
                <input type="checkbox" className="h-4 w-4 accent-sky-600" checked={!!f.transferOnly} onChange={(e) => set("transferOnly", e.target.checked)} />ย้ายเล่มอย่างเดียว (ไม่ต่อ 30 วัน)
              </label>
              <button type="button" disabled={busy || !!tfBusy} onClick={onTm7} className="ml-auto rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-extrabold text-white disabled:opacity-50" title={`ไฟล์เดียว เรียงตามลำดับ: ใบจัดเอกสาร → ฟอร์ม${lost ? "แจ้งเล่มหาย" : "ย้ายตราประทับ"} → TM30 → ${f.transferOnly ? "TM30 ใบที่ 2" : "TM7 พร้อม TM30"}`}>{tfBusy || "🖨 พิมพ์ชุดย้ายเล่ม"}</button>
            </div>
            {exempt30 && f.transferOnly && <div className="mt-2 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-800">⚠ วีซ่า ผผ.30 ต้องต่อ 30 วันพร้อมกับย้ายเล่ม — เอาติ๊ก "ย้ายเล่มอย่างเดียว" ออก</div>}
            {tfError && <div className="mt-2 whitespace-pre-wrap rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 text-xs text-red-800">{tfError}</div>}
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
              {need.map((n) => has(n.kind)
                ? <span key={n.kind} className="rounded-full bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800">✓ {n.label}</span>
                : (
                  <label key={n.kind} className="cursor-pointer rounded-full border border-dashed border-pink-400 bg-white px-2.5 py-1 font-semibold text-pink-700 hover:bg-pink-50" title="แนบไฟล์เป็นเอกสารชนิดนี้">
                    ＋ {n.label}
                    <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void attachAs(n.kind, file); }} />
                  </label>
                ))}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-semibold text-slate-500">ข้อความขอเอกสาร:</span>
              <button type="button" className="rounded-lg bg-white px-2.5 py-1 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50" onClick={() => void copyAsk("th", false)}>คัดลอก ไทย</button>
              <button type="button" className="rounded-lg bg-white px-2.5 py-1 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50" onClick={() => void copyAsk("zh", false)}>复制 中文</button>
              {need.some((n) => !has(n.kind)) && (
                <>
                  <span className="ml-1 font-semibold text-pink-700">เฉพาะที่ยังขาด:</span>
                  <button type="button" className="rounded-lg bg-white px-2.5 py-1 font-semibold text-pink-700 ring-1 ring-pink-300 hover:bg-pink-50" onClick={() => void copyAsk("th", true)}>ไทย</button>
                  <button type="button" className="rounded-lg bg-white px-2.5 py-1 font-semibold text-pink-700 ring-1 ring-pink-300 hover:bg-pink-50" onClick={() => void copyAsk("zh", true)}>中文</button>
                </>
              )}
              {tfNote && <span className="font-bold text-emerald-700">{tfNote}</span>}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <F label="เลขพาสปอร์ตเล่มเก่า"><input value={f.oldPassportNo ?? ""} onChange={(e) => set("oldPassportNo", e.target.value.toUpperCase())} className={inputCls} /></F>
              {lost ? (
                <>
                  <F label="Flight ขาเข้า (จาก TDAC)"><input value={f.arrFlight ?? ""} onChange={(e) => set("arrFlight", e.target.value.toUpperCase())} className={inputCls} placeholder="MU2071" /></F>
                  <F label="เมืองต้นทางก่อนเข้าไทย" wide><input value={f.lastPort ?? ""} onChange={(e) => set("lastPort", e.target.value.toUpperCase())} className={inputCls} placeholder={f.fromCountry || "KUNMING, CHINA"} /></F>
                </>
              ) : (
                <>
                  <F label="เล่มเก่า ออกให้ที่"><input value={f.oldPassportIssuedAt ?? ""} onChange={(e) => set("oldPassportIssuedAt", e.target.value.toUpperCase())} className={inputCls} /></F>
                  <F label="เล่มเก่า วันออก"><input value={f.oldPassportIssueDate ?? ""} onChange={(e) => set("oldPassportIssueDate", e.target.value)} className={inputCls} placeholder="DD/MM/YYYY" /></F>
                  <F label="เล่มเก่า วันหมดอายุ"><input value={f.oldPassportExpiryDate ?? ""} onChange={(e) => set("oldPassportExpiryDate", e.target.value)} className={inputCls} placeholder="DD/MM/YYYY" /></F>
                  <F label="เหตุผล (ขึ้นในฟอร์ม)" wide><input value={f.transferReason ?? ""} onChange={(e) => set("transferReason", e.target.value)} className={inputCls} placeholder={TRANSFER_REASON} /></F>
                </>
              )}
            </div>
            <div className="mt-1.5 text-[11px] text-slate-500">
              ปุ่มพิมพ์ให้ไฟล์เดียว: ใบจัดเอกสาร → ฟอร์มย้ายเล่ม → TM30 → {f.transferOnly ? "TM30 ใบที่ 2" : "ชุด TM7 พร้อม TM30"} (ปุ่ม “TM7 PDF” และ “TM7 ทุกคน” ก็ได้ชุดเดียวกัน) ·{" "}
              {lost ? "ฟอร์มใช้วันเข้าเมือง ด่าน/สนามบิน วิธีเดินทาง และประเภทวีซ่าจากช่องด้านล่าง — กรอกจาก TDAC เพราะไม่มีตราในเล่ม" : "ข้อมูลเล่มใหม่มาจากช่องพาสปอร์ตของการ์ดนี้ · แนบรูปเล่มเก่าที่ป้าย ＋ ระบบจะอ่านเลขและวันที่ให้"}
              {formMissing.length > 0 && <span className="ml-1 font-semibold text-amber-700">· ฟอร์มยังขาด: {formMissing.join(", ")}</span>}
            </div>
          </div>
        );
      })()}

      {/* visa run: type / car / flight */}
      {isRun && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-indigo-50 p-2 ring-1 ring-indigo-200">
          <span className="text-xs font-semibold text-indigo-900">วีซ่ารัน:</span>
          {([["RUN", "🛂 รันปกติ"], ["RUN30", "🐰 ไปต่อ 30 วัน"]] as const).map(([k, label]) => (
            <button key={k} type="button" onClick={() => set("run", k)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${(f.run || "RUN") === k ? "bg-indigo-600 text-white" : "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"}`}>{label}</button>
          ))}
          <span className="ml-2 text-xs font-semibold text-indigo-900">รถ:</span>
          {CARS.map((c) => {
            // seats taken in this person's round of that car
            const n = people.filter((x) => !x.cancelled && !x.movedTo && x.fields.car === c.id && (x.fields.carTrip === "2") === (f.carTrip === "2")).length;
            const on = f.car === c.id;
            return (
              <button key={c.id} type="button" onClick={() => set("car", on ? "" : c.id)} title={`${c.name} ${c.plate} · ${n}/${c.seats}`}
                className={`rounded-lg px-2.5 py-1.5 text-sm font-semibold ${on ? "text-white" : "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"}`} style={on ? { background: c.accent } : undefined}>
                🚗{c.id} {c.plate} <span className={on ? "opacity-80" : "text-slate-400"}>{n}/{c.seats}</span>
              </button>
            );
          })}
          {f.car && (
            <button type="button" onClick={() => set("carTrip", f.carTrip === "2" ? "" : "2")} title="รถคันนี้วิ่ง 2 รอบในวันเดียว — คนนี้ไปรอบที่ 2 (การ์ดรถ ที่นั่ง และราคาต่อหัว แยกจากรอบแรก)"
              className={`rounded-lg px-2.5 py-1.5 text-sm font-semibold ${f.carTrip === "2" ? "bg-fuchsia-500 text-white" : "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"}`}>🔁 รอบ 2</button>
          )}
          <button type="button" onClick={() => set("cambodia", !f.cambodia)} title="พาสปอร์ตมีประวัติเข้าออกกัมพูชา → ติด 🐻 ที่รูปในการ์ดคนขับ"
            className={`ml-2 rounded-lg px-2.5 py-1.5 text-sm font-semibold ${f.cambodia ? "bg-amber-700 text-white" : "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"}`}>🐻 {f.cambodia ? "มีประวัติกัมพูชา" : "กัมพูชา?"}</button>
          <button type="button" onClick={() => set("dtv", !f.dtv)} title="ลูกค้าถือ DTV → บวกราคาขาย 1,000 ต้นทุนด่านเท่าเดิม"
            className={`ml-2 rounded-lg px-2.5 py-1.5 text-sm font-semibold ${f.dtv ? "bg-violet-500 text-white" : "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"}`}>DTV{f.dtv ? " +1,000" : "?"}</button>
          <button type="button" onClick={() => set("wetPassport", !f.wetPassport)} title="พาสปอร์ตเปียกน้ำ → บวกราคาขาย 3,000 และต้นทุนด่าน +3,000"
            className={`ml-2 rounded-lg px-2.5 py-1.5 text-sm font-semibold ${f.wetPassport ? "bg-sky-500 text-white" : "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"}`}>💧 {f.wetPassport ? "เล่มเปียกน้ำ +3,000" : "เล่มเปียกน้ำ?"}</button>
          <button type="button" onClick={() => set("runVip", !f.runVip)} title="นอกช่วงเวลาปกติ (ขาไปก่อน 09:30 / ขากลับก่อน 19:00) → VIP +2,000 คิดเฉพาะเมื่อไปคนเดียวในรถ ต้นทุนด่านเท่าเดิม"
            className={`ml-2 rounded-lg px-2.5 py-1.5 text-sm font-semibold ${f.runVip ? "bg-pink-500 text-white" : "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"}`}>⏰ {f.runVip ? "VIP นอกเวลา +2,000" : "VIP นอกเวลา?"}</button>
          <button type="button" onClick={() => set("overstay", !f.overstay)} title="เล่มนี้มีประวัติ overstay → ติด 🐢 ที่รูปในการ์ดคนขับ (ค่าปรับ 2,000 + วันละ 500)"
            className={`ml-2 rounded-lg px-2.5 py-1.5 text-sm font-semibold ${f.overstay ? "bg-green-700 text-white" : "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"}`}>🐢 {f.overstay ? "overstay" : "overstay?"}</button>
          {f.overstay && (
            <label className="ml-1 flex items-center gap-1 text-xs text-slate-700">กี่วัน
              <input value={f.overstayDays ?? ""} onChange={(e) => set("overstayDays", e.target.value.replace(/\D/g, ""))} className={inputCls + " w-14 text-center"} placeholder="19" inputMode="numeric" />
            </label>
          )}
          <label className="ml-2 flex items-center gap-1 text-xs text-slate-700">✈ ไฟลท์ต่างจากวัน
            <input value={f.flight ?? ""} onChange={(e) => set("flight", e.target.value.toUpperCase())} className={inputCls + " w-20"} placeholder={meta.flight || "DD102"} />
          </label>
          <label className="flex items-center gap-1 text-xs text-slate-700">ลง
            <input value={f.landTime ?? ""} onChange={(e) => set("landTime", formatTimeMask(e.target.value))} className={inputCls + " w-16 text-center"} placeholder={meta.landTime || "10:00"} />
          </label>
          <label className="flex items-center gap-1 text-xs text-slate-700">กลับก่อน
            <input value={f.returnBy ?? ""} onChange={(e) => set("returnBy", formatTimeMask(e.target.value))} className={inputCls + " w-16 text-center"} placeholder={meta.returnBy || "18:45"} />
          </label>
          <label className="flex items-center gap-1 text-xs text-slate-700" title="ค่าตั๋วเครื่องบินที่เราสำรองจ่ายให้คนนี้ — คิดกับเอเย่นต์ตามจริงในบัญชี ไม่นับเป็นยอดขาย/กำไร">✈ ค่าตั๋วสำรองจ่าย
            <input value={f.ticket ?? ""} inputMode="numeric" onChange={(e) => set("ticket", e.target.value.replace(/[^\d.]/g, ""))} className={inputCls + " w-20 text-right"} placeholder="0" />
          </label>
          <label className="flex items-center gap-1 text-xs text-slate-700" title="วันหมดอายุหลังรัน คำนวณจากวันนี้ + วันของวีซ่า (+30 ถ้าไปต่อ) — ใส่ทับได้ถ้าตราไม่ตรง">หมดอายุใหม่
            <DateIn value={f.newUntil ?? ""} onChange={(v) => set("newUntil", v)} />
            {!f.newUntil && (() => { const d = runExpiry(meta.date, f.visaType, f.run || "RUN"); return d ? <span className="text-slate-500">({fmtDdmmyyyy(d)})</span> : null; })()}
          </label>
        </div>
      )}

      {/* counter: what actually happened */}
      {f.pay === "collect" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-2 ring-1 ring-amber-200">
          <span className="text-xs font-semibold text-amber-900">หน้างาน: แผนเก็บ {Number(f.amount || 0).toLocaleString()} บาท →</span>
          {([
            ["cash", "💵 เงินสด", "bg-emerald-600 text-white"],
            ["transfer", "📲 โอน", "bg-sky-600 text-white"],
            ["waiting", "🕓 รอโอน", "bg-violet-600 text-white"],
            ["agent", "🏢 จ่ายที่เอเจนซี่", "bg-indigo-600 text-white"],
            ["pending", "⏳ ยังไม่จ่าย", "bg-amber-500 text-white"],
          ] as const).map(([k, label, active]) => (
            <button key={k} type="button" onClick={() => onChange({ ...p, fields: { ...p.fields, paidHow: k, paidAmount: k === "cash" || k === "transfer" ? (p.fields.paidAmount || p.fields.amount) : "" } })}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${(f.paidHow ?? "pending") === k ? active : "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"}`}>{label}</button>
          ))}
          {(f.paidHow === "cash" || f.paidHow === "transfer") && (
            <label className="ml-1 flex items-center gap-1 text-xs text-slate-700">รับจริง
              <input value={f.paidAmount ?? ""} onChange={(e) => set("paidAmount", e.target.value.replace(/[^\d]/g, ""))} className={inputCls + " w-24"} placeholder={f.amount} />
            </label>
          )}
        </div>
      )}

      {/* e-Visa: attached straight to this person (a PDF dropped in the big box would be read as a TM.30) */}
      {wantEvisa && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-yellow-50 p-2.5 ring-1 ring-yellow-200">
          <span className="text-sm font-extrabold text-yellow-900">🎫 e-Visa</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${hasEvisa ? "bg-emerald-100 text-emerald-800" : "bg-white text-amber-700 ring-1 ring-amber-300"}`}>{hasEvisa ? "✓ แนบแล้ว" : "ยังไม่ได้แนบ"}</span>
          <label className="cursor-pointer rounded-lg bg-yellow-400 px-3 py-1.5 text-sm font-extrabold text-yellow-950 hover:bg-yellow-300">
            {hasEvisa ? "เปลี่ยนไฟล์" : "📎 แนบ e-Visa (PDF)"}
            <input type="file" accept="application/pdf,image/*" className="hidden" disabled={!!tfBusy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void attachEvisa(file); }} />
          </label>
          <span className="text-xs text-slate-500">พิมพ์ต่อจาก TM.7 ก่อน TM30 · ใช้หน้าแรก 1 ใบ</span>
          {tfBusy && <span className="text-xs text-slate-500">{tfBusy}</span>}
          {tfError && <span className="text-xs text-red-600">{tfError}</span>}
        </div>
      )}

      {/* files */}
      <div className="mt-3 flex flex-wrap gap-2">
        {p.files.map((d) => (
          <div key={d.id} className={`w-28 rounded-lg border p-1.5 text-[11px] ${d.status === "error" ? "border-red-300 bg-red-50" : "border-slate-200"}`}>
            <Thumb doc={d} />
            <select value={d.kind} onChange={(e) => setFileKind(d.id, e.target.value as DocType)} className="mt-1 w-full rounded border border-slate-200 px-1 py-0.5">
              {(Object.keys(KIND_LABEL) as DocType[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
            <div className="mt-1 flex gap-1">
              <select value="" onChange={(e) => { if (e.target.value) onMoveFile(d.id, e.target.value); }} className="w-full rounded border border-slate-200 px-1 py-0.5" title="ย้ายไปคนอื่น">
                <option value="">ย้าย…</option>
                {people.filter((x) => x.id !== p.id).map((x) => <option key={x.id} value={x.id}>{String(x.order).padStart(2, "0")} {x.fields.lastName}</option>)}
              </select>
              <button onClick={() => removeFile(d.id)} className="rounded border border-slate-200 px-1.5 text-slate-500 hover:bg-slate-50">✕</button>
            </div>
            {d.mime !== "application/pdf" && d.kind !== "passport" && d.kind !== "stamp" && d.kind !== "tm30" && (
              <button onClick={() => onUseAsPhoto(d.id)} className="mt-1 w-full rounded border border-emerald-300 bg-emerald-50 px-1 py-0.5 text-[10px] text-emerald-800 hover:bg-emerald-100" title="ใช้รูปนี้เป็นรูปติดฟอร์มเลย ไม่ต้องให้ AI ทำใหม่ (ปรับตำแหน่ง/ซูมได้)">ใช้รูปนี้เลย</button>
            )}
            {d.error && <div className="mt-1 text-red-700">{d.error}</div>}
          </div>
        ))}
      </div>

      {/* photo */}
      {(p.aiPhoto || p.files.some((x) => x.kind === "passport" && !p.files.some((y) => y.kind === "selfie"))) && (
        <div className="mt-3 flex flex-wrap items-start gap-3 rounded-xl bg-slate-50 p-3">
          {p.aiPhoto ? (
            <PhotoFrame aiPhoto={p.aiPhoto} crop={p.crop ?? DEFAULT_CROP} onCommit={onCrop} />
          ) : (
            <div className="text-xs text-slate-500">ไม่มีเซลฟี่ → จะครอปหน้าจากพาสปอร์ตแล้วสุ่มเสื้อให้</div>
          )}
          <div className="flex min-w-[220px] flex-1 flex-col gap-2 text-xs">
            {(p.photoMode === "passport" || !p.files.some((x) => x.kind === "selfie")) && (
              <label className="block"><span className="text-slate-500">เสื้อผ้า (โหมดพาสปอร์ต)</span>
                <select value={p.cloth ?? ""} onChange={(e) => onChange({ ...p, cloth: e.target.value })} className={inputCls}>
                  <option value="">สุ่ม</option>{clothes.map((c) => <option key={c} value={c}>{c}</option>)}
                </select></label>
            )}
            <span className="text-slate-500">มีรูปพื้นขาวอยู่แล้ว? ลากรูปลงด้านบนแล้วกด "ใช้รูปนี้เลย" ใต้รูป — จะครอป/เลื่อนให้โดยไม่เจนใหม่</span>
            <label className="block"><span className="text-slate-500">คำสั่งเพิ่มสำหรับคนนี้ (เช่น เอากระเป๋าออก) แล้วกด "ทำรูปใหม่"</span>
              <input value={p.photoExtra ?? ""} onChange={(e) => onChange({ ...p, photoExtra: e.target.value })} className={inputCls} /></label>
            {p.aiPhoto && <span className="text-slate-500">ปุ่ม ＋－ ซูม · ลูกศรเลื่อนทีละนิด · หรือลากรูปด้วยเมาส์ · ดับเบิลคลิกดูรูปเต็ม</span>}
          </div>
        </div>
      )}

      {/* fields */}
      <div className="mt-4 grid gap-x-3 gap-y-2 sm:grid-cols-3 lg:grid-cols-6">
        <F label="คำนำหน้า"><select value={f.title} onChange={(e) => set("title", e.target.value as PersonFields["title"])} className={inputCls}><option>MR.</option><option>MRS.</option><option>MISS</option></select></F>
        <F label="ชื่อ (given)"><input value={f.firstName} onChange={(e) => set("firstName", e.target.value.toUpperCase())} className={inputCls} /></F>
        <F label="นามสกุล"><input value={f.lastName} onChange={(e) => set("lastName", e.target.value.toUpperCase())} className={inputCls} /></F>
        <F label="ชื่อจีน"><input value={f.chineseName} onChange={(e) => set("chineseName", e.target.value)} className={inputCls} /></F>
        <F label="สัญชาติ"><input value={f.nationality} onChange={(e) => set("nationality", e.target.value.toUpperCase())} className={inputCls} /></F>
        <F label="เลขพาสปอร์ต"><input value={f.passportNo} onChange={(e) => set("passportNo", e.target.value.toUpperCase())} className={inputCls} /></F>

        <F label="วันเกิด"><DateIn value={f.dateOfBirth} onChange={(v) => set("dateOfBirth", v)} /></F>
        <F label="สถานที่เกิด"><input value={f.placeOfBirth} onChange={(e) => set("placeOfBirth", e.target.value.toUpperCase())} className={inputCls} /></F>
        <F label="พาสปอร์ตออก"><DateIn value={f.passportIssueDate} onChange={(v) => set("passportIssueDate", v)} /></F>
        <F label="พาสปอร์ตหมด"><DateIn value={f.passportExpiryDate} onChange={(v) => set("passportExpiryDate", v)} /></F>
        <F label="ออกให้ที่"><input value={f.passportIssuedAt} onChange={(e) => set("passportIssuedAt", e.target.value.toUpperCase())} className={inputCls} /></F>
        <F label="มาจากประเทศ"><input value={f.fromCountry} onChange={(e) => set("fromCountry", e.target.value.toUpperCase())} className={inputCls} /></F>

        <F label="วันเข้าเมือง" hi><DateIn value={f.arrivalDate} onChange={(v) => set("arrivalDate", v)} hi /></F>
        <F label="อยู่ได้ถึง (ตราน้ำเงิน)" hi><DateIn value={f.admittedUntil} onChange={(v) => set("admittedUntil", v)} hi /></F>
        <F label="ด่าน"><input value={f.portOfArrival} onChange={(e) => set("portOfArrival", e.target.value.toUpperCase())} className={inputCls} /></F>
        <F label="โดย"><input value={f.arrivedBy} onChange={(e) => set("arrivedBy", e.target.value.toUpperCase())} className={inputCls} /></F>
        <F label="ประเภทวีซ่า" wide><input value={f.visaType} onChange={(e) => set("visaType", e.target.value.toUpperCase())} className={inputCls} /></F>
        {!isRun && <F label={`หมดอายุใหม่ (หลังต่อ)${(() => { const d = extensionExpiry(f.arrivalDate, f.admittedUntil, f.visaType, meta.extensionDays); return d && !f.newUntil ? ` คำนวณ ${fmtDdmmyyyy(d)}` : ""; })()}`}><DateIn value={f.newUntil ?? ""} onChange={(v) => set("newUntil", v)} /></F>}

        <F label="บ้านเลขที่"><input value={f.houseNo} onChange={(e) => set("houseNo", e.target.value.toUpperCase())} className={inputCls} /></F>
        <F label="ถนน"><input value={f.road} onChange={(e) => set("road", e.target.value.toUpperCase())} className={inputCls} /></F>
        <F label="แขวง/ตำบล"><input value={f.subDistrict} onChange={(e) => set("subDistrict", e.target.value.toUpperCase())} className={inputCls} /></F>
        <F label="เขต/อำเภอ"><input value={f.district} onChange={(e) => set("district", e.target.value.toUpperCase())} className={inputCls} /></F>
        <F label="จังหวัด"><input value={f.province} onChange={(e) => set("province", e.target.value.toUpperCase())} className={inputCls} /></F>
        <F label="รหัสไปรษณีย์"><input value={f.postalCode} onChange={(e) => set("postalCode", e.target.value)} className={inputCls} /></F>

        <F label="เอเจนซี่ / ผู้ส่ง"><AgentPicker value={f.agent} onChange={(v) => set("agent", v)} others={people.map((x) => x.fields.agent)} /></F>
        <F label="เอเจนซี่ย่อย (โน้ตของเอเจนซี่หลัก)"><input value={f.subAgent ?? ""} onChange={(e) => set("subAgent", e.target.value)} className={inputCls} placeholder="ที่เขาโน้ตมา เช่น 小王" /></F>
        <F label="กลุ่มจ่ายรวม (ไม่ใส่ = จัดเองตามเอเจนซี่ย่อย)"><input value={f.group ?? ""} onChange={(e) => set("group", e.target.value)} className={inputCls} placeholder="เช่น โรงงาน A · ใส่ - ถ้าจ่ายแยก" /></F>
        <F label="การเงิน">
          <select value={f.pay} onChange={(e) => { const v = e.target.value as PersonFields["pay"]; if (v !== "collect") onChange({ ...p, fields: { ...p.fields, pay: v, paidHow: "pending", paidAmount: "" } }); else set("pay", v); }} className={inputCls}>
            <option value="collect">เก็บเงิน</option><option value="paid">จ่ายแล้ว</option><option value="hold">🔒 รอโอน (hold พาสปอร์ต)</option><option value="nocollect">ไม่เก็บ</option>
          </select>
        </F>
        <F label="เก็บหน้างาน (บาท)"><input value={f.amount ? String(baseOf(f)) : ""} onChange={(e) => setMoney(e.target.value, f.extra ?? "")} className={inputCls} placeholder="4000" /></F>
        <F label="➕ ฝากเก็บเพิ่ม (บาท) — เอเจนซี่ฝากเก็บ"><input value={f.extra ?? ""} onChange={(e) => setMoney(f.amount ? String(baseOf(f)) : "", e.target.value)} className={inputCls} placeholder="เช่น 15000" /></F>
        {extraOf(f) > 0 && <F label={`ฝากเก็บเพิ่มค่าอะไร · รวมต้องเก็บ ${Number(f.amount || 0).toLocaleString()}`} wide><input value={f.extraNote ?? ""} onChange={(e) => set("extraNote", e.target.value)} className={inputCls} placeholder="เช่น อาเต่าฝากเก็บเงินสดจาก 群主" /></F>}
        <F label="ราคาเอเจนซี่"><input value={f.agentPrice ?? ""} onChange={(e) => set("agentPrice", e.target.value.replace(/[^\d]/g, ""))} className={inputCls} placeholder="เรียกเก็บเอเจนซี่" /></F>
        <F label="ต้นทุนจริง"><input value={f.cost ?? ""} onChange={(e) => set("cost", e.target.value.replace(/[^\d]/g, ""))} className={inputCls} placeholder="ค่าธรรมเนียม+ปรับ+VIP" /></F>
        <F label="รายการต้นทุน" wide><input value={f.costNote ?? ""} onChange={(e) => set("costNote", e.target.value)} className={inputCls} placeholder="เช่น ค่าธรรมเนียม 1900 + ค่าปรับ 1500 + หนังสือสถานทูต 500" /></F>
        <F label="หมายเหตุ" wide><input value={f.note} onChange={(e) => set("note", e.target.value)} className={inputCls} /></F>
        <F label="โทร"><input value={f.phone} onChange={(e) => set("phone", e.target.value)} className={inputCls} /></F>
      </div>
      <datalist id="today-agents">
        {Array.from(new Set(people.map((x) => x.fields.agent).filter(Boolean))).map((a) => <option key={a} value={a} />)}
      </datalist>
    </section>
  );
}

// Crop preview with drag / wheel; commits a re-rendered print-size JPEG.
function PhotoFrame({ aiPhoto, crop, onCommit }: { aiPhoto: Blob; crop: Crop; onCommit: (crop: Crop, photo: Blob) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const faceRef = useRef<HeadBox | null>(null);
  const cropRef = useRef<Crop>(crop);
  const dragRef = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const [fullUrl, setFullUrl] = useState("");

  useEffect(() => { cropRef.current = crop; }, [crop]);
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      nudge({ zoom: cropRef.current.zoom * (e.deltaY < 0 ? 1.02 : 1 / 1.02) });
    };
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => c.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    let alive = true;
    loadImage(aiPhoto).then((img) => {
      if (!alive) return;
      imgRef.current = img;
      faceRef.current = findHeadByBackground(img);
      paint();
    });
    const u = URL.createObjectURL(aiPhoto);
    setFullUrl(u);
    return () => { alive = false; URL.revokeObjectURL(u); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiPhoto]);

  function paint() {
    const img = imgRef.current, c = canvasRef.current;
    if (!img || !c) return;
    drawCrop(img, faceRef.current, cropRef.current, c, 240, 320);
  }
  async function commit() {
    const photo = await renderPhoto(aiPhoto, cropRef.current);
    onCommit({ ...cropRef.current }, photo);
  }
  function nudge(patch: Partial<Crop>) {
    const next = { ...cropRef.current, ...patch };
    next.zoom = Math.min(3, Math.max(0.5, next.zoom));
    next.dx = Math.min(1, Math.max(-1, next.dx));
    next.dy = Math.min(1, Math.max(-1, next.dy));
    cropRef.current = next;
    paint();
    commitSoon();
  }
  const STEP = 0.03;
  const nb = "rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-50";

  return (
    <div className="flex flex-col items-center gap-1.5">
    <canvas
      ref={canvasRef}
      width={240}
      height={320}
      className="h-40 w-[120px] cursor-grab rounded border border-slate-300 bg-white"
      title="ลากเพื่อเลื่อน · สกรอลเพื่อซูม"
      onPointerDown={(e) => { dragRef.current = { x: e.clientX, y: e.clientY, dx: cropRef.current.dx, dy: cropRef.current.dy }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => {
        const d = dragRef.current; if (!d) return;
        const rc = e.currentTarget.getBoundingClientRect();
        cropRef.current = { ...cropRef.current, dx: d.dx - (e.clientX - d.x) / rc.width, dy: d.dy - (e.clientY - d.y) / rc.height };
        paint();
      }}
      onPointerUp={() => { if (dragRef.current) { dragRef.current = null; commit(); } }}
      onDoubleClick={() => { if (fullUrl) window.open(fullUrl, "_blank"); }}
    />
    <div className="grid grid-cols-3 gap-1">
      <button type="button" className={nb} onClick={() => nudge({ zoom: cropRef.current.zoom * 1.06 })} title="ซูมเข้า">＋</button>
      <button type="button" className={nb} onClick={() => nudge({ dy: cropRef.current.dy - STEP })} title="เลื่อนขึ้น">▲</button>
      <button type="button" className={nb} onClick={() => nudge({ zoom: cropRef.current.zoom / 1.06 })} title="ซูมออก">－</button>
      <button type="button" className={nb} onClick={() => nudge({ dx: cropRef.current.dx - STEP })} title="เลื่อนซ้าย">◀</button>
      <button type="button" className={nb} onClick={() => nudge({ dy: cropRef.current.dy + STEP })} title="เลื่อนลง">▼</button>
      <button type="button" className={nb} onClick={() => nudge({ dx: cropRef.current.dx + STEP })} title="เลื่อนขวา">▶</button>
    </div>
    <button type="button" className={nb + " w-full"} onClick={() => nudge({ ...DEFAULT_CROP })}>รีเซ็ต</button>
    </div>
  );

  function commitSoon() {
    const w = window as unknown as { __todayCommitTimer?: number };
    if (w.__todayCommitTimer) window.clearTimeout(w.__todayCommitTimer);
    w.__todayCommitTimer = window.setTimeout(commit, 400);
  }
}

// The one-page board the user takes to the counter: photo, EN + CN name,
// agent + payment tag per person; office and issue date at the bottom.
const pill = (bg: string, fg: string, size = 12): React.CSSProperties => ({
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  height: size + 10, lineHeight: 1, padding: "0 9px", borderRadius: 4,
  fontSize: size, fontWeight: 600, background: bg, color: fg, whiteSpace: "nowrap", boxSizing: "border-box",
});
const wrapPill: React.CSSProperties = { whiteSpace: "normal", height: "auto", minHeight: 21, lineHeight: 1.25, padding: "3px 8px", maxWidth: "100%", textAlign: "center" };
const SummarySheet = forwardRef<HTMLDivElement, { people: Person[]; meta: DayMeta; mode: BoardMode; agentFilter?: string }>(function SummarySheet({ people: all, meta, mode, agentFilter = "" }, ref) {
  const o = OFFICES[meta.office];
  const isRun = mode === "run";
  const runSlot = RUN_SLOTS.find((s) => s.id === (meta.slot || "morning"));
  const people = all.filter((p) => !p.cancelled && !p.movedTo);   // counted
  const shown = all;                                                // drawn (ghosts included)
  const grouping = payGroups(all);                                  // customers who pay in one lump: tinted frame + letter
  const [dd, mm, yy] = meta.date.split("/");
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const thDays = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
  const cnDays = ["日", "一", "二", "三", "四", "五", "六"];
  const dateObj = dd && mm && yy ? new Date(Number(yy), Number(mm) - 1, Number(dd)) : null;
  const dateEn = dateObj ? `${dd} ${months[Number(mm) - 1] ?? mm} ${yy}` : meta.date;
  const dateTh = dateObj ? `วัน${thDays[dateObj.getDay()]}ที่ ${Number(dd)}` : "";
  const dateCn = dateObj ? `${yy}年${Number(mm)}月${Number(dd)}日 · 星期${cnDays[dateObj.getDay()]}` : "";
  const collect = people.filter((p) => p.fields.pay === "collect");
  const sum = collect.reduce((s, p) => s + (Number(p.fields.amount) || 0), 0);
  const received = collect.reduce((s, p) => s + ((p.fields.paidHow === "cash" || p.fields.paidHow === "transfer") ? (Number(p.fields.paidAmount || p.fields.amount) || 0) : 0), 0);
  const pendingN = collect.filter((p) => (p.fields.paidHow ?? "pending") === "pending").length;
  const waitingN = collect.filter((p) => p.fields.paidHow === "waiting").length;
  const waitingSum = collect.filter((p) => p.fields.paidHow === "waiting").reduce((s, p) => s + (Number(p.fields.amount) || 0), 0);
  const overstays = people.filter((p) => (overstayInfo(p.fields.arrivalDate, p.fields.admittedUntil, p.fields.visaType, meta.date, undefined, !isRun)?.days ?? 0) > 0).length;
  const theme = isRun ? runAgentTheme(agentFilter) : null;   // an agent's own look on the visa-run sheet
  const accent = theme?.accent ?? o.summaryAccent;
  const font = "system-ui, 'Noto Sans Thai', 'Noto Sans SC', 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
  const cols = shown.length <= 6 ? 6 : 8;
  // 8 columns need more room: the name + payment pill under a 90px photo
  // overflow a 900px sheet, so widen it instead of shrinking the cards
  const sheetW = cols === 8 ? 1040 : 900;
  return (
    <div ref={ref} style={{ width: sheetW, padding: 22, background: theme?.bg ?? o.summaryBg, fontFamily: font, position: "relative", boxSizing: "border-box", border: theme?.frame, borderRadius: theme ? 22 : undefined, overflow: theme ? "hidden" : undefined }}>
      {/* soft decorative circles */}
      <div style={{ position: "absolute", right: -60, top: -60, width: 220, height: 220, borderRadius: "50%", background: accent, opacity: 0.08 }} />
      <div style={{ position: "absolute", left: -40, bottom: -70, width: 180, height: 180, borderRadius: "50%", background: accent, opacity: 0.06 }} />
      <FestiveStrip />

      {/* header band */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: theme?.header ?? accent, color: "#fff", borderRadius: theme ? 22 : 14, padding: "12px 18px", boxShadow: "0 4px 14px rgba(0,0,0,.15)", position: "relative" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ fontSize: 34, lineHeight: 1 }}>{theme?.emoji ?? o.emoji}</div>
          <div>
            <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: 0.3, lineHeight: 1.1 }}>{isRun ? `🚗 VISA RUN · ${o.summaryTitle}` : o.summaryTitle}{agentFilter ? <span style={{ marginLeft: 10, fontSize: 15, fontWeight: 700, background: "rgba(255,255,255,.22)", borderRadius: 8, padding: "2px 10px", verticalAlign: "middle" }}>🏢 {agentFilter}</span> : null}</div>
            <div style={{ fontSize: 12, opacity: 0.9, marginTop: 3 }}>{isRun ? `รอบ${runSlot?.th ?? ""}${meta.flight ? ` · ✈ ${meta.flight}` : ""}${meta.landTime ? ` ลง ${meta.landTime}` : ""}${meta.returnBy ? ` · กลับถึงสนามบินก่อน ${meta.returnBy}` : ""}` : `${o.subtitle}${o.generator !== "none" ? ` · ต่อวีซ่า ${meta.extensionDays} วัน` : ""}`}</div>
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 11, letterSpacing: 2, opacity: 0.85 }}>📅 ISSUE DATE</div>
          <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.2 }}>{dateEn}</div>
          <div style={{ fontSize: 12, opacity: 0.95 }}>{dateTh} · {dateCn}</div>
        </div>
      </div>

      {/* people */}
      <div style={{ background: "rgba(255,255,255,.92)", borderRadius: 14, padding: "18px 16px 14px", marginTop: 12, boxShadow: "0 2px 10px rgba(0,0,0,.06)", position: "relative" }}>
        {shown.length === 0 && <div style={{ textAlign: "center", color: "#999", padding: 30 }}>ยังไม่มีลูกค้า</div>}
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: "22px 10px" }}>
          {shown.map((p, i) => {
            const ghost = !!(p.cancelled || p.movedTo);
            const f = p.fields;
            const amt = f.amount ? ` ${Number(f.amount).toLocaleString()}` : "";
            // on a per-agent sheet the agent is in the header, so the pill carries their sub-agent note instead
            const who = agentFilter ? (f.subAgent ? `${f.subAgent} ` : "") : (f.agent ? `${f.agent} ` : "");
            const got = f.paidAmount || f.amount ? ` ${Number(f.paidAmount || f.amount).toLocaleString()}` : "";
            const tag = f.pay === "collect"
              ? (f.paidHow === "cash" ? { bg: "#d2f4dd", fg: "#14532d", t: `💵 ${who}รับเงินสดแล้ว${got}` }
                : f.paidHow === "transfer" ? { bg: "#cfe9ff", fg: "#0b3d6b", t: `📲 ${who}โอนแล้ว${got}` }
                : f.paidHow === "waiting" ? { bg: "#ede9fe", fg: "#4c1d95", t: `🕓 ${who}รอโอน${amt}`.trim() }
                : f.paidHow === "agent" ? { bg: "#cfe9ff", fg: "#0b3d6b", t: `🏢 ${who}จ่ายที่เอเจนซี่` }
                : { bg: "#ffe66d", fg: "#4a3b00", t: `💰 ${who}เก็บ${amt}`.trim() })
              : f.pay === "paid" ? { bg: "#d2f4dd", fg: "#14532d", t: `✅ ${who}จ่ายแล้ว` }
              : f.pay === "hold" ? { bg: "#7c3aed", fg: "#ffffff", t: `🔒 ${who}รอโอน · hold พาส` } : { bg: "#dbeafe", fg: "#1e3a8a", t: `🤝 ${who}ไม่เก็บ` };
            const ov = overstayInfo(f.arrivalDate, f.admittedUntil, f.visaType, meta.date, undefined, !isRun);
            const grp = grouping.of.get(p.id);
            const gc = grp ? groupColor(grp) : null;
            return (
              <div key={p.id} style={{ textAlign: "center", position: "relative", opacity: ghost ? 0.75 : 1, minWidth: 0, ...(grp ? { background: gc!.bg, borderRadius: 6, boxShadow: `0 0 0 4px ${gc!.bg}, 0 0 0 6px ${gc!.edge}` } : {}) }}>
                <div style={{ position: "relative", display: "inline-block", filter: ghost ? "grayscale(1)" : undefined }}>
                  <SummaryPhoto person={p} />
                  {grp && <span style={{ position: "absolute", top: 20, left: -8, minWidth: 24, height: 24, padding: "0 4px", borderRadius: 7, background: gc!.edge, color: "#fff", fontSize: 14, fontWeight: 900, lineHeight: "24px", textAlign: "center", boxShadow: "0 1px 3px rgba(0,0,0,.3)", zIndex: 1 }}>{grp.letter}</span>}
                  {/* VIP: a big crown worn on the head — centred over the top edge of the photo, under the corner badges */}
                  {f.vip && <span style={{ position: "absolute", top: -22, left: "50%", transform: "translateX(-50%)", lineHeight: 0, filter: "drop-shadow(0 2px 2px rgba(0,0,0,.35))" }}><Crown w={64} /></span>}
                  {p.cancelled && (
                    <span style={{ position: "absolute", inset: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                      <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#dc2626" strokeWidth="3.5" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                    </span>
                  )}
                  {p.movedTo && (
                    <span style={{ position: "absolute", inset: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                      <svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12h14M13 6l6 6-6 6" /></svg>
                    </span>
                  )}
                  <span style={{ position: "absolute", top: -6, left: -6, width: 22, height: 22, borderRadius: "50%", background: accent, color: "#fff", fontSize: 11, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", boxShadow: "0 1px 3px rgba(0,0,0,.3)" }}>{i + 1}</span>
                  {ov && ov.days > 0 && <span style={{ position: "absolute", bottom: -6, right: -6, background: "#dc2626", color: "#fff", borderRadius: 6, fontSize: 10, fontWeight: 700, padding: "2px 5px" }}>⚠ +{ov.days}</span>}
                  {isRun && carById(f.car) && <span style={{ position: "absolute", top: -6, right: -6, background: carById(f.car)!.accent, color: "#fff", borderRadius: 6, fontSize: 10, fontWeight: 700, padding: "2px 5px", boxShadow: "0 1px 3px rgba(0,0,0,.3)" }}>🚗{f.car}{f.carTrip === "2" ? "·2" : ""}</span>}
                  {isRun && f.cambodia && <span style={{ position: "absolute", top: 18, right: -8, fontSize: 22, lineHeight: 1, filter: "drop-shadow(0 1px 2px rgba(0,0,0,.4))" }}>🐻</span>}
                  {isSpecialCare(f) && <span style={{ position: "absolute", bottom: -6, left: -7, lineHeight: 0, filter: "drop-shadow(0 1px 2px rgba(0,0,0,.35))" }}><SnowmanMark w={21} /></span>}
                  {!isRun && f.transfer && <span title="ย้ายเล่ม" style={{ position: "absolute", top: -13, right: -13, lineHeight: 0, filter: "drop-shadow(0 1px 2px rgba(0,0,0,.35))" }}><TransferMark w={36} /></span>}
                  {isRun && f.overstay && <span style={{ position: "absolute", top: 44, right: -8, fontSize: 22, lineHeight: 1, filter: "drop-shadow(0 1px 2px rgba(0,0,0,.4))" }}>🐢</span>}
                  {isRun && f.run === "RUN30" && <span style={{ position: "absolute", bottom: -6, left: -6, background: "#ea580c", color: "#fff", borderRadius: 6, fontSize: 10, fontWeight: 700, padding: "2px 5px" }}>+30</span>}
                  {p.arrived && (
                    <span style={{ position: "absolute", right: -8, bottom: 10, width: 34, height: 34, borderRadius: "50%", background: "#16a34a", border: "3px solid #fff", boxShadow: "0 2px 6px rgba(0,0,0,.35)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 13l4 4L19 7" /></svg>
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 10, fontWeight: 700, marginTop: 6, color: "#222", letterSpacing: 0.3 }}>{[f.lastName, f.firstName].filter(Boolean).join(" ") || "\u00a0"}</div>
                <div style={{ fontSize: 15, lineHeight: 1.2, color: "#111" }}>{f.chineseName || "\u00a0"}</div>
                {/* VIP: who pays the VIP fee — the customer on site, or the agent's bill */}
                {f.vip && (() => { const self = (f.vipPay === "customer" || !String(f.agent ?? "").trim() || String(f.agent).trim() === "ลูกค้าตรง"); return <div style={{ display: "inline-block", marginTop: 2, padding: "1px 7px", borderRadius: 999, fontSize: 9.5, fontWeight: 800, background: self ? "#d1fae5" : "#fef08a", color: self ? "#065f46" : "#854d0e" }}>👑 VIP · {self ? "ลค.จ่ายเอง" : "บิลเอเจ้น"}</div>; })()}
                {f.subAgent && <div style={{ fontSize: 10, color: "#4338ca", fontWeight: 700, marginTop: 2 }}>↳ {f.subAgent}</div>}
                <div style={{ marginTop: 5 }}>
                  {/* long tags (agent name + amount) wrap inside the column instead of spilling over the neighbour */}
                  {p.cancelled ? <span style={{ ...pill("#fee2e2", "#991b1b", 11), ...wrapPill }}>❌ ไม่มา</span>
                    : p.movedTo ? <span style={{ ...pill("#dbeafe", "#1e3a8a", 11), ...wrapPill }}>➡ เลื่อนไป {p.movedTo.slice(0, 5)}</span>
                    : <span style={{ ...pill(tag.bg, tag.fg, 11), ...wrapPill }}>{tag.t}</span>}
                </div>
                {f.note && <div style={{ fontSize: 10, color: "#666", marginTop: 3 }}>📝 {f.note}</div>}
              </div>
            );
          })}
        </div>
      </div>

      {/* footer */}
      {grouping.groups.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12, padding: "0 6px", position: "relative" }}>
          {grouping.groups.map((g) => { const c = groupColor(g); return (
            <span key={g.key} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: c.bg, color: c.fg, border: `2px solid ${c.edge}`, borderRadius: 999, padding: "2px 12px 2px 3px", fontSize: 13, fontWeight: 700 }}>
              <span style={{ background: c.edge, color: "#fff", borderRadius: 999, padding: "1px 9px", fontWeight: 900 }}>{g.letter}</span>
              {g.label} · {g.members.length} คน · เก็บรวม {groupTotal(g).toLocaleString()}{groupExtra(g) ? ` (รวมฝากเก็บเพิ่ม ${groupExtra(g).toLocaleString()})` : ""}
            </span>
          ); })}
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, padding: "0 6px", fontSize: 13, color: "#333", position: "relative" }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span style={pill("#fff", accent, 13)}>👥 {people.length} คน</span>
          {people.some((p) => p.arrived) && <span style={pill("#16a34a", "#fff", 13)}>✓ มาแล้ว {people.filter((p) => p.arrived).length}/{people.length}</span>}
          {pendingN > 0 && <span style={pill("#ffe66d", "#4a3b00", 13)}>💰 ต้องเก็บ {pendingN} คน รวม {sum.toLocaleString()} บาท</span>}
          {waitingN > 0 && <span style={pill("#ede9fe", "#4c1d95", 13)}>🕓 รอโอน {waitingN} คน {waitingSum.toLocaleString()} บาท</span>}
          {people.some((p) => p.fields.pay === "hold") && <span style={pill("#7c3aed", "#ffffff", 13)}>🔒 hold พาสปอร์ต {people.filter((p) => p.fields.pay === "hold").length} คน — รอเอเจนซี่ยืนยันโอน</span>}
          {received > 0 && <span style={pill("#d2f4dd", "#14532d", 13)}>💵 รับแล้ว {received.toLocaleString()} บาท</span>}
          {collect.length === 0 && people.length > 0 && <span style={pill("#d2f4dd", "#14532d", 13)}>✅ ไม่มีรายการเก็บเงิน</span>}
          {overstays > 0 && <span style={pill("#fee2e2", "#991b1b", 13)}>⚠ overstay {overstays} คน</span>}
          {!isRun && people.some((p) => p.fields.transfer) && <span style={pill("#bae6fd", "#0c4a6e", 13)}>📕 ย้ายเล่ม {people.filter((p) => p.fields.transfer).length} คน</span>}
          {people.some((p) => p.fields.vip) && <span style={pill("#fde047", "#713f12", 13)}>👑 VIP {people.filter((p) => p.fields.vip).length} คน · +{(people.filter((p) => p.fields.vip).length * 500).toLocaleString()} บาท</span>}
          {isRun && <span style={pill("#e0e7ff", "#3730a3", 13)}>🚗 {CARS.filter((c) => people.some((p) => p.fields.car === c.id)).length} คัน</span>}
          {isRun && people.some((p) => p.fields.run === "RUN30") && <span style={pill("#ffedd5", "#9a3412", 13)}>📄 ไปต่อ 30 วัน {people.filter((p) => p.fields.run === "RUN30").length}</span>}
          {shown.some((p) => p.cancelled) && <span style={pill("#fee2e2", "#991b1b", 13)}>❌ ไม่มา {shown.filter((p) => p.cancelled).length}</span>}
          {shown.some((p) => p.movedTo) && <span style={pill("#dbeafe", "#1e3a8a", 13)}>➡ เลื่อนวัน {shown.filter((p) => p.movedTo).length}</span>}
        </div>
        {/* the tri-lingual slogan is only for A-Tao's own per-agent sheet; the combined sheet and other agents' sheets stay plain */}
        {/อาเต่า/.test(agentFilter) && (
          <div style={{ textAlign: "right", lineHeight: 1.25 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: accent, letterSpacing: 1 }}>诚信经营 · 用心服务</div>
            <div style={{ fontSize: 11, color: "#444" }}>ซื่อสัตย์ จริงใจ ใส่ใจบริการ</div>
            <div style={{ fontSize: 10, color: "#555", fontStyle: "italic" }}>Integrity in Business, Care in Service</div>
          </div>
        )}
      </div>
    </div>
  );
});

// Counter-money sheet: one big row per person we must take money from (or
// whose passport is on hold), still-to-collect first. Narrow (640px) so the
// amounts stay readable on a phone without zooming. Numbers match the summary.
const MoneySheet = forwardRef<HTMLDivElement, { people: Person[]; meta: DayMeta; mode: BoardMode }>(function MoneySheet({ people: all, meta, mode }, ref) {
  const o = OFFICES[meta.office];
  const isRun = mode === "run";
  const font = "system-ui, 'Noto Sans Thai', 'Noto Sans SC', 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
  const money = (v: unknown) => (Number(v) || 0).toLocaleString();
  type Kind = "todo" | "waiting" | "hold" | "got" | "agent";
  const kindOf = (f: PersonFields): Kind => f.pay === "hold" ? "hold" : f.paidHow === "cash" || f.paidHow === "transfer" ? "got" : f.paidHow === "waiting" ? "waiting" : f.paidHow === "agent" ? "agent" : "todo";
  const ORDER: Kind[] = ["todo", "waiting", "hold", "got", "agent"];
  const rows = all.map((p, i) => ({ p, no: i + 1 }))
    .filter(({ p }) => !p.cancelled && !p.movedTo && (p.fields.pay === "collect" || p.fields.pay === "hold"))
    .map((r) => ({ ...r, kind: kindOf(r.p.fields) }))
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.no - b.no);
  const collect = rows.filter((r) => r.p.fields.pay === "collect");
  type Row = (typeof rows)[number];
  // a pay group becomes ONE card; everyone else keeps a row of their own. Still-to-collect units first.
  const grouping = payGroups(all);
  const units: { group: PayGroup | null; rows: Row[] }[] = [];
  for (const r of rows) {
    const g = grouping.of.get(r.p.id) ?? null;
    const u = g ? units.find((x) => x.group?.key === g.key) : undefined;
    if (u) u.rows.push(r); else units.push({ group: g, rows: [r] });
  }
  for (const u of units) u.rows.sort((a, b) => a.no - b.no);
  const rank = (u: { rows: Row[] }) => Math.min(...u.rows.map((r) => ORDER.indexOf(r.kind)));
  units.sort((a, b) => rank(a) - rank(b) || a.rows[0].no - b.rows[0].no);
  const amt = (r: { p: Person }) => Number(r.p.fields.amount) || 0;
  const todo = collect.filter((r) => r.kind === "todo"), waiting = collect.filter((r) => r.kind === "waiting"), got = collect.filter((r) => r.kind === "got");
  const sum = (xs: { p: Person }[]) => xs.reduce((s, r) => s + amt(r), 0);
  const gotSum = got.reduce((s, r) => s + (Number(r.p.fields.paidAmount || r.p.fields.amount) || 0), 0);
  const LOOK: Record<Kind, { bg: string; edge: string; fg: string; label: string }> = {
    todo: { bg: "#fff3b0", edge: "#f59e0b", fg: "#be123c", label: "💰 ต้องเก็บ" },
    waiting: { bg: "#ede9fe", edge: "#8b5cf6", fg: "#5b21b6", label: "🕓 รอโอน" },
    hold: { bg: "#f5d0fe", edge: "#c026d3", fg: "#86198f", label: "🔒 รอโอน · hold พาส" },
    got: { bg: "#d2f4dd", edge: "#22c55e", fg: "#166534", label: "" },
    agent: { bg: "#cfe9ff", edge: "#38bdf8", fg: "#0b3d6b", label: "🏢 จ่ายที่เอเจนซี่" },
  };
  // one card for a whole pay group: the lump to collect up top, a small tile per member underneath
  const groupCard = (g: PayGroup, rs: Row[]) => {
    const left = rs.filter((r) => r.kind === "todo" || r.kind === "waiting");
    const leftSum = left.reduce((s, r) => s + (Number(r.p.fields.amount) || 0), 0);
    const total = rs.reduce((s, r) => s + (Number(r.p.fields.amount) || 0), 0);
    const amounts = [...new Set(rs.map((r) => baseOf(r.p.fields)))];
    const extras = rs.filter((r) => extraOf(r.p.fields) > 0);
    const allDone = left.length === 0;
    const edge = allDone ? "#22c55e" : "#ec4899";
    return (
      <div key={g.key} style={{ background: allDone ? "#ecfdf3" : "#fff", border: `4px solid ${edge}`, borderRadius: 16, padding: "10px 12px 12px", opacity: allDone ? 0.85 : 1, boxShadow: "0 2px 8px rgba(0,0,0,.06)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ flex: "none", background: edge, color: "#fff", borderRadius: 12, padding: "4px 12px", fontSize: 22, fontWeight: 900, lineHeight: 1.2 }}>กลุ่ม {g.letter}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 21, fontWeight: 800, color: "#0f172a", lineHeight: 1.15, overflowWrap: "anywhere" }}>{g.label}</div>
            <div style={{ fontSize: 16, fontWeight: 700, color: "#475569" }}>{rs.length} คน{amounts.length === 1 ? ` × ${money(amounts[0])}` : ""} · เก็บรวบก้อนเดียว</div>
            {extras.map((r) => <div key={r.p.id} style={{ display: "inline-block", marginTop: 3, background: "#fde68a", color: "#92400e", borderRadius: 8, padding: "2px 8px", fontSize: 16, fontWeight: 800, lineHeight: 1.3, overflowWrap: "anywhere" }}>➕ ฝากเก็บเพิ่ม {money(extraOf(r.p.fields))}{r.p.fields.extraNote ? ` · ${r.p.fields.extraNote}` : ""}</div>)}
          </div>
          <div style={{ flex: "none", textAlign: "right" }}>
            <div style={{ fontSize: 42, fontWeight: 900, color: allDone ? "#166534" : "#be123c", lineHeight: 1, fontVariantNumeric: "tabular-nums", textDecoration: allDone ? "line-through" : undefined }}>{money(allDone ? total : leftSum)}</div>
            <div style={{ fontSize: 16, fontWeight: 800, color: allDone ? "#166534" : "#be123c", marginTop: 4, whiteSpace: "nowrap" }}>{allDone ? "✅ รับครบแล้ว" : left.length === rs.length ? "💰 ต้องเก็บ" : `💰 เหลือ ${left.length}/${rs.length} คน`}</div>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6, marginTop: 10 }}>
          {rs.map(({ p, no, kind }) => {
            const k = LOOK[kind];
            const f = p.fields;
            return (
              <div key={p.id} style={{ position: "relative", background: k.bg, border: `2px solid ${k.edge}`, borderRadius: 10, padding: "6px 4px 5px", textAlign: "center", minWidth: 0 }}>
                <div style={{ position: "absolute", top: -6, left: -6, width: 26, height: 26, borderRadius: "50%", background: o.summaryAccent, color: "#fff", fontSize: 13, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center" }}>{no}</div>
                <div style={{ position: "relative", display: "inline-block" }}>
                  <SummaryPhoto person={p} w={60} h={80} />
                  {f.vip && <span style={{ position: "absolute", top: -14, left: "50%", transform: "translateX(-50%)", lineHeight: 0 }}><Crown w={40} /></span>}
                  {isSpecialCare(f) && <span style={{ position: "absolute", bottom: -5, left: -6, lineHeight: 0 }}><SnowmanMark w={16} /></span>}
                </div>
                <div style={{ fontSize: 17, fontWeight: 800, color: "#0f172a", lineHeight: 1.15, marginTop: 2, overflowWrap: "anywhere" }}>{f.chineseName || f.lastName || "—"}</div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: "#475569", lineHeight: 1.15, overflowWrap: "anywhere" }}>{[f.lastName, f.firstName].filter(Boolean).join(" ")}</div>
                <div style={{ fontSize: 12, fontWeight: 800, color: k.fg, marginTop: 2 }}>{kind === "got" ? (f.paidHow === "cash" ? "💵 รับแล้ว" : "📲 โอนแล้ว") : kind === "waiting" ? "🕓 รอโอน" : kind === "agent" ? "🏢 เอเจนซี่" : amounts.length > 1 ? money(baseOf(f)) : p.arrived ? "มาแล้ว" : "ยังไม่จ่าย"}</div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };
  const tile = (bg: string, fg: string, label: string, big: string, sub: string) => (
    <div style={{ flex: 1, background: bg, color: fg, borderRadius: 14, padding: "10px 12px", textAlign: "center", boxShadow: "0 2px 8px rgba(0,0,0,.06)" }}>
      <div style={{ fontSize: 16, fontWeight: 700 }}>{label}</div>
      <div style={{ fontSize: 34, fontWeight: 900, lineHeight: 1.15, fontVariantNumeric: "tabular-nums" }}>{big}</div>
      <div style={{ fontSize: 15, fontWeight: 600, opacity: 0.85 }}>{sub}</div>
    </div>
  );
  return (
    <div ref={ref} style={{ width: 640, padding: 16, background: o.summaryBg, fontFamily: font, boxSizing: "border-box" }}>
      <div style={{ background: o.summaryAccent, color: "#fff", borderRadius: 16, padding: "12px 16px", boxShadow: "0 4px 14px rgba(0,0,0,.15)" }}>
        <div style={{ fontSize: 28, fontWeight: 900, lineHeight: 1.15 }}>💰 เก็บเงินหน้างาน</div>
        <div style={{ fontSize: 18, fontWeight: 700, opacity: 0.95, marginTop: 2 }}>{o.emoji} {isRun ? `VISA RUN · ${o.summaryTitle}` : o.summaryTitle} · {meta.date}</div>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        {tile(todo.length ? "#fff3b0" : "#d2f4dd", todo.length ? "#be123c" : "#166534", "ยังไม่ได้เก็บ", todo.length ? money(sum(todo)) : "ครบแล้ว ✅", `${todo.length} คน${todo.length && grouping.groups.length ? ` · ${units.filter((u) => u.rows.some((r) => r.kind === "todo")).length} ก้อน` : ""}`)}
        {tile("#d2f4dd", "#166534", "รับแล้ว", money(gotSum), `${got.length}/${collect.length} คน`)}
        {waiting.length > 0 && tile("#ede9fe", "#5b21b6", "รอโอน", money(sum(waiting)), `${waiting.length} คน`)}
      </div>
      <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
        {units.map((u) => u.group ? groupCard(u.group, u.rows) : ((({ p, no, kind }: Row) => {
          const f = p.fields;
          const k = LOOK[kind];
          const done = kind === "got";
          const label = done ? (f.paidHow === "cash" ? "💵 รับเงินสดแล้ว" : "📲 โอนแล้ว") : k.label;
          const shownAmt = done ? Number(f.paidAmount || f.amount) || 0 : Number(f.amount) || 0;
          const who = [f.agent, f.subAgent ? `↳ ${f.subAgent}` : ""].filter(Boolean).join(" ");
          return (
            <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 12, background: k.bg, borderLeft: `10px solid ${k.edge}`, borderRadius: 14, padding: "8px 12px 8px 10px", opacity: done || kind === "agent" ? 0.8 : 1, boxShadow: "0 2px 8px rgba(0,0,0,.06)" }}>
              <div style={{ width: 44, height: 44, flex: "none", borderRadius: "50%", background: o.summaryAccent, color: "#fff", fontSize: 22, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center" }}>{no}</div>
              <div style={{ flex: "none", position: "relative" }}>
                <SummaryPhoto person={p} w={66} h={88} />
                {isSpecialCare(f) && <span style={{ position: "absolute", bottom: -5, left: -6, lineHeight: 0, filter: "drop-shadow(0 1px 2px rgba(0,0,0,.35))" }}><SnowmanMark w={16} /></span>}
                {f.vip && <span style={{ position: "absolute", top: -16, left: "50%", transform: "translateX(-50%)", lineHeight: 0, filter: "drop-shadow(0 2px 2px rgba(0,0,0,.35))" }}><Crown w={46} /></span>}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: "#0f172a", lineHeight: 1.15, overflowWrap: "anywhere" }}>{[f.lastName, f.firstName].filter(Boolean).join(" ") || f.passportNo || "—"}</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: "#334155", lineHeight: 1.2 }}>{f.chineseName}</div>
                {who && <div style={{ fontSize: 15, color: "#475569", marginTop: 1, overflowWrap: "anywhere" }}>{who}</div>}
                {extraOf(f) > 0 && <div style={{ display: "inline-block", marginTop: 3, background: "#fde68a", color: "#92400e", borderRadius: 8, padding: "2px 8px", fontSize: 15, fontWeight: 800, lineHeight: 1.3, overflowWrap: "anywhere" }}>{money(baseOf(f))} ➕ ฝากเก็บเพิ่ม {money(extraOf(f))}{f.extraNote ? ` · ${f.extraNote}` : ""}</div>}
              </div>
              <div style={{ flex: "none", textAlign: "right" }}>
                {kind !== "hold" && kind !== "agent" && <div style={{ fontSize: 40, fontWeight: 900, color: k.fg, lineHeight: 1, fontVariantNumeric: "tabular-nums", textDecoration: done ? "line-through" : undefined }}>{shownAmt ? money(shownAmt) : "?"}</div>}
                <div style={{ fontSize: 16, fontWeight: 800, color: k.fg, marginTop: 4, whiteSpace: "nowrap" }}>{label}{p.arrived && !done ? " · มาแล้ว" : ""}</div>
              </div>
            </div>
          );
        })(u.rows[0])))}
      </div>
      <div style={{ marginTop: 10, textAlign: "center", fontSize: 15, fontWeight: 700, color: "#475569" }}>แผนเก็บ {collect.length} คน รวม {money(sum(collect))} บาท · เลขตรงกับรูป Summary</div>
    </div>
  );
});

function SummaryPhoto({ person: p, w = 90, h = 120 }: { person: Person; w?: number; h?: number }) {
  const blob = p.photo ?? p.files.find((x) => x.kind === "selfie")?.blob ?? p.files.find((x) => x.kind === "passport")?.blob ?? null;
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!blob) { setUrl(""); return; }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="" style={{ width: w, height: h, objectFit: "cover", borderRadius: 4, boxShadow: "0 1px 3px rgba(0,0,0,.25)" }} /> : <div style={{ width: w, height: h, background: "#eee", borderRadius: 4, margin: "0 auto" }} />;
}

function Thumb({ doc }: { doc: DocFile }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (doc.mime === "application/pdf") { setUrl(""); return; }
    const u = URL.createObjectURL(doc.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [doc.blob, doc.mime]);
  if (doc.mime === "application/pdf") {
    return <div className="flex h-20 items-center justify-center rounded bg-slate-100 text-xs font-semibold text-slate-600">PDF</div>;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt={doc.name} className="h-20 w-full cursor-zoom-in rounded object-cover" onClick={() => window.open(url, "_blank")} /> : <div className="h-20 rounded bg-slate-100" />;
}

function DropZone({ onFiles, disabled }: { onFiles: (f: FileList | File[]) => void; disabled: boolean }) {
  const [over, setOver] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) onFiles(files);
    }
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [onFiles]);
  return (
    <div
      onClick={() => !disabled && ref.current?.click()}
      onDragEnter={(e) => { e.preventDefault(); setOver(true); }}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { e.preventDefault(); setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) onFiles(e.dataTransfer.files); }}
      className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${over ? "border-indigo-500 bg-indigo-50" : "border-slate-300 bg-white"} ${disabled ? "opacity-60" : ""}`}
    >
      <p className="text-base font-semibold text-slate-800">ลากรูปทั้งวันลงที่นี่ — พาสปอร์ต ตราเข้าเมือง เซลฟี่ และ TM30 (PDF) ปนกันได้</p>
      <p className="mt-1 text-xs text-slate-500">ระบบจัดกลุ่มตามลำดับไฟล์: พาสปอร์ตใบใหม่ = คนใหม่ รูปถัดไปเป็นของคนนั้น · วางจากคลิปบอร์ดได้ (Ctrl+V)</p>
      <input ref={ref} type="file" multiple accept="image/*,.pdf" hidden onChange={(e) => { if (e.target.files) onFiles(e.target.files); e.target.value = ""; }} />
    </div>
  );
}

// ---------- small UI bits ----------

const inputCls = "w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/30";
const inputHiCls = "w-full rounded-md border border-yellow-400 bg-yellow-50 px-2 py-1.5 text-sm font-semibold text-yellow-900 focus:outline-none";
const btnCls = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";
const btnPrimaryCls = "rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300";
const btnDangerCls = "rounded-lg border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50";

// Dropdown of the main agents (most frequent first) + ลูกค้าตรง + any other
// name already used today; "อื่น ๆ" opens a text box for a new agent.
function AgentPicker({ value, onChange, others }: { value: string; onChange: (v: string) => void; others: string[] }) {
  const known = [...MAIN_AGENTS, DIRECT_CUSTOMER];
  const extra = Array.from(new Set(others.filter((a) => a && !known.includes(a))));
  const isKnown = !value || known.includes(value) || extra.includes(value);
  const [custom, setCustom] = useState(!isKnown);
  const showText = custom || !isKnown;
  return (
    <div className="flex gap-1">
      <select value={showText ? "__other" : value} onChange={(e) => { const v = e.target.value; if (v === "__other") { setCustom(true); onChange(""); } else { setCustom(false); onChange(v); } }} className={inputCls + (showText ? " w-24 shrink-0" : "")}>
        <option value="">— เลือก —</option>
        {MAIN_AGENTS.map((a) => <option key={a} value={a}>{a}</option>)}
        <option value={DIRECT_CUSTOMER}>👤 {DIRECT_CUSTOMER}</option>
        {extra.length > 0 && <optgroup label="วันนี้">{extra.map((a) => <option key={a} value={a}>{a}</option>)}</optgroup>}
        <option value="__other">✏️ อื่น ๆ (พิมพ์)</option>
      </select>
      {showText && <input autoFocus={custom && !value} value={value} onChange={(e) => onChange(e.target.value)} className={inputCls} placeholder="ชื่อเอเจนซี่ใหม่" />}
    </div>
  );
}

function F({ label, children, hi, wide }: { label: string; children: React.ReactNode; hi?: boolean; wide?: boolean }) {
  return (
    <label className={`block ${wide ? "sm:col-span-2" : ""}`}>
      <span className={`mb-0.5 block text-[11px] ${hi ? "font-semibold text-yellow-800" : "text-slate-500"}`}>{label}</span>
      {children}
    </label>
  );
}

// "1845" → "18:45"
function formatTimeMask(raw: string): string {
  const d = raw.replace(/[^\d]/g, "").slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
}
function formatDateMask(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function DateIn({ value, onChange, hi }: { value: string; onChange: (v: string) => void; hi?: boolean }) {
  return <input value={value} onChange={(e) => onChange(formatDateMask(e.target.value))} placeholder="DD/MM/YYYY" inputMode="numeric" maxLength={10} className={hi ? inputHiCls : inputCls} />;
}
