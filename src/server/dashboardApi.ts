import "../config/env.js";
import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { URL } from "node:url";
import { Connection } from "@solana/web3.js";
import { HeliusWalletHistoryClient } from "../intelligence/helius.js";
import type { HeliusWalletSwapOptions } from "../intelligence/helius.js";
import { WalletPerformanceAnalyzer } from "../intelligence/performance.js";
import { WalletHistorySchema } from "../intelligence/spec.js";
import { LiveTradeExecutor } from "../live/executor.js";
import { PumpPortalLocalTradeProvider } from "../live/pumpportal.js";
import { AccountTelemetryClient } from "../live/account.js";
import { createMicroTradingPolicy } from "../live/microPolicy.js";
import { getExecutionRecords, recordLiveTradeResult, refreshExecutionRecords } from "../live/executionLog.js";
import { PumpPoolSchema } from "../live/spec.js";
import { ScanHandler } from "../scan/handler.js";
import { DexScreenerClient } from "../dexscreener/client.js";
import { resolveSolanaRpcUrl } from "../config/rpc.js";
import { createDashboardStateWithTelemetry, getExecutionGate, setCopyTradingEnabled, setKillSwitch } from "./dashboardModel.js";
import { buildSetupChecklist } from "../setup/checklist.js";

const DEFAULT_PORT = 8787;
const marketData = new DexScreenerClient();
const scanHandler = new ScanHandler(marketData);
const liveExecutor = new LiveTradeExecutor(new PumpPortalLocalTradeProvider());
const accountTelemetry = new AccountTelemetryClient();

export function createDashboardApiServer() {
  return createServer(async (request, response) => {
    try {
      await routeRequest(request, response);
    } catch (error) {
      sendJson(response, 500, {
        success: false,
        error: {
          code: "UNKNOWN_ERROR",
          message: error instanceof Error ? error.message : String(error),
          recoverable: false
        }
      });
    }
  });
}

