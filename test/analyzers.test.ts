// All fixtures are SYNTHETIC: invented numbers and placeholder labels. Not Blockchain IQ data.
import test from "node:test";
import assert from "node:assert/strict";
import { analyzeMarketPulse, analyzeLiquidationGuard, analyzeYieldAllocator, analyzeMacroShield } from "../src/index.js";

const brief = (move: number, events: object[] = [], flags: string[] = []) => ({ data: { coins: [{ symbol: "syn", change24h: move, price: 1 }], events, flags } });

test("pulse GREEN / AMBER / RED", () => {
  assert.equal(analyzeMarketPulse(brief(1)).verdict, "GREEN");
  assert.equal(analyzeMarketPulse(brief(5)).verdict, "AMBER");
  assert.equal(analyzeMarketPulse(brief(1, [{ title: "Mock Event", importance: 2 }])).verdict, "AMBER");
  assert.equal(analyzeMarketPulse(brief(1, [], ["Mock flag"])).verdict, "AMBER");
  const red = analyzeMarketPulse(brief(1, [{ title: "Mock Event", importance: 3 }]));
  assert.equal(red.verdict, "RED"); assert.equal(red.suggestedSizeMultiplier, 0.25);
  assert.equal(analyzeMarketPulse(brief(-9)).verdict, "RED");
});
test("pulse tolerates garbage", () => {
  for (const x of [undefined, null, {}, { data: null }, { data: { coins: "x", events: 5 } }]) assert.equal(analyzeMarketPulse(x).verdict, "GREEN");
});

test("liquidation: calm vs stressed synthetic panels", () => {
  const calm = { data: { panels: [{ title: "Synthetic Panel A", kind: "time_series", data: [{ date: "d1", v: 100 }, { date: "d2", v: 101 }], analyst_read: null }] } };
  assert.equal(analyzeLiquidationGuard(calm).riskLevel, "LOW");
  const stressed = { data: { panels: Array.from({ length: 6 }, (_, i) => ({ title: `Synthetic ${i}`, kind: "time_series", data: [{ v: 10 }, { v: 20 }], analyst_read: "Elevated cascade risk (synthetic)" })) } };
  const r = analyzeLiquidationGuard(stressed);
  assert.ok(r.stressScore >= 30); assert.notEqual(r.riskLevel, "LOW"); assert.equal(r.analystReads.length, 6);
});
test("liquidation tolerates odd shapes", () => {
  const r = analyzeLiquidationGuard({ data: { panels: [null, 3, { kind: "bars", data: null }, { kind: "bars", data: [{ label: "Synthetic Asset A", v: 90 }, { label: "B", v: 10 }] }, { data: { weird: true } }] } });
  assert.ok(r.stressScore >= 0 && r.stressScore <= 100);
  assert.doesNotThrow(() => analyzeLiquidationGuard(undefined));
});

test("yield ranks series and detects direction", () => {
  const d = { data: { panels: [{ title: "Synthetic supply rates", kind: "time_series", data: [
    { date: "1", venueA: 3, venueB: 5 }, { date: "2", venueA: 3.1, venueB: 9 }, { date: "3", venueA: 3.2, venueB: 2 }, { date: "4", venueA: 3.3, venueB: 6 }], analyst_read: "Mock read" }] } };
  const r = analyzeYieldAllocator(d);
  assert.equal(r.ranked[0].series, "venueB");
  assert.equal(r.ranked.find((x) => x.series === "venueA")!.direction, "RISING");
  assert.equal(r.topSupplyCandidates[0].series, "venueA"); // steadier wins on stability score
  assert.equal(analyzeYieldAllocator(null).notes.length, 1);
});

