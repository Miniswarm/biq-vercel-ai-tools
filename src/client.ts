import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { privateKeyToAccount } from "viem/accounts";
import {
  BASE_NETWORK, BASE_USDC_ADDRESS, atomicToUsdc, usdcToAtomic, type BiqConfig,
} from "./config.js";
import type { BiqResult, DryRunReport, PaymentRequirementLike } from "./types.js";

export class BiqPaymentPolicyError extends Error { override name = "BiqPaymentPolicyError"; }
export class BiqSpendCapError extends Error { override name = "BiqSpendCapError"; }
export class BiqUpstreamUnavailableError extends Error { override name = "BiqUpstreamUnavailableError"; }
export class BiqHttpError extends Error {
  override name = "BiqHttpError";
  constructor(public status: number, message: string) { super(message); }
}

export const FALLBACK_503_MESSAGE =
  "Upstream returned HTTP 503 (snapshot temporarily unavailable - you were NOT charged). Try the fallback paid command: npx tsx src/cli.ts run biq_macro_shield --macro-only ($0.05).";

export interface ClientOptions {
  privateKey?: string;
  maxPerCallUsdc: number;
  maxSessionUsdc: number;
  allowedPayTo: string;
  baseUrl: string;
  fetchImpl?: typeof fetch;
}

export function clientOptionsFromConfig(c: BiqConfig): ClientOptions {
  return { ...c };
}

export function decodeBase64Json(h: string): any {
  return JSON.parse(Buffer.from(h, "base64").toString("utf8"));
}

/** Pure policy check shared by the signing path and --dry-run. Returns the accepted requirement or throws. */
export function checkRequirements(
  accepts: PaymentRequirementLike[], o: Pick<ClientOptions, "maxPerCallUsdc" | "maxSessionUsdc" | "allowedPayTo">, sessionSpentAtomic: bigint,
): { req: PaymentRequirementLike; amount: bigint } {
  const req = accepts.find((a) => a?.network === BASE_NETWORK);
  if (!req) throw new BiqPaymentPolicyError(`No payment option on ${BASE_NETWORK} (Base mainnet) offered; refusing to pay.`);
  if (typeof req.payTo !== "string" || req.payTo.toLowerCase() !== o.allowedPayTo.toLowerCase())
    throw new BiqPaymentPolicyError(`payTo ${String(req.payTo)} does not match allowed payee ${o.allowedPayTo}; refusing to pay.`);
  if (typeof req.asset !== "string" || req.asset.toLowerCase() !== BASE_USDC_ADDRESS.toLowerCase())
    throw new BiqPaymentPolicyError(`asset ${String(req.asset)} is not Base USDC ${BASE_USDC_ADDRESS}; refusing to pay.`);
  let amount: bigint;
  try { amount = BigInt(req.amount ?? req.maxAmountRequired ?? ""); } catch { throw new BiqPaymentPolicyError("Payment requirement has no valid amount; refusing to pay."); }
  if (amount < 0n) throw new BiqPaymentPolicyError("Negative amount; refusing to pay.");
  const perCall = usdcToAtomic(o.maxPerCallUsdc);
  if (amount > perCall) throw new BiqSpendCapError(`Quoted ${atomicToUsdc(amount)} USDC exceeds per-call cap ${o.maxPerCallUsdc} USDC.`);
  const session = usdcToAtomic(o.maxSessionUsdc);
  if (sessionSpentAtomic + amount > session)
    throw new BiqSpendCapError(`Quoted ${atomicToUsdc(amount)} USDC would exceed session cap ${o.maxSessionUsdc} USDC (already ${atomicToUsdc(sessionSpentAtomic)}).`);
  return { req, amount };
}

export class BiqClient {
  private sessionSpent = 0n;
  private reserved = 0n;
  private policyError?: Error;
  private readonly baseFetch: typeof fetch;
  private paidFetch?: typeof fetch;

  constructor(private readonly o: ClientOptions) {
    this.baseFetch = o.fetchImpl ?? globalThis.fetch;
    if (o.privateKey) {
      let account;
      try { account = privateKeyToAccount(o.privateKey as `0x${string}`); }
      catch { throw new Error("BIQ_WALLET_PRIVATE_KEY is not a valid 32-byte hex private key (value not shown)."); }
      this.paidFetch = wrapFetchWithPaymentFromConfig(this.baseFetch, {
        schemes: [{ network: BASE_NETWORK, client: new ExactEvmScheme(account) }],
        paymentRequirementsSelector: (_version, accepts) => {
          try {
            const { req, amount } = checkRequirements(accepts as unknown as PaymentRequirementLike[], o, this.sessionSpent);
            this.sessionSpent += amount; // reserve
            this.reserved = amount;
            return req as unknown as (typeof accepts)[number];
          } catch (e) { this.policyError = e as Error; throw e; }
        },
      });
    }
  }

