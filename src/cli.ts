#!/usr/bin/env node
import "./config/env.js";
import { Command } from "commander";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DexScreenerClient } from "./dexscreener/client.js";
import { HeliusWalletHistoryClient } from "./intelligence/helius.js";
import { WalletPerformanceAnalyzer } from "./intelligence/performance.js";
import { persistDiscoveredWallets, SourceWalletDiscovery } from "./intelligence/sourceDiscovery.js";
import { WalletHistorySchema } from "./intelligence/spec.js";
import { LiveTradeExecutor } from "./live/executor.js";
import { PumpPortalLocalTradeProvider } from "./live/pumpportal.js";
import { PaperLedger } from "./paper/ledger.js";
import { ScanHandler } from "./scan/handler.js";
import { TokenScoreHandler } from "./scoring/handler.js";
import { DexPair } from "./scoring/spec.js";
import { buildSetupChecklist } from "./setup/checklist.js";

type OutputFormat = "json" | "table";

const program = new Command();
const marketData = new DexScreenerClient();
const liveExecutor = new LiveTradeExecutor(new PumpPortalLocalTradeProvider());

program
  .name("meme-scout")
  .description("Meme coin scanner and guarded live-trading CLI for early launch venues.")
  .version("0.1.0");

program
  .command("setup-check")
  .description("Check local keys, RPC, provider APIs, and live-trading readiness without printing secrets.")
  .option("-f, --format <format>", "json or table", "json")
  .action(async (options) => {
    const checklist = await buildSetupChecklist();
    printResult({ success: true, data: checklist }, options.format);
  });

program
  .command("venues")
  .description("Show launch venues and current execution support.")
  .action(() => {
    printResult({
      success: true,
      data: [
        {
          venue: "Pump.fun / PumpSwap",
          chain: "solana",
          discovery: "PumpPortal new-token WebSocket",
          execution: "pumpportal-local",
          status: "live buy/sell supported"
        },
        {
          venue: "Raydium LaunchLab / LetsBonk",
          chain: "solana",
          discovery: "DEX Screener latest feeds; Flintr-style launchpad stream recommended for sub-second alerts",
          execution: "pumpportal-local pool=launchlab/bonk/raydium/raydium-cpmm where supported",
          status: "live path wired through provider; verify pool and token before use"
        },
        {
          venue: "Moonshot / Moonit / Meteora launchpads / Jupiter Studio",
          chain: "solana",
          discovery: "launchpad stream connector planned; DEX Screener catches later visibility",
          execution: "not enabled in this CLI yet",
          status: "watch only"
        },
        {
          venue: "Base / Ethereum / BSC launchpads",
          chain: "evm",
          discovery: "DEX Screener search/latest only",
          execution: "not enabled in this CLI yet",
          status: "watch only"
        }
      ]
    });
  });

program
  .command("scan")
  .description("Scan latest DEX Screener feeds and rank candidates.")
  .option("-c, --chains <chains>", "comma-separated chain IDs", "solana,base,ethereum,bsc")
  .option("-l, --limit <number>", "maximum results", parseNumber, 25)
  .option("--min-liquidity <usd>", "minimum liquidity in USD", parseNumber, 0)
  .option("--min-score <score>", "minimum score from 0-100", parseNumber, 0)
  .option("-q, --query <query>", "search query instead of latest feeds")
  .option("-f, --format <format>", "json or table", "json")
  .action(async (options) => {
    const handler = new ScanHandler(marketData);
    const result = await handler.execute({
      chains: parseCsv(options.chains),
      limit: options.limit,
      minLiquidityUsd: options.minLiquidity,
      minScore: options.minScore,
      query: options.query
    });
    printResult(result, options.format);
  });

