// 🎄 Seasonal trim for the pictures sent to customers and agents (summary sheets, visa-run customer cards, bills).
// Shows only from 16 to 31 December (Bangkok time); every other day it renders nothing.
// Plain SVG and flex only — no emoji, no hooks — so the same strip works in the browser pictures (html-to-image)
// and in the server-drawn summary (next/og).
import React from "react";

export function isFestive(now: Date = new Date()): boolean {
  const d = new Date(now.getTime() + 7 * 3600 * 1000);
  return d.getUTCMonth() === 11 && d.getUTCDate() >= 16;
}
const nextYear = () => new Date(Date.now() + 7 * 3600 * 1000).getUTCFullYear() + 1;

const Tree = ({ s }: { s: number }) => (
  <svg width={s} height={s} viewBox="0 0 32 32">
    <rect x="14" y="25" width="4" height="5" fill="#92400e" />
    <polygon points="16,3 8,13 24,13" fill="#22c55e" />
    <polygon points="16,9 6,20 26,20" fill="#16a34a" />
    <polygon points="16,15 4,27 28,27" fill="#15803d" />
    <polygon points="16,0 17.2,2.6 20,2.9 17.9,4.7 18.5,7.4 16,6 13.5,7.4 14.1,4.7 12,2.9 14.8,2.6" fill="#facc15" />
    <circle cx="13" cy="12" r="1.3" fill="#f43f5e" /><circle cx="19" cy="17" r="1.3" fill="#38bdf8" />
    <circle cx="11" cy="22" r="1.3" fill="#facc15" /><circle cx="21" cy="24" r="1.3" fill="#f43f5e" /><circle cx="16" cy="21" r="1.3" fill="#ffffff" />
  </svg>
);
const Snowman = ({ s }: { s: number }) => (
  <svg width={s} height={s} viewBox="0 0 32 32">
    <circle cx="16" cy="22" r="8.5" fill="#ffffff" stroke="#7dd3fc" strokeWidth="1.2" />
    <circle cx="16" cy="10.5" r="5.5" fill="#ffffff" stroke="#7dd3fc" strokeWidth="1.2" />
    <rect x="11.5" y="1.5" width="9" height="5" rx="1" fill="#334155" /><rect x="9.5" y="5.6" width="13" height="1.8" rx="0.9" fill="#334155" />
    <circle cx="14" cy="9.8" r="0.9" fill="#0f172a" /><circle cx="18" cy="9.8" r="0.9" fill="#0f172a" />
    <polygon points="16,11 21,12.2 16,13" fill="#fb923c" />
    <rect x="10.5" y="14.3" width="11" height="2.6" rx="1.3" fill="#ef4444" /><rect x="18.5" y="15" width="2.6" height="6" rx="1.2" fill="#ef4444" />
    <circle cx="16" cy="20" r="1" fill="#0f172a" /><circle cx="16" cy="24" r="1" fill="#0f172a" />
  </svg>
);
const SantaHat = ({ s }: { s: number }) => (
  <svg width={s} height={s} viewBox="0 0 32 32">
    <path d="M5 23 C7 11 14 4 24 6 C20 9 23 15 26 23 Z" fill="#ef4444" />
    <rect x="3" y="21.5" width="25" height="6.5" rx="3.2" fill="#ffffff" stroke="#e2e8f0" strokeWidth="0.8" />
    <circle cx="25.5" cy="6.5" r="3.6" fill="#ffffff" stroke="#e2e8f0" strokeWidth="0.8" />
  </svg>
);
const Gift = ({ s }: { s: number }) => (
  <svg width={s} height={s} viewBox="0 0 32 32">
    <rect x="5" y="13" width="22" height="16" rx="2" fill="#f43f5e" /><rect x="3.5" y="9" width="25" height="6" rx="2" fill="#fb7185" />
    <rect x="14" y="9" width="4" height="20" fill="#fde047" />
    <path d="M16 9 C11 2 6 6 10 9 Z" fill="#fde047" /><path d="M16 9 C21 2 26 6 22 9 Z" fill="#fde047" />
  </svg>
);
const Flake = ({ s }: { s: number }) => (
  <svg width={s} height={s} viewBox="0 0 16 16">
    <line x1="8" y1="1" x2="8" y2="15" stroke="#7dd3fc" strokeWidth="1.6" strokeLinecap="round" />
    <line x1="2" y1="4.5" x2="14" y2="11.5" stroke="#7dd3fc" strokeWidth="1.6" strokeLinecap="round" />
    <line x1="2" y1="11.5" x2="14" y2="4.5" stroke="#7dd3fc" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

/** A thin garland row for the top of a sheet. h = its height in px, mb = gap below it. */
export function FestiveStrip({ h = 36, mb = 10, force = false }: { h?: number; mb?: number; force?: boolean }) {
  if (!force && !isFestive()) return null;
  const s = Math.round(h * 0.86), f = Math.round(h * 0.42);
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: h, marginBottom: mb, padding: `0 ${Math.round(h * 0.3)}px`, borderRadius: h / 2, backgroundColor: "rgba(255,255,255,0.72)", position: "relative", boxSizing: "border-box" }}>
      <div style={{ display: "flex", alignItems: "center", gap: Math.round(h * 0.12) }}><Tree s={s} /><Snowman s={s} /><Flake s={f} /></div>
      {/* Chinese first — most agents and customers read Chinese */}
      <div style={{ display: "flex", alignItems: "center", gap: Math.round(h * 0.28), fontSize: Math.round(h * 0.38), fontWeight: 800, letterSpacing: 0.3, lineHeight: 1, whiteSpace: "nowrap" }}>
        <span style={{ color: "#dc2626" }}>圣诞快乐 Merry Christmas</span>
        <span style={{ color: "#16a34a" }}>{`新年快乐 Happy New Year ${nextYear()}`}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: Math.round(h * 0.12) }}><Flake s={f} /><SantaHat s={s} /><Gift s={s} /><Tree s={s} /></div>
    </div>
  );
}
