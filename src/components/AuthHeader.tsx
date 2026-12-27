"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession, signOut } from "next-auth/react";

// Site menu, shown above every gated page (proxy.ts gates all app routes, so a
// session is always present when this renders — guarded anyway).
//
// The pages are sorted into four sections by the kind of work, instead of one
// long row in the order they were built:
//   row 1 — the four sections (on a phone: a bar fixed to the bottom, thumb-sized)
//   row 2 — the pages of the section you are in
// Tapping a section opens its first page.
type Page = { href: string; label: string };
type Section = { id: string; icon: string; label: string; on: string; soft: string; hover: string; text: string; pages: Page[] };

export const SECTIONS: Section[] = [
  { id: "daily", icon: "📋", label: "งานประจำวัน", on: "bg-pink-500 text-white", soft: "bg-pink-50", hover: "hover:bg-pink-50", text: "text-pink-600", pages: [
    { href: "/today", label: "ต่อวีซ่า (งานวันนี้)" },
    { href: "/field", label: "📱 หน้างาน (มือถือ)" },
    { href: "/visarun", label: "🚗 Visa Run" },
    { href: "/d90", label: "📥 90 วัน" },
    { href: "/todo", label: "📝 งานค้าง" },
  ] },
  { id: "case", icon: "🗂", label: "งานรายเคส", on: "bg-sky-500 text-white", soft: "bg-sky-50", hover: "hover:bg-sky-50", text: "text-sky-600", pages: [
    { href: "/jobs", label: "วีซ่ายาว" },
    { href: "/visarun/ahead", label: "🚗 รันจองล่วงหน้า" },
    { href: "/vfs/status", label: "📋 สถานะเอกสาร VFS" },
    { href: "/nonb", label: "✅ Non-B 90 วัน" },
    { href: "/nonb1y", label: "✅ ต่อ Non-B 1 ปี" },
    { href: "/tm87", label: "📄 TM.87" },
    { href: "/tm8", label: "🛫 TM.8 Re-entry" },
    { href: "/single", label: "ฟอร์มทีละคน" },
  ] },
  { id: "money", icon: "💰", label: "การเงิน", on: "bg-emerald-500 text-white", soft: "bg-emerald-50", hover: "hover:bg-emerald-50", text: "text-emerald-600", pages: [
    { href: "/ledger", label: "📒 บัญชีเอเจนต์" },
    { href: "/slips", label: "🧾 สลิป" },
    { href: "/slips/stats", label: "📊 สถิติเงินโอนเข้า" },
    { href: "/dashboard", label: "📊 Dashboard" },
  ] },
  { id: "tools", icon: "🧰", label: "เครื่องมือ", on: "bg-amber-400 text-white", soft: "bg-amber-50", hover: "hover:bg-amber-50", text: "text-amber-600", pages: [
    { href: "/links", label: "🔗 ลิงก์ส่งลูกค้า" },
    { href: "/backup", label: "💾 สำรองข้อมูล" },
    { href: "/history", label: "🗄 ประวัติลูกค้า" },
    { href: "/expiry", label: "⏰ ใกล้หมดอายุ" },
    { href: "/overstay", label: "เช็ค Overstay" },
  ] },
];

// set on the trial deployment only, so nobody mistakes it for the site in daily use
const SITE_LABEL = process.env.NEXT_PUBLIC_SITE_LABEL ?? "";
// 📝 tasks waiting today (or left over) — shown on every page until they are ticked off
function TodoPill({ path }: { path: string }) {
  const [n, setN] = useState<{ due: number; late: number; flight?: { time: string; flight: string; count: number; soon: boolean } } | null>(null);
  useEffect(() => {
    let off = false;
    const load = () => fetch("/api/todo?count=1", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (!off && j) setN(j); }).catch(() => {});
    load();
    const t = setInterval(load, 120_000);
    return () => { off = true; clearInterval(t); };
  }, [path]);
  if (!n || (n.due === 0 && !n.flight)) return null;
  return (
    <>
      {n.flight && <a href="/todo" title={`visa run ${n.flight.flight} เครื่องลงเชียงราย ${n.flight.time}`} className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-extrabold text-white ${n.flight.soon ? "animate-pulse bg-sky-600" : "bg-sky-400"}`}>✈️ ลง {n.flight.time} · {n.flight.count} คน</a>}
      {n.due > 0 && <a href="/todo" className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-extrabold text-white ${n.late > 0 ? "animate-pulse bg-red-500" : "bg-amber-500"}`}>📝 งานค้าง {n.due}</a>}
    </>
  );
}

