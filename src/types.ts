export interface PaymentRequirementLike {
  scheme?: string;
  network: string;
  amount?: string;
  maxAmountRequired?: string;
  asset: string;
  payTo: string;
  [k: string]: unknown;
}
export interface PaymentReceipt {
  settled: boolean;
  transaction?: string;
  network?: string;
  payer?: string;
  amountUsdc: number;
}
export interface BiqResult<T = unknown> {
  body: T;
  payment?: PaymentReceipt;
  sessionSpentUsdc: number;
}
export interface DryRunReport {
  url: string;
  status: number;
  priceUsdc: number;
  amountAtomic: string;
  network: string;
  asset: string;
  payTo: string;
  allowed: boolean;
  problems: string[];
}

export type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface Verdict3 { verdict: "GREEN" | "AMBER" | "RED" }
export interface MarketPulseResult {
  verdict: "GREEN" | "AMBER" | "RED";
  suggestedSizeMultiplier: number;
  maxAbs24hMove: number;
  highImportanceEvents: Json[];
  mediumImportanceEvents: Json[];
  flagCount: number;
  reasons: string[];
  coinSummary: { symbol: string; price?: number; change24h?: number; change7d?: number }[];
  upcomingEvents: Json[];
}
export interface SeriesStat {
  panel: string;
  series: string;
  latest?: number;
  prior?: number;
  delta?: number;
}
export interface LiquidationResult {
  stressScore: number;
  riskLevel: "LOW" | "ELEVATED" | "HIGH";
  analystReads: string[];
  recommendedBufferAction: string;
  signals: string[];
  panelsInspected: number;
}
export interface YieldRow extends SeriesStat {
  volatility: number;
  stability: number;
  direction: "RISING" | "FALLING" | "FLAT";
  analystRead?: string;
}
export interface YieldResult {
  ranked: YieldRow[];
  topSupplyCandidates: YieldRow[];
  topBorrowCandidates: YieldRow[];
  notes: string[];
}
export interface MacroResult {
  regime: "RISK-ON" | "NEUTRAL" | "RISK-OFF";
  pressureScore: number;
  sizingMultiplier: number;
  drivers: string[];
  blackoutWindows: { date: string; time?: string; title: string; category?: string }[];
}