async function routeRequest(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "127.0.0.1"}`);
  if (request.method === "OPTIONS") {
    sendNoContent(response);
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/health") {
    sendJson(response, 200, {
      success: true,
      data: {
        service: "meme-scout-api",
        time: new Date().toISOString(),
        walletConfigured: Boolean(process.env.SOLANA_PUBLIC_KEY || process.env.SOLANA_KEYPAIR_PATH || process.env.SOLANA_PRIVATE_KEY),
        heliusConfigured: Boolean(process.env.HELIUS_API_KEY)
      }
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/dashboard") {
    sendJson(response, 200, { success: true, data: await createDashboardStateWithTelemetry() });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/account") {
    sendJson(response, 200, { success: true, data: await accountTelemetry.fetch(numberValue(url.searchParams.get("limit"), 50)) });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/setup") {
    sendJson(response, 200, { success: true, data: await buildSetupChecklist() });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/live/signature-status") {
    const signature = url.searchParams.get("signature")?.trim();
    if (!signature) {
      sendJson(response, 400, {
        success: false,
        error: {
          code: "INVALID_INPUT",
          message: "signature query param is required.",
          recoverable: true
        }
      });
      return;
    }
    const connection = new Connection(resolveSolanaRpcUrl(process.env).url, "confirmed");
    const status = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
    const value = status.value[0] ?? null;
    sendJson(response, 200, {
      success: true,
      data: {
        signature,
        found: Boolean(value),
        slot: value?.slot ?? null,
        confirmations: value?.confirmations ?? null,
        confirmationStatus: value?.confirmationStatus ?? "unknown",
        err: value?.err ?? null,
        explorerUrl: `https://solscan.io/tx/${signature}`
      }
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/live/executions") {
    const records = await refreshExecutionRecords().catch(() => getExecutionRecords());
    sendJson(response, 200, { success: true, data: records });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/actions/copy-enabled") {
    const body = await readJson(request);
    const result = setCopyTradingEnabled(Boolean(body.enabled));
    if (!result.success) {
      sendJson(response, 200, result);
      return;
    }
    sendJson(response, 200, { success: true, data: await createDashboardStateWithTelemetry() });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/actions/kill-switch") {
    const body = await readJson(request);
    const result = setKillSwitch(Boolean(body.enabled));
    if (!result.success) {
      sendJson(response, 200, result);
      return;
    }
    sendJson(response, 200, { success: true, data: await createDashboardStateWithTelemetry() });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/scan") {
    const result = await scanHandler.execute({
      chains: parseCsv(url.searchParams.get("chains") ?? "solana,base,ethereum,bsc"),
      limit: Number(url.searchParams.get("limit") ?? 12),
      minLiquidityUsd: Number(url.searchParams.get("minLiquidityUsd") ?? 25_000),
      minScore: Number(url.searchParams.get("minScore") ?? 0),
      query: url.searchParams.get("query") ?? undefined
    });
    sendJson(response, 200, result);
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/wallets/rank") {
    const body = await readJson(request);
    if (Array.isArray(body.wallets)) {
      const parsed = WalletHistorySchema.array().safeParse(body.wallets);
      if (!parsed.success) {
        sendJson(response, 400, {
          success: false,
          error: {
            code: "INVALID_INPUT",
            message: parsed.error.issues.map((issue) => issue.message).join("; "),
            recoverable: true
          }
        });
        return;
      }
      const analyzer = new WalletPerformanceAnalyzer();
      sendJson(response, 200, await analyzer.execute({ wallets: parsed.data, minClosedTrades: numberValue(body.minClosedTrades, 8) }));
      return;
    }

    if (Array.isArray(body.addresses)) {
      const helius = new HeliusWalletHistoryClient();
      const historyOptions = heliusOptionsFromBody(body);
      const histories = [];
      for (const address of body.addresses) {
        const result = await helius.fetchWalletSwaps(String(address), historyOptions);
        if (!result.success) {
          sendJson(response, 400, result);
          return;
        }
        histories.push(result.data);
      }
      const analyzer = new WalletPerformanceAnalyzer();
      sendJson(response, 200, await analyzer.execute({ wallets: histories, minClosedTrades: numberValue(body.minClosedTrades, 8) }));
      return;
    }

    sendJson(response, 400, {
      success: false,
      error: {
        code: "INVALID_INPUT",
        message: "POST wallets[] histories or addresses[] to rank wallets.",
        recoverable: true
      }
    });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/live/preview-buy") {
    const body = await readJson(request);
    const account = await accountTelemetry.fetch();
    const microPolicy = createMicroTradingPolicy(process.env, account.solBalance);
    const requestedSol = numberValue(body.sol ?? body.amount, microPolicy.maxSolPerTrade);
    const solAmount = Math.min(requestedSol, microPolicy.maxSolPerTrade);
    const result = await liveExecutor.execute({
      venue: "pumpportal-local",
      side: "buy",
      chainId: "solana",
      tokenAddress: String(body.tokenAddress ?? ""),
      amount: solAmount,
      denominatedInSol: true,
      slippagePercent: numberValue(body.slippagePercent, 5),
      priorityFeeSol: numberValue(body.priorityFeeSol, microPolicy.priorityFeeSol),
      pool: PumpPoolSchema.catch("auto").parse(body.pool),
      send: false,
      acknowledgeLiveRisk: false,
      maxSolPerTrade: microPolicy.maxSolPerTrade
    });
    recordLiveTradeResult({
      side: "buy",
      tokenAddress: String(body.tokenAddress ?? ""),
      amount: requestedSol,
      result
    });
    sendJson(response, 200, result);
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/live/send-buy") {
    const body = await readJson(request);
    const gate = getExecutionGate();
    if (gate.killSwitch || !gate.copyEnabled) {
      sendJson(response, 200, blocked("EXECUTION_BLOCKED", gate.killSwitch ? "Kill switch is active." : "Arm live copy before sending a micro buy."));
      return;
    }
    if (body.confirmation !== "SEND_MICRO_TRADE") {
      sendJson(response, 200, blocked("LIVE_RISK_NOT_ACKNOWLEDGED", "Send requires confirmation: SEND_MICRO_TRADE."));
      return;
    }

    const account = await accountTelemetry.fetch();
    const microPolicy = createMicroTradingPolicy(process.env, account.solBalance);
    const requestedSol = numberValue(body.sol ?? body.amount, microPolicy.maxSolPerTrade);
    if (!microPolicy.canOpenNewTrade) {
      sendJson(response, 200, blocked("INSUFFICIENT_SOL_RESERVE", `Wallet needs at least ${microPolicy.minSolForNewEntry.toFixed(6)} SOL to keep the fee reserve.`));
      return;
    }
    if (requestedSol > microPolicy.maxSolPerTrade) {
      sendJson(response, 200, blocked("MAX_SOL_PER_TRADE_EXCEEDED", `Micro mode max is ${microPolicy.maxSolPerTrade.toFixed(6)} SOL.`));
      return;
    }

    const result = await liveExecutor.execute({
      venue: "pumpportal-local",
      side: "buy",
      chainId: "solana",
      tokenAddress: String(body.tokenAddress ?? ""),
      amount: requestedSol,
      denominatedInSol: true,
      slippagePercent: numberValue(body.slippagePercent, 5),
      priorityFeeSol: numberValue(body.priorityFeeSol, microPolicy.priorityFeeSol),
      pool: PumpPoolSchema.catch("auto").parse(body.pool),
      send: true,
      acknowledgeLiveRisk: true,
      maxSolPerTrade: microPolicy.maxSolPerTrade
    });
    sendJson(response, 200, result);
    return;
  }

  if (request.method === "POST" && (url.pathname === "/api/live/preview-sell" || url.pathname === "/api/live/send-sell")) {
    const body = await readJson(request);
    const send = url.pathname.endsWith("send-sell");
    if (send && body.confirmation !== "SELL_POSITION") {
      sendJson(response, 200, blocked("LIVE_RISK_NOT_ACKNOWLEDGED", "Sell send requires confirmation: SELL_POSITION."));
      return;
    }
    const microPolicy = createMicroTradingPolicy(process.env, null);
    const sellAmount = sellAmountFromBody(body);
    const result = await liveExecutor.execute({
      venue: "pumpportal-local",
      side: "sell",
      chainId: "solana",
      tokenAddress: String(body.tokenAddress ?? ""),
      amount: sellAmount,
      denominatedInSol: false,
      slippagePercent: numberValue(body.slippagePercent, 5),
      priorityFeeSol: numberValue(body.priorityFeeSol, microPolicy.priorityFeeSol),
      pool: PumpPoolSchema.catch("auto").parse(body.pool),
      send,
      acknowledgeLiveRisk: send,
      maxSolPerTrade: microPolicy.maxSolPerTrade || 0.001
    });
    if (send) {
      recordLiveTradeResult({
        side: "sell",
        tokenAddress: String(body.tokenAddress ?? ""),
        amount: sellAmount,
        result
      });
    }
    sendJson(response, 200, result);
    return;
  }

  sendJson(response, 404, {
    success: false,
    error: {
      code: "NOT_FOUND",
      message: `No API route for ${request.method} ${url.pathname}`,
      recoverable: true
    }
  });
}