// The old address still opens the old copy of the data. Work entered there does NOT reach the
// site in use — say so loudly, with a way straight to the same page on the new one.
const OLD_HOST = "tm7.toyka.net", NEW_ORIGIN = "https://office.toyka.net";
function OldSiteBar({ path }: { path: string }) {
  const [old, setOld] = useState(false);
  useEffect(() => { setOld(window.location.hostname === OLD_HOST); }, []);
  if (!old) return null;
  return (
    <div className="bg-red-600 px-3 py-2.5 text-center text-sm font-extrabold text-white print:hidden">
      ⚠️ นี่คือเว็บเก่า — งานที่คีย์หรืออัปโหลดที่นี่จะไม่ไปเว็บใหม่{" "}
      <a href={`${NEW_ORIGIN}${path}`} className="ml-1 inline-block rounded-full bg-white px-3 py-0.5 text-red-700 underline">ไปที่ office.toyka.net →</a>
    </div>
  );
}

const isAt = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

export default function AuthHeader() {
  const { data: session } = useSession();
  const path = usePathname() ?? "";
  const user = session?.user;
  // monthly backup: from the 1st, a reminder stays on the menu until last month's file has been downloaded
  const [backupDue, setBackupDue] = useState("");
  useEffect(() => {
    if (!user) return;
    fetch("/api/backup?state=1", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j: { due?: string } | null) => setBackupDue(j?.due ?? "")).catch(() => undefined);
  }, [user, path]);
  if (!user) return null;
  const current = SECTIONS.find((s) => s.pages.some((p) => isAt(path, p.href)));

  return (
    <>
      <OldSiteBar path={path} />
      <div className="border-b border-slate-200 bg-white print:hidden">
        {/* row 1: sections (desktop) + who is signed in */}
        <div className="mx-auto flex w-full max-w-5xl items-center gap-2 px-3 py-2 sm:px-6">
          <a href="/today" className="shrink-0 rounded-xl bg-slate-900 px-2.5 py-1 text-sm font-extrabold text-white">TM7</a>
          {backupDue && path !== "/backup" && <a href="/backup" className="shrink-0 rounded-full bg-pink-500 px-2.5 py-0.5 text-xs font-extrabold text-white">💾 ถึงรอบสำรองเดือน {backupDue.slice(5, 7)}/{backupDue.slice(0, 4)}</a>}
          {SITE_LABEL && <span className="shrink-0 rounded-full bg-amber-300 px-2 py-0.5 text-xs font-extrabold text-amber-900">{SITE_LABEL}</span>}
          <TodoPill path={path} />
          <nav className="hidden flex-1 items-center gap-1 sm:flex" aria-label="หมวดงาน">
            {SECTIONS.map((s) => (
              <a key={s.id} href={s.pages[0].href} aria-current={current?.id === s.id ? "true" : undefined}
                className={`rounded-xl px-3 py-1.5 text-sm font-bold ${current?.id === s.id ? s.on : `${s.text} ${s.hover}`}`}>{s.icon} {s.label}</a>
            ))}
          </nav>
          <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-700 sm:hidden">{current ? `${current.icon} ${current.label}` : ""}</span>
          <span className="hidden max-w-[14rem] truncate text-xs text-slate-400 lg:inline">{user.email ?? user.name}</span>
          <button type="button" onClick={() => signOut({ callbackUrl: "/" })} className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50">ออกจากระบบ</button>
        </div>
        {/* row 2: the pages of this section */}
        {current && (
          <div className={`${current.soft} border-t border-slate-100`}>
            <nav className="mx-auto flex w-full max-w-5xl items-center gap-1.5 overflow-x-auto px-3 py-1.5 sm:px-6" aria-label={current.label}>
              {current.pages.map((p) => {
                const here = isAt(path, p.href);
                return <a key={p.href} href={p.href} aria-current={here ? "page" : undefined} className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold ${here ? current.on : `bg-white ${current.text}`}`}>{p.label}</a>;
              })}
            </nav>
          </div>
        )}
      </div>

      {/* phone: the four sections as a bar under the thumb */}
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden print:hidden" aria-label="หมวดงาน">
        {SECTIONS.map((s) => {
          const here = current?.id === s.id;
          return (
            <a key={s.id} href={s.pages[0].href} aria-current={here ? "true" : undefined} className={`flex flex-col items-center gap-0.5 px-1 py-1.5 text-[11px] font-bold ${here ? s.text : "text-slate-500"}`}>
              <span className={`flex h-8 w-12 items-center justify-center rounded-full text-lg ${here ? s.soft : ""}`}>{s.icon}</span>
              {s.label}
            </a>
          );
        })}
      </nav>
    </>
  );
}
