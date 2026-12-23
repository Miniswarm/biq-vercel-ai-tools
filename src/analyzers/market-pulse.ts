import type { Json, MarketPulseResult } from "../types.js";
import { arr, num } from "./util.js";

export function analyzeMarketPulse(brief: Json): MarketPulseResult {
  const d = brief?.data ?? brief ?? {};
  const coins = arr(d.coins);
  const events = arr(d.events);
  const flags = arr(d.flags);
  const moves = coins.map((c) => num(c?.change24h)).filter((x): x is number => x !== undefined);
  const maxAbs24hMove = moves.length ? Math.max(...moves.map(Math.abs)) : 0;
  const high = events.filter((e) => num(e?.importance) === 3);
  const medium = events.filter((e) => num(e?.importance) === 2);
  const reasons: string[] = [];
  if (high.length) reasons.push(`${high.length} high-importance event(s) in the next 48h`);
  if (maxAbs24hMove >= 8) reasons.push(`max 24h move ${maxAbs24hMove.toFixed(2)}% >= 8%`);
  else if (maxAbs24hMove >= 4) reasons.push(`max 24h move ${maxAbs24hMove.toFixed(2)}% >= 4%`);
  if (medium.length) reasons.push(`${medium.length} medium-importance event(s)`);
  if (flags.length) reasons.push(`${flags.length} risk flag(s): ${flags.map(String).join("; ")}`);
  const verdict = high.length > 0 || maxAbs24hMove >= 8 ? "RED" : medium.length > 0 || maxAbs24hMove >= 4 || flags.length > 0 ? "AMBER" : "GREEN";
  if (!reasons.length) reasons.push("no elevated events, flags or large moves");
  return {
    verdict,
    suggestedSizeMultiplier: verdict === "RED" ? 0.25 : verdict === "AMBER" ? 0.5 : 1.0,
    maxAbs24hMove,
    highImportanceEvents: high,
    mediumImportanceEvents: medium,
    flagCount: flags.length,
    reasons,
    coinSummary: coins.map((c) => ({ symbol: String(c?.symbol ?? c?.coinId ?? "?"), price: num(c?.price), change24h: num(c?.change24h), change7d: num(c?.change7d) })),
    upcomingEvents: events,
  };
}