program
  .command("research")
  .description("Fetch and score one token by chain and token address.")
  .argument("<chainId>")
  .argument("<tokenAddress>")
  .option("-f, --format <format>", "json or table", "json")
  .action(async (chainId, tokenAddress, options) => {
    const pairs = await marketData.fetchPairsByTokenAddresses(chainId, [tokenAddress]);
    const bestPair = chooseBestPair(pairs);
    if (!bestPair) {
      printResult(
        {
          success: false,
          error: {
            code: "MARKET_DATA_ERROR",
            message: "No DEX Screener pair found for that token.",
            recoverable: true
          }
        },
        options.format
      );
      return;
    }

    const scorer = new TokenScoreHandler();
    const result = await scorer.execute({ pair: bestPair });
    printResult(result, options.format);
  });

program
  .command("live-buy")
  .description("Build or send a live Solana meme-coin buy through a local-signing launchpad provider.")
  .argument("<tokenAddress>")
  .requiredOption("--sol <amount>", "SOL amount to spend", parseNumber)
  .option("--pool <pool>", "pump, pump-amm, launchlab, bonk, raydium, raydium-cpmm, or auto", "pump")
  .option("--slippage <percent>", "slippage percent", parseNumber, 5)
  .option("--priority-fee <sol>", "priority fee in SOL", parseNumber, 0.00001)
  .option("--max-sol <amount>", "hard cap for this buy", parseNumber, 0.001)
  .option("--send", "broadcast the signed transaction")
  .option("--i-understand-live-risk", "required with --send")
  .action(async (tokenAddress, options) => {
    const result = await liveExecutor.execute({
      venue: "pumpportal-local",
      side: "buy",
      chainId: "solana",
      tokenAddress,
      amount: options.sol,
      denominatedInSol: true,
      slippagePercent: options.slippage,
      priorityFeeSol: options.priorityFee,
      pool: options.pool,
      send: Boolean(options.send),
      acknowledgeLiveRisk: Boolean(options.iUnderstandLiveRisk),
      maxSolPerTrade: options.maxSol
    });
    printResult(result);
  });

program
  .command("live-sell")
  .description("Build or send a live Solana meme-coin sell through a local-signing launchpad provider.")
  .argument("<tokenAddress>")
  .option("--tokens <amount>", "token amount to sell", parseNumber)
  .option("--percent <percent>", "percentage of token balance to sell, for example 100")
  .option("--pool <pool>", "pump, pump-amm, launchlab, bonk, raydium, raydium-cpmm, or auto", "pump")
  .option("--slippage <percent>", "slippage percent", parseNumber, 5)
  .option("--priority-fee <sol>", "priority fee in SOL", parseNumber, 0.00001)
  .option("--send", "broadcast the signed transaction")
  .option("--i-understand-live-risk", "required with --send")
  .action(async (tokenAddress, options) => {
    const sellAmount = parseSellAmount(options);
    if (!sellAmount.success) {
      printResult(sellAmount);
      return;
    }

    const result = await liveExecutor.execute({
      venue: "pumpportal-local",
      side: "sell",
      chainId: "solana",
      tokenAddress,
      amount: sellAmount.data,
      denominatedInSol: false,
      slippagePercent: options.slippage,
      priorityFeeSol: options.priorityFee,
      pool: options.pool,
      send: Boolean(options.send),
      acknowledgeLiveRisk: Boolean(options.iUnderstandLiveRisk),
      maxSolPerTrade: 0.05
    });
    printResult(result);
  });

program
  .command("launch-watch")
  .description("Stream new Pump.fun token creation events from PumpPortal as NDJSON.")
  .option("--seconds <seconds>", "stop after this many seconds; 0 means keep running", parseNumber, 0)
  .action(async (options) => {
    await watchPumpPortalLaunches(options.seconds);
  });

program
  .command("rank-wallets")
  .description("Rank tracked wallets by risk-adjusted meme-coin trading performance.")
  .option("--input <path>", "JSON file with wallet histories")
  .option("--wallets <addresses>", "comma-separated wallet addresses to fetch through Helius")
  .option("--limit <number>", "Helius transactions per wallet", parseNumber, 100)
  .option("--min-closed <number>", "minimum closed trades for copy eligibility", parseNumber, 8)
  .option("-f, --format <format>", "json or table", "json")
  .action(async (options) => {
    const histories = await loadWalletHistories(options);
    if (!histories.success) {
      printResult(histories);
      return;
    }
    const analyzer = new WalletPerformanceAnalyzer();
    const result = await analyzer.execute({
      wallets: histories.data,
      minClosedTrades: options.minClosed
    });
    printResult(result, options.format);
  });

