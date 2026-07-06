# Meme Scout

Meme coin scanner and guarded live-trading CLI for early launch venues.

Meme coins can go to zero fast. This tool can build and send live Solana launchpad transactions, but it keeps signing local, requires explicit live-risk acknowledgement, and caps buy size.

## What It Does

- Pulls latest public token feeds from DEX Screener.
- Enriches tokens with pair data, liquidity, volume, transactions, age, socials, boosts, and price changes.
- Scores each pair from 0-100 with component-level reasons.
- Caps scores when high-risk flags appear.
- Builds unsigned Pump.fun/PumpSwap-style launchpad transactions through PumpPortal local trading.
- Signs and broadcasts locally when explicitly requested.
- Streams Pump.fun new-token launch events as NDJSON.
- Keeps optional paper ledger commands for testing ideas without funding them.
- Outputs JSON by default so another agent or automation can consume it.

## Install

```bash
npm install
npm run build
```

## Commands

Show supported launch venues:

```bash
npm run dev -- venues
```

Run the dashboard:

```bash
npm run dev:stack
```

This starts:

- Dashboard: http://127.0.0.1:5174/
- API: http://127.0.0.1:8787/

Dashboard screens:

- Command: account state, risk summary, next action, strategy checklist.
- Account: live SOL balance, SPL token balances, parsed account trade tape, and provider coverage.
- Wallets: ranked wallets with reasons, drawdown, sample-size checks, copy eligibility.
- Copy Queue: source-wallet trade signals and unsigned live transaction previews.
- Launch Radar: launch feed, venue matrix, DEX scan trigger.
- Positions: open positions, stop rules, take-profit rules, and exit recommendations.
- Execution: session send records, signature status, entry-gate stack, and exit autopilot.
- Risk: copy arm/pause, kill switch, risk budget.
- Audit: decision trail for blocks, warnings, copy decisions, and execution previews.

Local API routes:

```bash
GET  /api/health
GET  /api/dashboard
GET  /api/account
GET  /api/scan?chains=solana&limit=6&minLiquidityUsd=25000
GET  /api/live/executions
GET  /api/live/signature-status?signature=<TX_SIGNATURE>
POST /api/actions/copy-enabled
POST /api/actions/kill-switch
POST /api/wallets/rank
POST /api/live/preview-buy
POST /api/live/send-buy
POST /api/live/preview-sell
POST /api/live/send-sell
```

Scan latest candidates:

```bash
npm run dev -- scan --chains solana,base,ethereum,bsc --limit 10 --min-liquidity 25000 --format table
```

Research one token:

```bash
npm run dev -- research solana <TOKEN_ADDRESS>
```

Stream new Pump.fun token launches:

```bash
npm run dev -- launch-watch
```

Rank wallet histories from a local file:

```bash
npm run dev -- rank-wallets --input config/watched-wallets.example.json --min-closed 3 --format table
```

Rank live wallet histories through Helius:

```bash
HELIUS_API_KEY=<YOUR_KEY> \
npm run dev -- rank-wallets --wallets <WALLET_1>,<WALLET_2> --format table
```

Discover source wallets from recent Solana swap activity and persist eligible ones:

```bash
npm run dev -- discover-wallets --tokens 8 --candidate-wallets 30 --persist --format table
```

Build an unsigned live buy transaction:

```bash
SOLANA_PUBLIC_KEY=<YOUR_PUBLIC_KEY> \
npm run dev -- live-buy <TOKEN_ADDRESS> --sol 0.001 --max-sol 0.001 --pool pump
```

Send a live buy:

```bash
SOLANA_KEYPAIR_PATH=~/.config/solana/id.json \
SOLANA_RPC_URL=<YOUR_RPC_URL> \
npm run dev -- live-buy <TOKEN_ADDRESS> --sol 0.001 --max-sol 0.001 --pool pump --send --i-understand-live-risk
```

Sell 100% of a token balance:

```bash
SOLANA_KEYPAIR_PATH=~/.config/solana/id.json \
SOLANA_RPC_URL=<YOUR_RPC_URL> \
npm run dev -- live-sell <TOKEN_ADDRESS> --percent 100 --pool pump --send --i-understand-live-risk
```

Sell a fixed token amount:

```bash
npm run dev -- live-sell <TOKEN_ADDRESS> --tokens 1000000 --pool pump
```

## Live Trading Setup

Create a local env file first:

```bash
cp .env.example .env.local
```

For unsigned previews, set:

```bash
export SOLANA_PUBLIC_KEY=<YOUR_PUBLIC_KEY>
```

For live sends, set one of:

```bash
export SOLANA_KEYPAIR_PATH=~/.config/solana/id.json
export SOLANA_PRIVATE_KEY=<BASE58_OR_JSON_ARRAY_SECRET>
```

And preferably use a paid/low-latency RPC:

```bash
export SOLANA_RPC_URL=<YOUR_RPC_URL>
```

The public mainnet endpoint from Solana docs is useful for development:

```bash
export SOLANA_RPC_URL=https://api.mainnet.solana.com
```

It is rate-limited and is not treated as live-send ready by the setup checker. Use a dedicated/private RPC for production trading.

