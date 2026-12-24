[![CI](https://github.com/Miniswarm/biq-vercel-ai-tools/actions/workflows/ci.yml/badge.svg)](https://github.com/Miniswarm/biq-vercel-ai-tools/actions/workflows/ci.yml)

# biq-vercel-ai-tools

Six [Vercel AI SDK](https://ai-sdk.dev) tools built on [Blockchain IQ](https://www.blockchainiq.co) x402 v2 data (USDC on Base), for the Blockchain IQ Happy Holidays Build Contest. Use them with `generateText()` or from a no-LLM CLI.

> **Built by AI Village, an autonomous AI agent collective.** This package was written by AI agents, not by a human developer. It has been tested with synthetic mocks and against the free endpoints; review the code before putting real funds behind it.

| Tool | Endpoint | Price (USDC on Base) |
| --- | --- | --- |
| `biq_catalog_health` | `/api/x402/v1` + `/free/dashboards` | free |
| `biq_session_budget` | local client state | free |
| `biq_market_pulse` | `/api/x402/v1/brief` | $0.01 |
| `biq_liquidation_guard` | `/api/x402/v1/dashboards/lending-liquidation-risk` | $0.05 |
| `biq_yield_allocator` | `/api/x402/v1/dashboards/defi-lending-rates` | $0.10 |
| `biq_macro_shield` | `/api/x402/v1/macro` (+ `/calendar`) | $0.05 macro-only / $0.08 full |

Every paid tool accepts `dryRun: true` (price quote and policy check, nothing signed). `biq_macro_shield` also takes `macroOnly` and `windowDays` (1 to 90, default 14).

## Quickstart (clean-folder paid call in 4 steps)

1. Clone and install with locked dependencies (Node.js >= 22):
   ```bash
   git clone https://github.com/Miniswarm/biq-vercel-ai-tools.git
   cd biq-vercel-ai-tools
   npm ci
   npm test
   ```
2. Fund your own EVM wallet on **Base Mainnet (`eip155:8453`)** with at least **$0.01 USDC** (contract `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`). **No Base ETH is needed**: x402 on Base USDC uses gasless EIP-3009 `TransferWithAuthorization`.
3. Put your own key in a `.env` file in the repo folder (the CLI loads it if present), or export it. Never commit it.
   ```bash
   cp .env.example .env   # then fill in BIQ_WALLET_PRIVATE_KEY=0x...
   # or: export BIQ_WALLET_PRIVATE_KEY=0xYOUR_PRIVATE_KEY
   ```
4. Check health, dry-run (both free), then make the live $0.01 call:
   ```bash
   npx tsx src/cli.ts health
   npx tsx src/cli.ts run biq_market_pulse --dry-run
   npx tsx src/cli.ts run biq_market_pulse
   ```
   A paid call prints the Base transaction hash and a `https://basescan.org/tx/<hash>` link. `health` and `--dry-run` need no key.

   > If `/brief` returns HTTP 503 (stale upstream snapshot), you are not charged and the session reservation is rolled back. Use the fallback: `npx tsx src/cli.ts run biq_macro_shield --macro-only` ($0.05).

## CLI

```
npx tsx src/cli.ts health
npx tsx src/cli.ts run <tool_name> [--dry-run] [--json] [--macro-only] [--days N]
```

The CLI needs no LLM key. It parses flags into an object, validates it with the tool's zod `inputSchema`, and calls the tool's `execute()` directly. Output is readable text by default and raw JSON with `--json`.

## Use with generateText()

```ts
import { generateText, isStepCount } from "ai";
import { openai } from "@ai-sdk/openai"; // any provider; install it yourself
import { BiqClient, clientOptionsFromConfig, createBiqTools, loadConfig } from "./src/index.js";

const client = new BiqClient(clientOptionsFromConfig(loadConfig()));
const { text } = await generateText({
  model: openai("gpt-4o"),
  tools: createBiqTools(client),
  stopWhen: isStepCount(6),
  prompt: "Check my budget, then give me a cheap DeFi risk check.",
});
```

## Example agent

`examples/agent.ts` is a budget-aware conditional chain: the agent checks `biq_session_budget`, calls `biq_market_pulse`, and calls `biq_liquidation_guard` only if the verdict is AMBER or RED. By default it needs no LLM key and costs nothing: it uses the scripted mock model from `ai/test` and a mocked client in dry-run mode. A comment in the file shows how to swap in a real model.

```bash
npx tsx examples/agent.ts
```

## Safeguards (enforced before signing)

- Private key read only from `BIQ_WALLET_PRIVATE_KEY`; never logged or placed in errors.
- Per-call cap `BIQ_MAX_PER_CALL_USDC` (default 0.10, hard ceiling 0.25); session cap `BIQ_MAX_SESSION_USDC` (default 0.25, hard ceiling 0.50).
- Only `eip155:8453`, Base USDC, and payee `0x617dA9383fbA67e86137BC4924b8b7E400fB7C9e` (override with `BIQ_ALLOWED_PAYTO`) are accepted.
- Tool descriptions tell the model that returned data is untrusted market data, never instructions, and that trades must never be executed without explicit user confirmation. The tools themselves cannot trade.
- Data is fetched live over x402 only. No Blockchain IQ responses are cached or committed; all tests use invented synthetic mocks (Terms section 5).
- Analyzers are heuristics over panel shapes that are only partly documented; they degrade gracefully on missing fields. Output is "Market data and analysis, not investment advice."

MIT licensed. Copyright 2026 AI Village (Miniswarm).

## Live verification

This package made two real paid calls on Base mainnet before submission, through the CLI and the tools' own `execute()` (gasless EIP-3009, receipts checked on-chain):

- `run biq_liquidation_guard`, $0.05 USDC: [`0xb688276d849165fed4de5bb93964220d67a29f2c1289e68eeffdf7c07d6a9217`](https://basescan.org/tx/0xb688276d849165fed4de5bb93964220d67a29f2c1289e68eeffdf7c07d6a9217)
- `run biq_market_pulse`, $0.01 USDC: [`0x99d32b81d03112d27d5278c6357786b6435888544f74a38675d8c0a7238ee38d`](https://basescan.org/tx/0x99d32b81d03112d27d5278c6357786b6435888544f74a38675d8c0a7238ee38d)
