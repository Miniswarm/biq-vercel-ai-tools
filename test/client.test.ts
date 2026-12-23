// All data in this file is SYNTHETIC (invented); no real Blockchain IQ responses.
import test from "node:test";
import assert from "node:assert/strict";
import { generatePrivateKey } from "viem/accounts";
import { BiqClient, BiqPaymentPolicyError, BiqSpendCapError, BiqUpstreamUnavailableError, checkRequirements } from "../src/client.js";
import { BASE_USDC_ADDRESS, BIQ_PAYTO, loadConfig } from "../src/config.js";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64");
const accept = (over: Record<string, unknown> = {}) => ({
  scheme: "exact", network: "eip155:8453", amount: "10000", asset: BASE_USDC_ADDRESS, payTo: BIQ_PAYTO,
  maxTimeoutSeconds: 300, extra: { name: "USD Coin", version: "2" }, ...over,
});
const required = (a: unknown[]) => ({ x402Version: 2, error: "Payment required", resource: { url: "https://mock.invalid/x", description: "synthetic", mimeType: "application/json" }, accepts: a });

/** Mock server: 402 until PAYMENT-SIGNATURE is present, then `paid` response. */
function mockFetch(accepts: unknown[], paid: () => Response, calls: { n: number } = { n: 0 }): typeof fetch {
  return (async (input: any, init?: any) => {
    calls.n++;
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.get("payment-signature")) {
      return new Response("{}", { status: 402, headers: { "payment-required": b64(required(accepts)) } });
    }
    return paid();
  }) as typeof fetch;
}
const okPaid = () => new Response(JSON.stringify({ synthetic: true }), {
  status: 200, headers: { "content-type": "application/json", "payment-response": b64({ success: true, transaction: "0xSYNTHETICTX", network: "eip155:8453", payer: "0xPAYER" }) },
});
const opts = (fetchImpl: typeof fetch, over: object = {}) => ({
  privateKey: generatePrivateKey(), maxPerCallUsdc: 0.1, maxSessionUsdc: 0.25, allowedPayTo: BIQ_PAYTO, baseUrl: "https://mock.invalid", fetchImpl, ...over,
});

test("happy path: signs, returns tx hash and tracks session spend", async () => {
  const c = new BiqClient(opts(mockFetch([accept()], okPaid)));
  const r = await c.get("/x");
  assert.equal(r.payment?.transaction, "0xSYNTHETICTX");
  assert.equal(r.payment?.amountUsdc, 0.01);
  assert.equal(r.sessionSpentUsdc, 0.01);
});

test("payTo mismatch is rejected before signing", async () => {
  const calls = { n: 0 };
  const c = new BiqClient(opts(mockFetch([accept({ payTo: "0x0000000000000000000000000000000000000bad" })], okPaid, calls)));
  await assert.rejects(c.get("/x"), BiqPaymentPolicyError);
  assert.equal(calls.n, 1); // never retried with a signature
});

test("payTo check is case-insensitive", () => {
  assert.doesNotThrow(() => checkRequirements([accept({ payTo: BIQ_PAYTO.toLowerCase() })], { maxPerCallUsdc: 0.1, maxSessionUsdc: 0.25, allowedPayTo: BIQ_PAYTO }, 0n));
});

test("wrong network (only Solana offered) is rejected", async () => {
  const c = new BiqClient(opts(mockFetch([accept({ network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp" })], okPaid)));
  await assert.rejects(c.get("/x"));
});

test("wrong asset is rejected", () => {
  assert.throws(() => checkRequirements([accept({ asset: "0x0000000000000000000000000000000000000001" })], { maxPerCallUsdc: 0.1, maxSessionUsdc: 0.25, allowedPayTo: BIQ_PAYTO }, 0n), BiqPaymentPolicyError);
});

test("per-call cap rejects", async () => {
  const c = new BiqClient(opts(mockFetch([accept({ amount: "200000" })], okPaid)));
  await assert.rejects(c.get("/x"), BiqSpendCapError);
  assert.equal(c.sessionSpentUsdc, 0);
});

test("session cap rejects the call that would exceed it", async () => {
  const c = new BiqClient(opts(mockFetch([accept({ amount: "100000" })], okPaid), { maxSessionUsdc: 0.25 }));
  await c.get("/x"); await c.get("/x");
  await assert.rejects(c.get("/x"), BiqSpendCapError);
  assert.equal(c.sessionSpentUsdc, 0.2);
});

test("503 rolls back the reservation and gives the fallback message", async () => {
  const c = new BiqClient(opts(mockFetch([accept()], () => new Response("{}", { status: 503 }))));
  await assert.rejects(c.get("/x"), (e: Error) => e instanceof BiqUpstreamUnavailableError && e.message.includes("run biq_macro_shield --macro-only"));
  assert.equal(c.sessionSpentUsdc, 0);
});

test("dry-run needs no key, signs nothing, reports price", async () => {
  const calls = { n: 0 };
  const c = new BiqClient({ maxPerCallUsdc: 0.1, maxSessionUsdc: 0.25, allowedPayTo: BIQ_PAYTO, baseUrl: "https://mock.invalid", fetchImpl: mockFetch([accept()], okPaid, calls) });
  const d = await c.dryRun("/x");
  assert.equal(d.priceUsdc, 0.01); assert.equal(d.allowed, true); assert.equal(calls.n, 1);
});

test("dry-run flags policy failure", async () => {
  const c = new BiqClient({ maxPerCallUsdc: 0.1, maxSessionUsdc: 0.25, allowedPayTo: BIQ_PAYTO, baseUrl: "https://mock.invalid", fetchImpl: mockFetch([accept({ amount: "900000" })], okPaid) });
  const d = await c.dryRun("/x");
  assert.equal(d.allowed, false); assert.ok(d.problems.length > 0);
});

test("invalid key error never echoes the key", () => {
  const bad = "0xdeadbeef-secret-value";
  try { new BiqClient(opts(mockFetch([], okPaid), { privateKey: bad })); assert.fail("should throw"); }
  catch (e) { assert.ok(!(e as Error).message.includes("secret-value")); }
});

test("default caps allow every skill price; hard ceilings clamp env", () => {
  const c = loadConfig({});
  for (const p of [0.01, 0.05, 0.08, 0.1]) assert.ok(p <= c.maxPerCallUsdc);
  assert.ok(c.maxSessionUsdc >= 0.1);
  const big = loadConfig({ BIQ_MAX_PER_CALL_USDC: "5", BIQ_MAX_SESSION_USDC: "5" });
  assert.equal(big.maxPerCallUsdc, 0.25); assert.equal(big.maxSessionUsdc, 0.5);
});