For wallet-performance ranking from parsed Solana swap history:

```bash
export HELIUS_API_KEY=<YOUR_KEY>
```

When `HELIUS_API_KEY` is set and `SOLANA_RPC_URL` is unset or points at a public
Solana endpoint, the app automatically uses Helius RPC for Solana balance,
token-account, and send paths. The dashboard masks RPC query strings so the key
is not shown in the browser.

The Helius client uses Enhanced Transactions by address with `type=SWAP`,
`commitment=confirmed`, `token-accounts=all`, `sort-order=desc`, and a clamped
`limit` of 1-100. The dashboard also accepts optional `beforeSignature` /
`afterSignature` pagination fields on `POST /api/wallets/rank`.

Micro compounding mode defaults to:

- `MEME_SCOUT_MAX_SOL_PER_TRADE=0.001`
- `MEME_SCOUT_SOL_FEE_RESERVE=0.006`
- `MEME_SCOUT_SESSION_RISK_CAP_SOL=0.003`

Live buy sends are blocked when the wallet cannot keep the fee reserve after a
new entry.

Real copy signals require source wallets. Add them to `config/watched-wallets.json`
or set `MEME_SCOUT_WATCHED_WALLETS` as comma-separated `address` or
`address:label` entries. The dashboard ranks those wallets from Helius swap
history and only queues copyable fresh buys from eligible wallets.

Check setup readiness without printing secrets:

```bash
npm run dev -- setup-check --format table
curl http://127.0.0.1:8787/api/setup
```

Dashboard balance and trade telemetry uses:

- `SOLANA_PUBLIC_KEY` or local keypair config to identify the public account.
- `SOLANA_RPC_URL` for SOL balance and SPL token accounts.
- `HELIUS_API_KEY` for parsed account swap history through Helius Enhanced Transactions.
- Existing PumpPortal and DEX Screener routes for transaction previews and launch scans.

Never put a funded main wallet into a new bot. Use a small isolated wallet and cap `--max-sol`.

## Current Venue Support

- `Pump.fun / PumpSwap`: watch via PumpPortal WebSocket, build/send via PumpPortal local transaction API.
- `Raydium LaunchLab / LetsBonk`: live path wired through PumpPortal-supported pools such as `launchlab`, `bonk`, `raydium`, and `raydium-cpmm`; verify pool and token before use.
- `Moonshot / Moonit / Meteora / Jupiter Studio`: watch/research path only for now; execution adapter not enabled yet.
- `Base / Ethereum / BSC`: research path only for now; EVM execution adapter not enabled yet.

Search instead of using latest feeds:

```bash
npm run dev -- scan --query "bonk" --chains solana --limit 5 --format table
```

Optional paper buy:

```bash
npm run dev -- paper-buy solana <TOKEN_ADDRESS> --usd 100
```

Optional paper portfolio:

```bash
npm run dev -- portfolio --format table
```

Optional paper win rate:

```bash
npm run dev -- stats
```

## Score Model

The score is an explainable heuristic, not a prediction:

- Liquidity depth
- Buy/sell demand balance
- Smooth momentum without late-pump penalties
- 24h volume relative to liquidity
- Pair age
- Website/social metadata
- Valuation range
- Paid visibility boosts

High-risk flags can cap the final score even when other metrics look attractive. Examples: low liquidity, extreme short-term pump, sell pressure, missing USD price, very new pair, no public identity, and excessive volume/liquidity churn.

## Win-Rate Loop

There is no honest "highest win rate" setting without data. The practical loop is:

1. Discover candidate wallets from launches, known profitable wallets, and manual watchlists.
2. Rank only closed trades; penalize tiny samples and high drawdown.
3. Copy only wallets that pass score, win-rate, sample-size, daily-loss, and position-count gates.
4. Pass every candidate through freshness, wallet, liquidity, market-score, and execution gates.
5. Start with micro live sizing on an isolated wallet.
6. Attach an exit plan to every holding before scaling size.
7. Log every entry/exit, signature status, and reason.
8. Review what actually worked by wallet, venue, liquidity band, age, and score.

## Safety Rules

- Private keys stay local.
- Live sends require `--send --i-understand-live-risk`.
- Buy size is capped with `--max-sol`.
- Micro mode keeps a SOL reserve for fees and exits.
- Entry gates can downgrade live copy signals to review/block when market depth, freshness, or score is weak.
- Exit rules recommend hard-stop sells, partial take-profits, and unknown-price manual review, but do not auto-send without confirmation.
- No "buy" recommendations.
- Treat DEX Screener boosts as visibility, not validation.
- Manually verify contract risk, holder concentration, and social links before real money.

## Data Source

Uses DEX Screener public API endpoints documented at:

- https://docs.dexscreener.com/api/reference

Important limits from the public docs: latest token profile/boost feeds are lower rate-limit endpoints, while pair enrichment endpoints allow higher throughput. The scanner batches token enrichment and keeps live calls small.

Live Solana launchpad execution uses PumpPortal local transaction API:

- https://pumpportal.fun/api/trade-local

Parsed wallet history uses Helius Enhanced Transactions:

- https://www.helius.dev/docs/api-reference/enhanced-transactions/llms.txt
