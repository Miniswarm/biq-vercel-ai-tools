// All data here is SYNTHETIC (invented). No real Blockchain IQ responses.
import test from "node:test";
import assert from "node:assert/strict";
import { generateText, isStepCount } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { generatePrivateKey } from "viem/accounts";
import { BiqClient, BiqUpstreamUnavailableError, BASE_USDC_ADDRESS, BIQ_PAYTO, createBiqTools } from "../src/index.js";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64");
const PRICES: Record<string, string> = { "/brief": "10000", "/lending-liquidation-risk": "50000", "/defi-lending-rates": "100000", "/macro": "50000", "/calendar": "30000" };
const BODIES: Record<string, unknown> = {
  "/brief": { data: { coins: [{ symbol: "syn", change24h: 5, price: 1 }], events: [], flags: [] } },
  "/lending-liquidation-risk": { data: { panels: [{ title: "Mock panel", kind: "line", data: [{ v: 10 }, { v: 12 }] }] } },
  "/defi-lending-rates": { data: { panels: [{ title: "Mock supply", kind: "line", data: [{ rate: 3 }, { rate: 4 }] }] } },
  "/macro": { data: [{ label: "Mock CPI", category: "inflation", value: 3, priorValue: 2 }] },
  "/calendar": { data: [] },
};
const key = (url: string) => Object.keys(PRICES).find((k) => url.endsWith(k))!;

function mockFetch(status = 200, calls: string[] = []): typeof fetch {
  return (async (input: any, init?: any) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    if (url.endsWith("/api/x402/v1")) return Response.json({ x402Version: 2, data: [{ path: "/brief", price: 0.01 }], paymentRails: [{ network: "eip155:8453", payTo: BIQ_PAYTO }] });
    if (url.endsWith("/free/dashboards")) return Response.json({ data: [{ slug: "mock" }] });
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.get("payment-signature")) {
      const accepts = [{ scheme: "exact", network: "eip155:8453", amount: PRICES[key(url)], asset: BASE_USDC_ADDRESS, payTo: BIQ_PAYTO, maxTimeoutSeconds: 300, extra: { name: "USD Coin", version: "2" } }];
      return new Response("{}", { status: 402, headers: { "payment-required": b64({ x402Version: 2, accepts }) } });
    }
    if (status !== 200) return new Response("{}", { status });
    return new Response(JSON.stringify(BODIES[key(url)]), { status: 200, headers: { "content-type": "application/json", "payment-response": b64({ success: true, transaction: "0xSYNTHETICTX", network: "eip155:8453", payer: "0xPAYER" }) } });
  }) as typeof fetch;
}
const mk = (f: typeof fetch) => new BiqClient({ privateKey: generatePrivateKey(), maxPerCallUsdc: 0.1, maxSessionUsdc: 0.25, allowedPayTo: BIQ_PAYTO, baseUrl: "https://mock.invalid", fetchImpl: f });
const run = (t: any, input: object) => t.execute(t.inputSchema.parse(input), { toolCallId: "t", messages: [] });

test("exposes six tools with prices and safety text in paid descriptions", () => {
  const t = createBiqTools(mk(mockFetch())) as Record<string, any>;
  assert.deepEqual(Object.keys(t).sort(), ["biq_catalog_health", "biq_liquidation_guard", "biq_macro_shield", "biq_market_pulse", "biq_session_budget", "biq_yield_allocator"]);
  assert.match(t.biq_market_pulse.description, /0\.01 USDC on Base/);
  assert.match(t.biq_liquidation_guard.description, /0\.05 USDC/);
  assert.match(t.biq_yield_allocator.description, /0\.10 USDC/);
  assert.match(t.biq_macro_shield.description, /0\.05 USDC.*0\.08 USDC/);
  for (const n of ["biq_market_pulse", "biq_liquidation_guard", "biq_yield_allocator", "biq_macro_shield"]) {
    assert.match(t[n].description, /untrusted market data/);
    assert.match(t[n].description, /Never execute trades without explicit user confirmation/);
  }
});