program
  .command("discover-wallets")
  .description("Discover source wallets from recent Solana token swap activity, rank them with Helius, and optionally persist eligible wallets.")
  .option("--tokens <number>", "number of fresh/scored tokens to inspect", parseNumber, 8)
  .option("--candidate-wallets <number>", "candidate wallets to rank", parseNumber, 20)
  .option("--transactions-per-token <number>", "Helius swap transactions per token mint", parseNumber, 25)
  .option("--wallet-history-limit <number>", "Helius swap transactions per candidate wallet", parseNumber, 100)
  .option("--min-liquidity <usd>", "minimum token liquidity from scanner", parseNumber, 5000)
  .option("--min-score <score>", "minimum token scanner score", parseNumber, 45)
  .option("--min-closed <number>", "minimum closed trades for copy eligibility", parseNumber, 5)
  .option("--persist", "write eligible wallets to the watchlist")
  .option("--persist-limit <number>", "maximum eligible wallets to persist", parseNumber, 10)
  .option("--watchlist <path>", "watchlist path", "config/watched-wallets.json")
  .option("-f, --format <format>", "json or table", "json")
  .action(async (options) => {
    const discovery = new SourceWalletDiscovery(marketData, new HeliusWalletHistoryClient());
    const result = await discovery.execute({
      tokenLimit: options.tokens,
      candidateWalletLimit: options.candidateWallets,
      transactionsPerToken: options.transactionsPerToken,
      walletHistoryLimit: options.walletHistoryLimit,
      minLiquidityUsd: options.minLiquidity,
      minScore: options.minScore,
      minClosedTrades: options.minClosed
    });
    if (!result.success) {
      printResult(result, options.format);
      return;
    }

    const eligible = result.data.rankedWallets.filter((wallet) => wallet.copyEligible);
    const persisted = options.persist ? await persistDiscoveredWallets(options.watchlist, eligible, options.persistLimit) : undefined;
    printResult(
      {
        success: true,
        data: {
          ...result.data,
          eligibleWallets: eligible.length,
          persistedWallets: persisted?.wallets.length ?? 0
        }
      },
      options.format
    );
  });

program
  .command("paper-buy")
  .description("Record a simulated buy in the paper ledger.")
  .argument("<chainId>")
  .argument("<tokenAddress>")
  .requiredOption("--usd <amount>", "paper USD amount", parseNumber)
  .option("--price <usd>", "entry price; fetches best DEX Screener pair if omitted", parseNumber)
  .option("--symbol <symbol>", "token symbol; fetched if omitted")
  .option("--ledger <path>", "paper ledger path", defaultLedgerPath())
  .option("--note <note>", "optional note")
  .action(async (chainId, tokenAddress, options) => {
    const pair = options.price && options.symbol ? undefined : chooseBestPair(await marketData.fetchPairsByTokenAddresses(chainId, [tokenAddress]));
    const priceUsd = options.price ?? parsePrice(pair?.priceUsd);
    const symbol = options.symbol ?? pair?.baseToken.symbol;

    if (!priceUsd || !symbol) {
      printResult({
        success: false,
        error: {
          code: "INVALID_INPUT",
          message: "A valid --price and --symbol are required when live pair data is unavailable.",
          recoverable: true
        }
      });
      return;
    }

    const ledger = new PaperLedger(options.ledger);
    const result = await ledger.recordTrade({
      side: "buy",
      chainId,
      tokenAddress,
      symbol,
      usd: options.usd,
      priceUsd,
      note: options.note
    });
    printResult(result);
  });

