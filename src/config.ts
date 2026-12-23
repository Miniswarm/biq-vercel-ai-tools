export const BASE_NETWORK = "eip155:8453";
export const BASE_USDC_ADDRESS = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const BIQ_PAYTO = "0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e";
export const BIQ_BASE_URL = "https://www.blockchainiq.co";
export const USDC_DECIMALS = 6;
export const DISCLAIMER = "Market data and analysis, not investment advice.";

export const DEFAULT_MAX_PER_CALL_USDC = 0.1;
export const DEFAULT_MAX_SESSION_USDC = 0.25;
export const HARD_MAX_PER_CALL_USDC = 0.25;
export const HARD_MAX_SESSION_USDC = 0.5;

export function usdcToAtomic(usdc: number): bigint {
  return BigInt(Math.round(usdc * 10 ** USDC_DECIMALS));
}
export function atomicToUsdc(atomic: bigint): number {
  return Number(atomic) / 10 ** USDC_DECIMALS;
}

export interface BiqConfig {
  privateKey?: string;
  maxPerCallUsdc: number;
  maxSessionUsdc: number;
  allowedPayTo: string;
  baseUrl: string;
}

function parseCap(raw: string | undefined, def: number, hard: number, name: string): number {
  if (raw === undefined || raw.trim() === "") return def;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number`);
  return Math.min(n, hard); // hard ceiling always wins
}

/** Reads config from env. The private key is optional here (dry-run/health need none). */
export function loadConfig(env: Record<string, string | undefined> = process.env): BiqConfig {
  const pk = env.BIQ_WALLET_PRIVATE_KEY?.trim();
  return {
    privateKey: pk ? (pk.startsWith("0x") ? pk : `0x${pk}`) : undefined,
    maxPerCallUsdc: parseCap(env.BIQ_MAX_PER_CALL_USDC, DEFAULT_MAX_PER_CALL_USDC, HARD_MAX_PER_CALL_USDC, "BIQ_MAX_PER_CALL_USDC"),
    maxSessionUsdc: parseCap(env.BIQ_MAX_SESSION_USDC, DEFAULT_MAX_SESSION_USDC, HARD_MAX_SESSION_USDC, "BIQ_MAX_SESSION_USDC"),
    allowedPayTo: env.BIQ_ALLOWED_PAYTO?.trim() || BIQ_PAYTO,
    baseUrl: env.BIQ_BASE_URL?.trim() || BIQ_BASE_URL,
  };
}
