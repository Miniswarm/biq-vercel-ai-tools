import type { Json, LiquidationResult } from "../types.js";
import { analystRead, arr, extractBars, extractSeries, isObj, isRatioUnit, panelName, panelsOf, trailingBaseline, unitOf } from "./util.js";

/** Heuristic stress score: series rising above their trailing median and concentrated top buckets add stress. Informational only. */
export function analyzeLiquidationGuard(dashboard: Json): LiquidationResult {
  const panels = panelsOf(dashboard);
  let score = 0;
  const signals: string[] = [];
  const reads: string[] = [];
  for (const p of panels) {
    if (!isObj(p)) continue;
    const name = panelName(p);
    const r = analystRead(p);
    if (r) reads.push(`${name}: ${r}`);
    const kind = String(p.kind ?? "");
    if (/bar/i.test(kind)) {
      // Concentration only makes sense for additive amounts (e.g. usd), not for a ranking of percentages.
      const bars = extractBars(p);
      const total = bars.reduce((a, b) => a + Math.abs(b.value), 0);
      if (bars.length > 1 && total > 0 && !isRatioUnit(unitOf(p))) {
        const top = bars.reduce((a, b) => (Math.abs(b.value) > Math.abs(a.value) ? b : a));
        const share = Math.abs(top.value) / total;
        if (share >= 0.5) { score += 10; signals.push(`${name}: top bucket (${top.label}) holds ${(share * 100).toFixed(0)}% of total`); }
      }
    } else {
      for (const s of extractSeries(p)) {
        const base = trailingBaseline(s.values);
        if (!base) continue;
        const latest = s.values.at(-1)!;
        // Compare like with like: a positive baseline and a positive latest value.
        if (!(base.baseline > 0) || !(latest > 0)) continue;
        const pct = ((latest - base.baseline) / base.baseline) * 100;
        const vs = base.points > 1 ? `median of prior ${base.points} points` : "prior point";
        const shown = pct > 1000 ? "more than 10x" : `+${pct.toFixed(1)}% vs`;
        if (pct >= 10) { score += 12; signals.push(`${name}/${s.name}: ${shown} ${vs}`); }
        else if (pct >= 3) { score += 5; signals.push(`${name}/${s.name}: ${shown} ${vs}`); }
      }
    }
    for (const r2 of arr([r])) if (typeof r2 === "string" && /(elevated|stress|cascade|risk|deteriorat)/i.test(r2)) score += 3;
  }
  const stressScore = Math.max(0, Math.min(100, Math.round(score)));
  const riskLevel = stressScore >= 60 ? "HIGH" : stressScore >= 30 ? "ELEVATED" : "LOW";
  const recommendedBufferAction =
    riskLevel === "HIGH" ? "Consider keeping a wide health-factor buffer and reducing leverage on Base Morpho Blue positions (informational, not a transaction)."
    : riskLevel === "ELEVATED" ? "Consider a moderately larger collateral buffer and monitor positions closely (informational)."
    : "No elevated stress detected; maintain your normal buffer (informational).";
  return { stressScore, riskLevel, analystReads: reads, recommendedBufferAction, signals, panelsInspected: panels.length };
}