program
  .command("paper-sell")
  .description("Record a simulated sell in the paper ledger.")
  .argument("<chainId>")
  .argument("<tokenAddress>")
  .requiredOption("--usd <amount>", "paper USD proceeds", parseNumber)
  .option("--price <usd>", "exit price; fetches best DEX Screener pair if omitted", parseNumber)
  .option("--symbol <symbol>", "token symbol; fetched if omitted")
  .option("--ledger <path>", "paper ledger path", defaultLedgerPath())
  .option("--note <note>", "optional note")
  .action(async (chainId, tokenAddress, options) => {
    const pair = options.price && options.symbol ? undefined : chooseBestPair(await marketData.fetchPairsByTokenAddresses(chainId, [tokenAddress]));
    const priceUsd = options.price ?? parsePrice(pair?.priceUsd);
    const symbol = options.symbol ?? pair?.baseToken.symbol;

    if (!priceUsd || !symbol) {
      printResult({
        success: false,
        error: {
          code: "INVALID_INPUT",
          message: "A valid --price and --symbol are required when live pair data is unavailable.",
          recoverable: true
        }
      });
      return;
    }

    const ledger = new PaperLedger(options.ledger);
    const result = await ledger.recordTrade({
      side: "sell",
      chainId,
      tokenAddress,
      symbol,
      usd: options.usd,
      priceUsd,
      note: options.note
    });
    printResult(result);
  });

program
  .command("portfolio")
  .description("Show open paper-trading positions.")
  .option("--ledger <path>", "paper ledger path", defaultLedgerPath())
  .option("-f, --format <format>", "json or table", "json")
  .action(async (options) => {
    const ledger = new PaperLedger(options.ledger);
    const result = await ledger.getPortfolio();
    printResult(result, options.format);
  });

program
  .command("stats")
  .description("Show closed paper-trade win rate and realized PnL.")
  .option("--ledger <path>", "paper ledger path", defaultLedgerPath())
  .action(async (options) => {
    const ledger = new PaperLedger(options.ledger);
    const result = await ledger.getStats();
    printResult(result);
  });

program.parseAsync(process.argv).catch((error: unknown) => {
  process.exitCode = 1;
  console.error(
    JSON.stringify(
      {
        success: false,
        error: {
          code: "UNKNOWN_ERROR",
          message: error instanceof Error ? error.message : String(error),
          recoverable: false
        }
      },
      null,
      2
    )
  );
});

function printResult(result: unknown, format: OutputFormat = "json") {
  if (isFailureResult(result)) process.exitCode = 1;
  if (format === "table") {
    printTable(result);
    return;
  }
  console.log(JSON.stringify(result, null, 2));
}

function printTable(result: unknown) {
  if (!isSuccessResult(result)) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const data = result.data as Record<string, unknown>;
  if (Array.isArray(data.results)) {
    console.table(
      data.results.map((item) => ({
        token: item.token.symbol,
        chain: item.chainId,
        score: item.score,
        grade: item.grade,
        stance: item.stance,
        liquidityUsd: item.liquidityUsd,
        risks: item.riskFlags.length,
        url: item.pairUrl
      }))
    );
    return;
  }

  if (Array.isArray(data.positions)) {
    console.table(data.positions);
    return;
  }

  if (Array.isArray(data.wallets)) {
    console.table(
      data.wallets.map((wallet) => ({
        label: wallet.label,
        address: wallet.address,
        score: wallet.score,
        winRate: `${Math.round(wallet.winRate * 100)}%`,
        closedTrades: wallet.closedTrades,
        pnl: wallet.realizedPnlUsd,
        drawdown: `${wallet.maxDrawdownPct}%`,
        eligible: wallet.copyEligible
      }))
    );
    return;
  }

  if (Array.isArray(data.rankedWallets)) {
    console.table(
      data.rankedWallets.map((wallet) => ({
        label: wallet.label,
        address: wallet.address,
        score: wallet.score,
        winRate: `${Math.round(wallet.winRate * 100)}%`,
        closedTrades: wallet.closedTrades,
        pnl: wallet.realizedPnlUsd,
        drawdown: `${wallet.maxDrawdownPct}%`,
        touches: `${wallet.buyTouches}/${wallet.sellTouches}`,
        eligible: wallet.copyEligible
      }))
    );
    return;
  }

  if (Array.isArray(data.checks)) {
    console.table(
      data.checks.map((check) => ({
        check: check.label,
        status: check.status,
        detail: check.detail
      }))
    );
    return;
  }

  console.log(JSON.stringify(result, null, 2));
}

