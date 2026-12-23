import type { Json, MacroResult } from "../types.js";
import { arr, num } from "./util.js";

export function analyzeMacroShield(macroIndicators: Json, calendarEvents: Json = [], windowDays = 14, now: Date = new Date()): MacroResult {
  const ind = arr(macroIndicators?.data ?? macroIndicators);
  let pressure = 0;
  const drivers: string[] = [];
  for (const i of ind) {
    const v = num(i?.value), p = num(i?.priorValue);
    if (v === undefined || p === undefined || v === p) continue;
    const up = v > p;
    const cat = String(i?.category ?? "").toLowerCase();
    const label = String(i?.label ?? i?.seriesId ?? "indicator");
    let delta = 0;
    if (/inflation|price|cpi|pce/.test(cat)) delta = up ? 1 : -1;
    else if (/rate|yield|policy/.test(cat)) delta = up ? 1 : -1;
    else if (/employ|job|labor/.test(cat)) delta = /unemploy|claims/i.test(label) ? (up ? 1 : -1) : (up ? -1 : 1);
    if (delta) { pressure += delta; drivers.push(`${label}: ${p} -> ${v} (${delta > 0 ? "risk-off" : "risk-on"} pressure)`); }
  }
  const regime = pressure >= 2 ? "RISK-OFF" : pressure <= -2 ? "RISK-ON" : "NEUTRAL";
  const end = now.getTime() + windowDays * 86400000;
  const start = now.getTime() - 86400000;
  const blackoutWindows = arr(calendarEvents?.data ?? calendarEvents)
    .filter((e) => {
      if (num(e?.importance) !== 3) return false;
      const t = Date.parse(String(e?.date));
      return Number.isFinite(t) && t >= start && t <= end;
    })
    .map((e) => ({ date: String(e.date), time: e.time ? String(e.time) : undefined, title: String(e.title ?? "event"), category: e.category ? String(e.category) : undefined }));
  return { regime, pressureScore: pressure, sizingMultiplier: regime === "RISK-OFF" ? 0.5 : regime === "NEUTRAL" ? 0.75 : 1.0, drivers, blackoutWindows };
}
