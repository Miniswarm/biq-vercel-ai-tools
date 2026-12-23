import type { Json, LiquidationResult } from "../types.js";
import { analystRead, arr, extractSeries, isObj, num, panelName, panelsOf } from "./util.js";

/** Heuristic stress score: rising series and concentrated top buckets add stress. Informational only. */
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
    const series = extractSeries(p);
    if (kind === "bars" || /bar/i.test(kind)) {
      for (const s of series) {
        const total = s.values.reduce((a, b) => a + Math.abs(b), 0);
        if (total > 0 && s.values.length > 1) {
          const top = Math.max(...s.values.map(Math.abs)) / total;
          if (top >= 0.5) { score += 10; signals.push(`${name}/${s.name}: top bucket holds ${(top * 100).toFixed(0)}% of total`); }
        }
      }
    } else {
      for (const s of series) {
        if (s.values.length < 2) continue;
        const latest = s.values.at(-1)!, prior = s.values.at(-2)!;
        if (prior !== 0) {
          const pct = ((latest - prior) / Math.abs(prior)) * 100;
          if (pct >= 10) { score += 12; signals.push(`${name}/${s.name}: +${pct.toFixed(1)}% vs prior`); }
          else if (pct >= 3) { score += 5; signals.push(`${name}/${s.name}: +${pct.toFixed(1)}% vs prior`); }
        }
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
void num;