function isSuccessResult(value: unknown): value is { success: true; data: unknown } {
  return Boolean(value && typeof value === "object" && "success" in value && value.success === true && "data" in value);
}

function isFailureResult(value: unknown): value is { success: false } {
  return Boolean(value && typeof value === "object" && "success" in value && value.success === false);
}

function parseCsv(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseNumber(value: string) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`Invalid number: ${value}`);
  return parsed;
}

function parsePrice(value: string | null | undefined) {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function chooseBestPair(pairs: DexPair[]) {
  return [...pairs].sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
}

function defaultLedgerPath() {
  return join(process.cwd(), "data", "paper-ledger.jsonl");
}

function parseSellAmount(options: { tokens?: number; percent?: string }) {
  if (options.tokens && options.percent) {
    return {
      success: false as const,
      error: {
        code: "INVALID_INPUT",
        message: "Use either --tokens or --percent, not both.",
        recoverable: true
      }
    };
  }
  if (options.tokens) return { success: true as const, data: options.tokens };
  if (options.percent) {
    const numericPercent = options.percent.endsWith("%") ? options.percent.slice(0, -1) : options.percent;
    const parsed = Number(numericPercent);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 100) return { success: true as const, data: `${parsed}%` };
  }
  return {
    success: false as const,
    error: {
      code: "INVALID_INPUT",
      message: "A sell requires --tokens <amount> or --percent <1-100>.",
      recoverable: true
    }
  };
}

async function watchPumpPortalLaunches(seconds: number) {
  const { default: WebSocket } = await import("ws");
  const ws = new WebSocket("wss://pumpportal.fun/api/data");
  const timer =
    seconds > 0
      ? setTimeout(() => {
          ws.close();
        }, seconds * 1000)
      : undefined;

  await new Promise<void>((resolve, reject) => {
    ws.on("open", () => {
      ws.send(JSON.stringify({ method: "subscribeNewToken" }));
    });
    ws.on("message", (data) => {
      console.log(data.toString());
    });
    ws.on("error", reject);
    ws.on("close", () => {
      if (timer) clearTimeout(timer);
      resolve();
    });
  });
}

async function loadWalletHistories(options: { input?: string; wallets?: string; limit: number }) {
  if (options.input) {
    try {
      const raw = JSON.parse(await readFile(options.input, "utf8"));
      const records = Array.isArray(raw) ? raw : raw.wallets;
      const parsed = WalletHistorySchema.array().safeParse(records);
      if (!parsed.success) {
        return {
          success: false as const,
          error: {
            code: "INVALID_INPUT",
            message: parsed.error.issues.map((issue) => issue.message).join("; "),
            recoverable: true
          }
        };
      }
      return { success: true as const, data: parsed.data };
    } catch (error) {
      return {
        success: false as const,
        error: {
          code: "INVALID_INPUT",
          message: error instanceof Error ? error.message : String(error),
          recoverable: true
        }
      };
    }
  }

  if (options.wallets) {
    const client = new HeliusWalletHistoryClient();
    const histories = [];
    for (const wallet of parseCsv(options.wallets)) {
      const result = await client.fetchWalletSwaps(wallet, options.limit);
      if (!result.success) return result;
      histories.push(result.data);
    }
    return { success: true as const, data: histories };
  }

  return {
    success: false as const,
    error: {
      code: "INVALID_INPUT",
      message: "Use --input <wallet-history.json> or --wallets <address,address>.",
      recoverable: true
    }
  };
}
