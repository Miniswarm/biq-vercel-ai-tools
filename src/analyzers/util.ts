import type { Json, SeriesStat } from "../types.js";

export const num = (v: unknown): number | undefined => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return undefined;
};
export const arr = (v: unknown): Json[] => (Array.isArray(v) ? v : []);
export const isObj = (v: unknown): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

const ISO_DATE = /^\d{4}-\d\d-\d\d/;
const TIME_KEY = /^(t|date|day|week|month|ts|time|timestamp|block_time|block_date|period|asof|as_of|dt)$/i;
const SKIP_KEY = /(^x$|rank|_id$|^id$|chain|block_number|^block$|address|hash)/i;

/** Sortable time of a row/point, only when it is unambiguous (ISO date string or a number under a time key). */
function timeOf(r: Record<string, Json>): number | undefined {
  for (const [k, v] of Object.entries(r)) {
    if (!TIME_KEY.test(k)) continue;
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && ISO_DATE.test(v)) { const t = Date.parse(v); if (Number.isFinite(t)) return t; }
  }
  return undefined;
}
/** Oldest first, but only when every row carries a usable time; otherwise the given order is kept. */
function oldestFirst(rows: Json[]): Json[] {
  if (rows.length < 2 || !rows.every((r) => isObj(r) && timeOf(r) !== undefined)) return rows;
  return [...rows].sort((a, b) => timeOf(a)! - timeOf(b)!);
}

/** Unit string of a panel ("usd", "percent", ...), lower-cased; "" when absent. */
export const unitOf = (panel: Json): string => (isObj(panel?.data) && typeof panel.data.unit === "string" ? panel.data.unit.toLowerCase() : "");
export const isRatioUnit = (unit: string): boolean => /(%|percent|pct|ratio|bps|rate|apy|apr)/i.test(unit);

/** Labelled buckets of a bar-style panel: `data.bars` (or plain rows) of `{ label, value }`. */
export function extractBars(panel: Json): { label: string; value: number }[] {
  const d = panel?.data;
  const rows: Json[] = Array.isArray(d) ? d : isObj(d) ? arr(d.bars ?? d.rows ?? d.buckets ?? d.data) : [];
  const out: { label: string; value: number }[] = [];
  rows.forEach((r, i) => {
    if (!isObj(r)) return;
    const v = num(r.value ?? r.v ?? r.y ?? r.amount);
    if (v !== undefined) out.push({ label: String(r.label ?? r.name ?? r.bucket ?? `#${i + 1}`), value: v });
  });
  return out;
}

/**
 * Pull the points of a panel's data into named numeric series, oldest point first.
 * Accepts `data.series[] = { name, points|data|values: [{ t, v }] }`, plain row arrays, and `data.rows|points|bars`.
 */
export function extractSeries(panel: Json): { name: string; values: number[] }[] {
  const out: { name: string; values: number[] }[] = [];
  const d = panel?.data;
  const rows: Json[] = Array.isArray(d) ? d : isObj(d) ? arr(d.rows ?? d.points ?? d.series ?? d.bars ?? d.data) : [];
  if (isObj(d) && Array.isArray(d.series) && d.series.every((s: Json) => isObj(s) && Array.isArray(s.data ?? s.points ?? s.values))) {
    for (const s of d.series) {
      const pts = oldestFirst(arr(s.data ?? s.points ?? s.values)).map((p) => (isObj(p) ? num(p.value ?? p.y ?? p.v) : num(p))).filter((x): x is number => x !== undefined);
      if (pts.length) out.push({ name: String(s.name ?? s.label ?? s.id ?? "series"), values: pts });
    }
    return out;
  }
  const bag = new Map<string, number[]>();
  for (const r of oldestFirst(rows)) {
    if (isObj(r)) {
      for (const [k, v] of Object.entries(r)) {
        const n = num(v);
        if (n !== undefined && !TIME_KEY.test(k) && !SKIP_KEY.test(k)) {
          if (!bag.has(k)) bag.set(k, []);
          bag.get(k)!.push(n);
        }
      }
    } else {
      const n = num(r);
      if (n !== undefined) {
        if (!bag.has("value")) bag.set("value", []);
        bag.get("value")!.push(n);
      }
    }
  }
  for (const [name, values] of bag) out.push({ name, values });
  return out;
}

export function median(xs: number[]): number {
  const y = [...xs].sort((a, b) => a - b);
  const m = Math.floor(y.length / 2);
  return y.length % 2 ? y[m] : (y[m - 1] + y[m]) / 2;
}
/**
 * Baseline to compare the latest point against: the median of up to `window` points before it.
 * A single noisy point (a one-day dip or spike) therefore cannot fake a large move.
 */
export function trailingBaseline(values: number[], window = 7): { baseline: number; points: number } | undefined {
  const prev = values.slice(0, -1).slice(-window);
  return prev.length ? { baseline: median(prev), points: prev.length } : undefined;
}

export function seriesStats(panelName: string, name: string, values: number[]): SeriesStat {
  const latest = values.at(-1);
  const prior = values.length > 1 ? values.at(-2) : undefined;
  return { panel: panelName, series: name, latest, prior, delta: latest !== undefined && prior !== undefined ? latest - prior : undefined };
}

export function stdev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
}

export function panelsOf(dashboard: Json): Json[] {
  const d = dashboard?.data ?? dashboard;
  return arr(d?.panels);
}
export function analystRead(p: Json): string | undefined {
  const a = p?.analyst_read ?? p?.analystRead;
  if (typeof a === "string" && a.trim()) return a.trim();
  if (isObj(a)) { const t = a.text ?? a.summary ?? a.read; if (typeof t === "string") return t; }
  return undefined;
}
export const panelName = (p: Json): string => String(p?.title ?? p?.panelSlug ?? "panel");
