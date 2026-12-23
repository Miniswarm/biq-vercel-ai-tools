import type { Json, YieldResult, YieldRow } from "../types.js";
import { analystRead, extractSeries, isObj, panelName, panelsOf, seriesStats, stdev } from "./util.js";

export function analyzeYieldAllocator(dashboard: Json): YieldResult {
  const rows: YieldRow[] = [];
  for (const p of panelsOf(dashboard)) {
    if (!isObj(p)) continue;
    const name = panelName(p);
    const read = analystRead(p);
    for (const s of extractSeries(p)) {
      const st = seriesStats(name, s.name, s.values);
      if (st.latest === undefined) continue;
      const volatility = stdev(s.values.slice(-7));
      const w = s.values.slice(-7);
      const d7 = w.length > 1 ? w.at(-1)! - w[0] : 0;
      const eps = Math.max(Math.abs(st.latest) * 0.01, 1e-9);
      rows.push({ ...st, volatility, stability: st.latest / (1 + volatility), direction: d7 > eps ? "RISING" : d7 < -eps ? "FALLING" : "FLAT", analystRead: read });
    }
  }
  const ranked = [...rows].sort((a, b) => (b.latest ?? 0) - (a.latest ?? 0));
  const byStab = [...rows].sort((a, b) => b.stability - a.stability);
  const isBorrow = (r: YieldRow) => /borrow/i.test(`${r.panel} ${r.series}`);
  const supply = byStab.filter((r) => !isBorrow(r)).slice(0, 3);
  const borrow = [...rows].filter(isBorrow).sort((a, b) => (a.latest ?? 0) - (b.latest ?? 0)).slice(0, 3);
  const notes = rows.length ? [] : ["No numeric rate series found in the dashboard panels."];
  return { ranked, topSupplyCandidates: supply, topBorrowCandidates: borrow, notes };
}