function sendJson(response: ServerResponse, statusCode: number, body: unknown) {
  response.writeHead(statusCode, {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type",
    "content-type": "application/json; charset=utf-8"
  });
  response.end(JSON.stringify(body, null, 2));
}

function sendNoContent(response: ServerResponse) {
  response.writeHead(204, {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type"
  });
  response.end();
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

function parseCsv(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function numberValue(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function heliusOptionsFromBody(body: Record<string, unknown>): HeliusWalletSwapOptions {
  return {
    limit: numberValue(body.limit, 100),
    beforeSignature: stringValue(body.beforeSignature ?? body["before-signature"]),
    afterSignature: stringValue(body.afterSignature ?? body["after-signature"]),
    commitment: enumValue(body.commitment, ["confirmed", "finalized"] as const),
    tokenAccounts: enumValue(body.tokenAccounts ?? body["token-accounts"], ["none", "balanceChanged", "all"] as const),
    sortOrder: enumValue(body.sortOrder ?? body["sort-order"], ["asc", "desc"] as const)
  };
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function enumValue<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

function sellAmountFromBody(body: Record<string, unknown>) {
  if (body.tokens !== undefined) return numberValue(body.tokens, 0);
  const percent = numberValue(body.percent, 100);
  return `${Math.min(100, Math.max(0.1, percent))}%`;
}

function blocked(code: string, message: string) {
  return {
    success: false as const,
    error: {
      code,
      message,
      recoverable: true
    }
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.MEME_SCOUT_API_PORT ?? DEFAULT_PORT);
  createDashboardApiServer().listen(port, "127.0.0.1", () => {
    console.log(JSON.stringify({ success: true, service: "meme-scout-api", url: `http://127.0.0.1:${port}` }));
  });
}