test("macro regime and blackout windows", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  const ind = { data: [
    { label: "Synthetic Inflation", category: "Inflation", value: 4, priorValue: 3 },
    { label: "Synthetic Rate", category: "Rates", value: 5, priorValue: 4 },
    { label: "Synthetic Payrolls", category: "Employment", value: 90, priorValue: 100 } ] };
  const cal = { data: [
    { date: "2026-01-05", time: "08:30", title: "Mock Event", importance: 3, category: "x" },
    { date: "2026-01-06", title: "Low", importance: 1 },
    { date: "2026-03-01", title: "Too far", importance: 3 } ] };
  const r = analyzeMacroShield(ind, cal, 14, now);
  assert.equal(r.regime, "RISK-OFF"); assert.equal(r.sizingMultiplier, 0.5);
  assert.equal(r.blackoutWindows.length, 1);
  const empty = analyzeMacroShield(ind, [], 14, now);
  assert.equal(empty.blackoutWindows.length, 0);
  assert.equal(analyzeMacroShield(undefined, undefined).regime, "NEUTRAL");
});

// Shapes below mirror the live dashboard structure (kinds and key names only); every value and label is synthetic.
const ts = (name: string, vals: number[], unit = "percent", desc = false) => {
  const points = vals.map((v, i) => ({ t: `2026-01-${String(i + 1).padStart(2, "0")}T00:00:00Z`, v }));
  return { title: `Synthetic ${name}`, kind: "time_series", data: { asOf: "2026-01-31T00:00:00Z", unit, series: [{ name, points: desc ? points.reverse() : points }] }, analyst_read: "Synthetic read" };
};
const bars = (unit: string, vals: number[]) => ({ title: "Synthetic buckets", kind: "ranked_bar", data: { asOf: "2026-01-31T00:00:00Z", unit, bars: vals.map((value, i) => ({ label: `Bucket ${i + 1}`, value, change: 999, detail: "synthetic" })) }, analyst_read: "Synthetic read" });
const liq = (...panels: object[]) => analyzeLiquidationGuard({ data: { panels } });

test("liquidation: one noisy prior point does not fake a jump", () => {
  // steady around 10, a one-day dip to 0.2, then back to 10.5: day-over-day would read +5150%
  const r = liq(ts("Market A", [10, 10.2, 9.9, 10.1, 10, 10.3, 0.2, 10.5]));
  assert.deepEqual(r.signals, ["Synthetic Market A/Market A: +5.0% vs median of prior 7 points"]);
  assert.equal(liq(ts("Market A", [10, 10.2, 9.9, 10.1, 10, 10.3, 0.2, 10.1])).signals.length, 0);
});
test("liquidation: a real rise against the trailing median is reported", () => {
  const r = liq(ts("Market B", [8, 8.1, 8, 7.9, 8, 8.2, 8, 10]));
  assert.deepEqual(r.signals, ["Synthetic Market B/Market B: +25.0% vs median of prior 7 points"]);
  assert.equal(liq(ts("Market B", [8, 10])).signals[0], "Synthetic Market B/Market B: +25.0% vs prior point");
});
test("liquidation: newest-first points are put in time order", () => {
  const r = liq(ts("Market C", [8, 8.1, 8, 7.9, 8, 8.2, 8, 10], "percent", true));
  assert.deepEqual(r.signals, ["Synthetic Market C/Market C: +25.0% vs median of prior 7 points"]);
});
test("liquidation: zero or negative baseline is skipped, huge ratios are not printed as a percentage", () => {
  assert.equal(liq(ts("Z", [0, 0, 0, 5])).signals.length, 0);
  assert.equal(liq(ts("N", [-1, -2, -1, 5])).signals.length, 0);
  assert.match(liq(ts("H", [1, 1, 1, 50])).signals[0], /more than 10x median of prior 3 points$/);
});
test("liquidation: ranked_bar reads data.bars; concentration only for additive units", () => {
  const r = liq(bars("usd", [900, 50, 30, 20]));
  assert.deepEqual(r.signals, ["Synthetic buckets: top bucket (Bucket 1) holds 90% of total"]);
  assert.equal(liq(bars("usd", [30, 25, 25, 20])).signals.length, 0);
  assert.equal(liq(bars("percent", [90, 5, 3, 2])).signals.length, 0); // a ranking of percentages is not a share of a total
});