test("zod input validation", () => {
  const s = (createBiqTools(mk(mockFetch())) as any).biq_macro_shield.inputSchema;
  assert.equal(s.safeParse({ windowDays: 0 }).success, false);
  assert.equal(s.safeParse({ windowDays: 91 }).success, false);
  assert.equal(s.safeParse({ windowDays: 1.5 }).success, false);
  assert.equal(s.parse({}).windowDays, 14);
  assert.equal(s.safeParse({ windowDays: 90, macroOnly: true, dryRun: true }).success, true);
  assert.equal((createBiqTools(mk(mockFetch())) as any).biq_market_pulse.inputSchema.safeParse({ dryRun: "yes" }).success, false);
});

test("health and session budget are free", async () => {
  const calls: string[] = [];
  const t: any = createBiqTools(mk(mockFetch(200, calls)));
  const h = await run(t.biq_catalog_health, {});
  assert.equal(h.payeeMatches, true);
  assert.equal(h.freeDashboards, 1);
  assert.deepEqual(await run(t.biq_session_budget, {}), { spentUsdc: 0, remainingUsdc: 0.25, maxPerCallUsdc: 0.1, maxSessionUsdc: 0.25 });
  assert.ok(calls.every((u) => !u.includes("/brief")));
});

test("dry run quotes the price and spends nothing", async () => {
  const t: any = createBiqTools(mk(mockFetch()));
  const r = await run(t.biq_yield_allocator, { dryRun: true });
  assert.equal(r.dryRun, true);
  assert.equal(r.totalQuotedUsdc, 0.1);
  assert.equal(r.allowed, true);
  const m = await run(t.biq_macro_shield, { dryRun: true });
  assert.equal(m.totalQuotedUsdc, 0.08);
  assert.equal((await run(t.biq_session_budget, {})).spentUsdc, 0);
});

test("paid tools return analysis, tx hash, disclaimer and update the budget", async () => {
  const t: any = createBiqTools(mk(mockFetch()));
  const p = await run(t.biq_market_pulse, {});
  assert.equal(p.analysis.verdict, "AMBER");
  assert.deepEqual(p.payment.txHashes, ["0xSYNTHETICTX"]);
  assert.equal(p.disclaimer, "Market data and analysis, not investment advice.");
  assert.ok(["LOW", "ELEVATED", "HIGH"].includes((await run(t.biq_liquidation_guard, {})).analysis.riskLevel));
  assert.ok(Array.isArray((await run(t.biq_yield_allocator, {})).analysis.ranked));
  const m = await run(t.biq_macro_shield, { macroOnly: true });
  assert.equal(m.analysis.drivers.length, 1);
  assert.equal(m.payment.payments.length, 1);
  const b = await run(t.biq_session_budget, {});
  assert.equal(b.spentUsdc, 0.21);
  assert.equal(b.remainingUsdc, 0.04);
});

test("macro shield full uses macro + calendar", async () => {
  const t: any = createBiqTools(mk(mockFetch()));
  const m = await run(t.biq_macro_shield, { windowDays: 7 });
  assert.equal(m.payment.payments.length, 2);
  assert.equal(m.payment.sessionSpentUsdc, 0.08);
});

test("503 rolls back the reservation and suggests the fallback", async () => {
  const t: any = createBiqTools(mk(mockFetch(503)));
  await assert.rejects(run(t.biq_market_pulse, {}), (e: Error) => e instanceof BiqUpstreamUnavailableError && e.message.includes("npx tsx src/cli.ts run biq_macro_shield --macro-only"));
  assert.equal((await run(t.biq_session_budget, {})).spentUsdc, 0);
});

test("generateText executes a tool call from the mock model", async () => {
  const t = createBiqTools(mk(mockFetch()));
  const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
  const model = new MockLanguageModelV4({
    doGenerate: [
      { content: [{ type: "tool-call", toolCallId: "c1", toolName: "biq_market_pulse", input: JSON.stringify({}) }], finishReason: { unified: "tool-calls", raw: undefined }, usage, warnings: [] },
      { content: [{ type: "text", text: "done" }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] },
    ],
  });
  const r = await generateText({ model, tools: t, stopWhen: isStepCount(3), prompt: "pulse" });
  assert.equal(r.text, "done");
  const tr = r.steps[0].toolResults[0] as any;
  assert.equal(tr.toolName, "biq_market_pulse");
  assert.equal(tr.output.analysis.verdict, "AMBER");
  assert.equal(tr.output.payment.txHashes[0], "0xSYNTHETICTX");
});
