#!/usr/bin/env node
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { BiqClient, clientOptionsFromConfig } from "./client.js";
import { DISCLAIMER, loadConfig } from "./config.js";
import { createBiqTools } from "./tools.js";

const USAGE = `Usage: npx tsx src/cli.ts <command> [options]
  health                                   free catalog check + session budget
  run <tool_name> [--dry-run] [--json] [--macro-only] [--days N]
Tools: biq_catalog_health, biq_session_budget (free);
  biq_market_pulse ($0.01), biq_liquidation_guard ($0.05), biq_yield_allocator ($0.10),
  biq_macro_shield ($0.05 with --macro-only, $0.08 full)`;

const fmtVal = (v: unknown): string => typeof v === "number" ? String(Math.round(v * 100) / 100) : v === null || v === undefined ? "n/a" : typeof v === "object" ? JSON.stringify(v) : String(v);
const fmtItem = (x: unknown): string => typeof x === "string" ? x : x && typeof x === "object" && !Array.isArray(x)
  ? Object.entries(x as Record<string, unknown>).map(([k, v]) => `${k}: ${fmtVal(v)}`).join(" | ") : fmtVal(x);
const list = (xs: unknown[]) => xs.length ? xs.map((x) => `- ${fmtItem(x)}`).join("\n") : "- (none)";

/** Parse CLI flags into a tool input object (only flags actually given). */
export function parseToolArgs(rest: string[]): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--dry-run") input.dryRun = true;
    else if (a === "--macro-only") input.macroOnly = true;
    else if (a === "--days") input.windowDays = Number(rest[++i]);
    else if (a === "--json") continue;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return input;
}

function render(name: string, r: any): string {
  if (r?.dryRun) {
    const q = (r.quotes as any[]).map((d) => `- ${d.url}\n  price: ${d.priceUsdc} USDC | network: ${d.network} | payTo: ${d.payTo}\n  policy/cap check: ${d.allowed ? "PASS" : "FAIL"}${d.problems.map((p: string) => `\n  - ${p}`).join("")}`).join("\n");
    return `# Dry run (nothing signed, nothing spent)\n${q}\n\nTotal quoted: ${r.totalQuotedUsdc} USDC\n\n${DISCLAIMER}`;
  }
  if (name === "biq_session_budget") return `# Session budget (USDC)\n${list(Object.entries(r).map(([k, v]) => `${k}: ${v}`))}`;
  if (name === "biq_catalog_health") {
    return `# Blockchain IQ health\n- x402Version: ${r.x402Version}\n- Base rail (${r.network}) payTo: ${r.payTo ?? "MISSING"}\n- payee matches allowlist: ${r.payeeMatches ? "YES" : "NO"}\n- USDC asset: ${r.usdcAsset}\n- catalog resources: ${r.endpoints.length}\n${list(r.endpoints.filter((e: any) => /\/(brief|macro|calendar|lending-liquidation-risk|defi-lending-rates)$/.test(String(e.path))))}\n- free dashboards listed: ${r.freeDashboards}\n\n${DISCLAIMER}`;
  }
  const a = r.analysis;
  let md: string;
  if (name === "biq_market_pulse") md = `# Market Pulse: ${a.verdict}\n- suggested size multiplier: ${a.suggestedSizeMultiplier}\n- max |24h move|: ${fmtVal(a.maxAbs24hMove)}%\n\n## Reasons\n${list(a.reasons)}\n\n## Coins\n${list(a.coinSummary)}\n\n## Upcoming events (48h)\n${list(a.upcomingEvents)}`;
  else if (name === "biq_liquidation_guard") md = `# Liquidation Guard: ${a.riskLevel} (stress ${a.stressScore}/100)\n- ${a.recommendedBufferAction}\n\n## Signals\n${list(a.signals)}\n\n## Analyst reads\n${list(a.analystReads)}`;
  else if (name === "biq_yield_allocator") md = `# Yield Allocator\n## Top supply candidates\n${list(a.topSupplyCandidates.map((x: any) => `${x.panel}/${x.series}: ${x.latest} (${x.direction})`))}\n\n## Top (lowest) borrow candidates\n${list(a.topBorrowCandidates.map((x: any) => `${x.panel}/${x.series}: ${x.latest} (${x.direction})`))}\n\n## Notes\n${list(a.notes)}`;
  else md = `# Macro Shield: ${a.regime}\n- sizing multiplier: ${a.sizingMultiplier}\n\n## Drivers\n${list(a.drivers)}\n\n## Blackout windows\n${list(a.blackoutWindows)}`;
  const pay = r.payment;
  const lines = [`\n## Payment`, `- sessionSpentUsdc: ${pay.sessionSpentUsdc}`];
  if (!pay.payments.length) lines.push("- (no PAYMENT-RESPONSE header received)");
  for (const p of pay.payments) {
    lines.push(`- settled: ${p.settled} | amountUsdc: ${p.amountUsdc} | network: ${p.network}`);
    if (p.transaction) lines.push(`- Base tx hash: ${p.transaction}\n- https://basescan.org/tx/${p.transaction}`);
  }
  return `${md}\n${lines.join("\n")}\n\n${DISCLAIMER}`;
}

async function runTool(tools: ReturnType<typeof createBiqTools>, name: string, input: Record<string, unknown>) {
  const t = (tools as Record<string, any>)[name];
  if (!t) throw new Error(`Unknown tool "${name}". Valid: ${Object.keys(tools).join(", ")}`);
  const parsed = t.inputSchema.safeParse(input);
  if (!parsed.success) throw new Error(`Invalid input for ${name}: ${parsed.error.issues.map((i: any) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`);
  const out = await t.execute(parsed.data, { toolCallId: "cli", messages: [] });
  if (out && typeof out[Symbol.asyncIterator] === "function") { let last; for await (const x of out) last = x; return last; }
  return out;
}

export async function main(argv: string[], env: Record<string, string | undefined> = process.env): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "--help" || cmd === "help") { console.log(USAGE); return cmd ? 0 : 1; }
  const json = rest.includes("--json");
  const tools = createBiqTools(new BiqClient(clientOptionsFromConfig(loadConfig(env))));
  if (cmd === "health") {
    const h: any = await runTool(tools, "biq_catalog_health", {});
    const b = await runTool(tools, "biq_session_budget", {});
    if (json) console.log(JSON.stringify({ health: h, budget: b }, null, 2));
    else console.log(`${render("biq_catalog_health", h)}\n\n${render("biq_session_budget", b)}`);
    return h.payeeMatches ? 0 : 2;
  }
  if (cmd !== "run" || !rest[0] || rest[0].startsWith("--")) { console.error(USAGE); return 1; }
  const [name, ...flags] = rest;
  const result: any = await runTool(tools, name, parseToolArgs(flags));
  console.log(json ? JSON.stringify(result, null, 2) : render(name, result));
  return result?.dryRun && !result.allowed ? 2 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Load .env from the current folder if present (Node >= 20.12). Existing env vars win.
  if (existsSync(".env") && typeof (process as any).loadEnvFile === "function") (process as any).loadEnvFile(".env");
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => {
    console.error(`Error: ${e instanceof Error ? e.message : "unknown error"}`);
    process.exit(1);
  });
}