  get sessionSpentUsdc(): number { return atomicToUsdc(this.sessionSpent); }
  /** Local session budget numbers (no network). */
  get budget() {
    return {
      spentUsdc: this.sessionSpentUsdc,
      remainingUsdc: Math.max(0, atomicToUsdc(usdcToAtomic(this.o.maxSessionUsdc) - this.sessionSpent)),
      maxPerCallUsdc: this.o.maxPerCallUsdc,
      maxSessionUsdc: this.o.maxSessionUsdc,
    };
  }
  get allowedPayTo(): string { return this.o.allowedPayTo; }

  /** Free unauthenticated GET (catalog / free dashboards). Never signs. */
  async getFree<T = any>(path: string): Promise<T> {
    const res = await this.baseFetch(this.url(path), { headers: { accept: "application/json" } });
    if (!res.ok) throw new BiqHttpError(res.status, `Free endpoint ${path} returned HTTP ${res.status}.`);
    return (await res.json()) as T;
  }
  private url(path: string) { return new URL(path, this.o.baseUrl).toString(); }

  /** Free: fetch the 402 and report price + policy check. Never signs. */
  async dryRun(path: string): Promise<DryRunReport> {
    const url = this.url(path);
    const res = await this.baseFetch(url, { headers: { accept: "application/json" } });
    const h = res.headers.get("payment-required");
    if (res.status !== 402 || !h) throw new BiqHttpError(res.status, `Expected HTTP 402 with PAYMENT-REQUIRED header, got HTTP ${res.status}.`);
    const accepts = (decodeBase64Json(h).accepts ?? []) as PaymentRequirementLike[];
    const base = accepts.find((a) => a.network === BASE_NETWORK);
    const problems: string[] = [];
    let amount = 0n;
    try { amount = checkRequirements(accepts, this.o, this.sessionSpent).amount; }
    catch (e) { problems.push((e as Error).message); try { amount = BigInt(base?.amount ?? base?.maxAmountRequired ?? 0); } catch { /* ignore */ } }
    return {
      url, status: res.status, priceUsdc: atomicToUsdc(amount), amountAtomic: amount.toString(),
      network: base?.network ?? "(none)", asset: String(base?.asset ?? ""), payTo: String(base?.payTo ?? ""),
      allowed: problems.length === 0, problems,
    };
  }

  /** Paid GET. Enforces policy + caps before signing; rolls back reservation if not settled. */
  async get<T = unknown>(path: string): Promise<BiqResult<T>> {
    if (!this.paidFetch) throw new Error("BIQ_WALLET_PRIVATE_KEY is not set; cannot make a paid call (use --dry-run to inspect the price).");
    this.policyError = undefined; this.reserved = 0n;
    let res: Response;
    try { res = await this.paidFetch(this.url(path), { headers: { accept: "application/json" } }); }
    catch (e) {
      this.rollback();
      throw this.policyError ?? e;
    }
    const settleHeader = res.headers.get("payment-response") ?? res.headers.get("x-payment-response");
    if (!settleHeader) this.rollback();
    if (res.status === 503) throw new BiqUpstreamUnavailableError(FALLBACK_503_MESSAGE);
    if (res.status === 402) {
      if (this.policyError) throw this.policyError;
      throw new BiqHttpError(402, "Payment was not accepted by the server (HTTP 402). You were not charged by this client.");
    }
    if (res.status === 404) throw new BiqHttpError(404, `Not found: ${path}`);
    if (res.status === 429) throw new BiqHttpError(429, `Rate limited (HTTP 429). Retry-After: ${res.headers.get("retry-after") ?? "unknown"}`);
    if (res.status >= 500) throw new BiqHttpError(res.status, `Upstream error HTTP ${res.status}.`);
    if (!res.ok) throw new BiqHttpError(res.status, `Unexpected HTTP ${res.status}.`);
    const body = (await res.json()) as T;
    let payment: BiqResult["payment"];
    if (settleHeader) {
      const s = decodePaymentResponseHeader(settleHeader);
      payment = {
        settled: !!s.success, transaction: s.transaction, network: s.network, payer: s.payer,
        amountUsdc: atomicToUsdc(s.amount ? BigInt(s.amount) : this.reserved),
      };
      if (!s.success) this.rollback();
    }
    this.reserved = 0n;
    return { body, payment, sessionSpentUsdc: this.sessionSpentUsdc };
  }

  private rollback() {
    this.sessionSpent -= this.reserved;
    if (this.sessionSpent < 0n) this.sessionSpent = 0n;
    this.reserved = 0n;
  }
}

/** Alias used by the Vercel AI SDK tools. */
export { BiqClient as BiqX402Client };
