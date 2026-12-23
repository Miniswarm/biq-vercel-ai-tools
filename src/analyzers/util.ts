import type { Json, SeriesStat } from "../types.js";

export const num = (v: unknown): number | undefined => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return undefined;
};
export const arr = (v: unknown): Json[] => (Array.isArray(v) ? v : []);
export const isObj = (v: unknown): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Pull the points of a panel's data into named numeric series (defensive; accepts several shapes). */
export function extractSeries(panel: Json): { name: string; values: number[] }[] {
  const out: { name: string; values: number[] }[] = [];
  const d = panel?.data;
  const rows: Json[] = Array.isArray(d) ? d : isObj(d) ? arr(d.rows ?? d.points ?? d.series ?? d.data) : [];
  if (isObj(d) && Array.isArray(d.series) && d.series.every((s: Json) => isObj(s) && Array.isArray(s.data ?? s.points ?? s.values))) {
    for (const s of d.series) {
      const pts = arr(s.data ?? s.points ?? s.values).map((p) => (isObj(p) ? num(p.value ?? p.y ?? p.v) : num(p))).filter((x): x is number => x !== undefined);
      if (pts.length) out.push({ name: String(s.name ?? s.label ?? s.id ?? "series"), values: pts });
    }
    return out;
  }
  const bag = new Map<string, number[]>();
  for (const r of rows) {
    if (isObj(r)) {
      for (const [k, v] of Object.entries(r)) {
        const n = num(v);
        if (n !== undefined && !/^(date|ts|time|timestamp|x|asof|rank)$/i.test(k)) {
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
