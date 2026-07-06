import { Connection, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { maskRpcUrl, resolveSolanaRpcUrl } from "../config/rpc.js";
import { HeliusWalletHistoryClient } from "../intelligence/helius.js";
import { WalletHistory } from "../intelligence/spec.js";
import { resolveSolanaPublicKeyFromEnv } from "./wallet.js";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const CACHE_TTL_MS = 60_000;
const RATE_LIMIT_COOLDOWN_MS = 15 * 60_000;

type AccountConnection = Pick<Connection, "getBalance" | "getParsedTokenAccountsByOwner">;
type WalletHistoryClient = Pick<HeliusWalletHistoryClient, "fetchWalletSwaps">;

export type ProviderStatus = {
  id: string;
  label: string;
  status: "live" | "waiting" | "missing" | "error";
  detail: string;
  latencyMs?: number;
};

export type TokenHolding = {
  account: string;
  mint: string;
  amount: number;
  amountText: string;
  decimals: number;
};

export type AccountTrade = {
  side: "buy" | "sell";
  symbol: string;
  tokenAddress: string;
  timestamp: string;
  usdValue: number;
  tokenQuantity: number;
  signature?: string;
};

export type AccountTelemetry = {
  walletAddress?: string;
  walletSource?: "env" | "keypair";
  rpcUrl: string;
  solBalance: number | null;
  lamports: number | null;
  tokenHoldings: TokenHolding[];
  recentTrades: AccountTrade[];
  realizedPnlUsd: number;
  providerStatus: ProviderStatus[];
  errors: string[];
  lastUpdated: string;
};

type AccountTelemetryOptions = {
  env?: NodeJS.ProcessEnv;
  connection?: AccountConnection;
  helius?: WalletHistoryClient;
};

export class AccountTelemetryClient {
  private readonly env: NodeJS.ProcessEnv;
  private readonly connection?: AccountConnection;
  private readonly helius?: WalletHistoryClient;
  private cached?: { key: string; telemetry: AccountTelemetry; fetchedAt: number };
  private cooldown?: { key: string; until: number; reason: string };

  constructor(options: AccountTelemetryOptions = {}) {
    this.env = options.env ?? process.env;
    this.connection = options.connection;
    this.helius = options.helius;
  }

  async fetch(limit = 50): Promise<AccountTelemetry> {
    const rpc = resolveSolanaRpcUrl(this.env);
    const base = createEmptyTelemetry(maskRpcUrl(rpc.url));
    const wallet = await resolveSolanaPublicKeyFromEnv(this.env);

    if (!wallet.success) {
      return {
        ...base,
        errors: [wallet.error.message],
        providerStatus: withBaseProviders([
          {
            id: "solana-rpc",
            label: "Solana RPC",
            status: "waiting",
            detail: "Add SOLANA_PUBLIC_KEY to read balances and token accounts."
          },
          heliusStatus(this.env, "waiting", "Waiting for a wallet address before fetching swap history.")
        ])
      };
    }

    const publicKey = new PublicKey(wallet.data.publicKey);
    const connection = this.connection ?? new Connection(rpc.url, "confirmed");
    const helius = this.helius ?? new HeliusWalletHistoryClient();
    const cacheKey = `${wallet.data.publicKey}:${rpc.url}:${limit}`;
    const now = Date.now();

    if (this.cached?.key === cacheKey && now - this.cached.fetchedAt < CACHE_TTL_MS) {
      return markCached(this.cached.telemetry, "Using recent account telemetry cache.");
    }

    if (this.cooldown?.key === cacheKey && this.cooldown.until > now) {
      const detail = `Provider rate limit cooldown active for ${Math.ceil((this.cooldown.until - now) / 1000)}s: ${this.cooldown.reason}`;
      if (this.cached?.key === cacheKey) {
        return markCached(this.cached.telemetry, detail);
      }
      return {
        ...base,
        walletAddress: wallet.data.publicKey,
        walletSource: wallet.data.source,
        errors: [detail],
        providerStatus: withBaseProviders([
          { id: "solana-rpc", label: "Solana RPC", status: "error", detail },
          { id: "token-accounts", label: "SPL token accounts", status: "error", detail },
          heliusStatus(this.env, "error", detail)
        ])
      };
    }

    const telemetry: AccountTelemetry = {
      ...base,
      walletAddress: wallet.data.publicKey,
      walletSource: wallet.data.source
    };

    const [balanceResult, tokensResult, tradesResult] = await Promise.all([
      timed("solana-rpc", () => connection.getBalance(publicKey, "confirmed")),
      timed("token-accounts", () => connection.getParsedTokenAccountsByOwner(publicKey, { programId: TOKEN_PROGRAM_ID }, "confirmed")),
      timed("helius-history", () => helius.fetchWalletSwaps(wallet.data.publicKey, limit))
    ]);

    const statuses: ProviderStatus[] = [];

    if (balanceResult.success) {
      telemetry.lamports = balanceResult.data;
      telemetry.solBalance = round(balanceResult.data / LAMPORTS_PER_SOL, 6);
      statuses.push({
        id: "solana-rpc",
        label: "Solana RPC",
        status: "live",
        detail: "Native SOL balance is live.",
        latencyMs: balanceResult.latencyMs
      });
    } else {
      telemetry.errors.push(balanceResult.error);
      statuses.push({
        id: "solana-rpc",
        label: "Solana RPC",
        status: "error",
        detail: balanceResult.error,
        latencyMs: balanceResult.latencyMs
      });
    }

    if (tokensResult.success) {
      telemetry.tokenHoldings = normalizeTokenAccounts(tokensResult.data.value);
      statuses.push({
        id: "token-accounts",
        label: "SPL token accounts",
        status: "live",
        detail: `${telemetry.tokenHoldings.length} non-zero token balances loaded.`,
        latencyMs: tokensResult.latencyMs
      });
    } else {
      telemetry.errors.push(tokensResult.error);
      statuses.push({
        id: "token-accounts",
        label: "SPL token accounts",
        status: "error",
        detail: tokensResult.error,
        latencyMs: tokensResult.latencyMs
      });
    }

    if (tradesResult.success) {
      const history = tradesResult.data;
      if (history.success) {
        telemetry.recentTrades = history.data.trades.slice(0, limit).map((trade) => ({ ...trade }));
        telemetry.realizedPnlUsd = estimateTradeFlow(telemetry.recentTrades);
        statuses.push({
          id: "helius-history",
          label: "Helius swap history",
          status: "live",
          detail: `${telemetry.recentTrades.length} parsed swap events loaded.`,
          latencyMs: tradesResult.latencyMs
        });
      } else {
        telemetry.errors.push(history.error.message);
        statuses.push(
          heliusStatus(
            this.env,
            history.error.code === "API_KEY_MISSING" ? "missing" : "error",
            history.error.message,
            tradesResult.latencyMs
          )
        );
      }
    } else {
      telemetry.errors.push(tradesResult.error);
      statuses.push(heliusStatus(this.env, "error", tradesResult.error, tradesResult.latencyMs));
    }

    telemetry.providerStatus = withBaseProviders(statuses);
    if (telemetry.errors.some(isRateLimitMessage)) {
      this.cooldown = {
        key: cacheKey,
        until: Date.now() + rateLimitCooldownMs(this.env),
        reason: telemetry.errors.find(isRateLimitMessage) ?? "provider rate limit"
      };
    } else {
      this.cooldown = undefined;
      this.cached = { key: cacheKey, telemetry, fetchedAt: Date.now() };
    }
    return telemetry;
  }
}

function createEmptyTelemetry(rpcUrl: string): AccountTelemetry {
  return {
    rpcUrl,
    solBalance: null,
    lamports: null,
    tokenHoldings: [],
    recentTrades: [],
    realizedPnlUsd: 0,
    providerStatus: [],
    errors: [],
    lastUpdated: new Date().toISOString()
  };
}

function normalizeTokenAccounts(accounts: unknown[]): TokenHolding[] {
  return accounts
    .map((item) => {
      const account = item as {
        pubkey?: { toBase58?: () => string };
        account?: { data?: { parsed?: { info?: { mint?: string; tokenAmount?: { decimals?: number; uiAmount?: number | null; uiAmountString?: string } } } } };
      };
      const info = account.account?.data?.parsed?.info;
      const tokenAmount = info?.tokenAmount;
      const amount = Number(tokenAmount?.uiAmount ?? tokenAmount?.uiAmountString ?? 0);
      if (!info?.mint || !Number.isFinite(amount) || amount <= 0) return undefined;
      return {
        account: account.pubkey?.toBase58?.() ?? "unknown",
        mint: info.mint,
        amount,
        amountText: tokenAmount?.uiAmountString ?? String(amount),
        decimals: tokenAmount?.decimals ?? 0
      } satisfies TokenHolding;
    })
    .filter((holding): holding is TokenHolding => Boolean(holding))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 12);
}

function withBaseProviders(statuses: ProviderStatus[]) {
  const byId = new Map(statuses.map((status) => [status.id, status]));
  const base: ProviderStatus[] = [
    byId.get("solana-rpc") ?? {
      id: "solana-rpc",
      label: "Solana RPC",
      status: "waiting",
      detail: "Waiting for wallet configuration."
    },
    byId.get("token-accounts") ?? {
      id: "token-accounts",
      label: "SPL token accounts",
      status: "waiting",
      detail: "Waiting for wallet configuration."
    },
    byId.get("helius-history") ?? heliusStatus(process.env, "missing", "Set HELIUS_API_KEY for parsed swap history."),
    {
      id: "pumpportal",
      label: "PumpPortal local tx",
      status: "live",
      detail: "Unsigned preview transaction route is wired."
    },
    {
      id: "dexscreener",
      label: "DEX Screener",
      status: "live",
      detail: "Launch scan endpoint is wired."
    }
  ];

  return base;
}

function heliusStatus(env: NodeJS.ProcessEnv, fallback: ProviderStatus["status"], detail: string, latencyMs?: number): ProviderStatus {
  return {
    id: "helius-history",
    label: "Helius swap history",
    status: env.HELIUS_API_KEY ? fallback : "missing",
    detail: env.HELIUS_API_KEY ? detail : "Set HELIUS_API_KEY for parsed wallet trade history.",
    latencyMs
  };
}

function markCached(telemetry: AccountTelemetry, detail: string): AccountTelemetry {
  const cachedAt = telemetry.lastUpdated;
  return {
    ...telemetry,
    errors: detail.includes("rate limit") ? [...telemetry.errors, detail] : telemetry.errors,
    providerStatus: telemetry.providerStatus.map((provider) => {
      if (provider.id !== "solana-rpc" && provider.id !== "token-accounts" && provider.id !== "helius-history") return provider;
      return {
        ...provider,
        detail: `${detail} Last live update: ${cachedAt}.`
      };
    })
  };
}

export function isRateLimitMessage(message: string) {
  return /\\b429\\b|too many requests|max usage reached|rate limit/i.test(message);
}

function rateLimitCooldownMs(env: NodeJS.ProcessEnv) {
  const parsed = Number(env.MEME_SCOUT_RATE_LIMIT_COOLDOWN_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : RATE_LIMIT_COOLDOWN_MS;
}

async function timed<T>(id: string, run: () => Promise<T>) {
  const started = Date.now();
  try {
    return { success: true as const, id, data: await run(), latencyMs: Date.now() - started };
  } catch (error) {
    return {
      success: false as const,
      id,
      error: error instanceof Error ? error.message : String(error),
      latencyMs: Date.now() - started
    };
  }
}

function estimateTradeFlow(trades: AccountTrade[]) {
  return round(
    trades.reduce((sum, trade) => {
      return trade.side === "sell" ? sum + trade.usdValue : sum - trade.usdValue;
    }, 0),
    2
  );
}

function round(value: number, decimals = 0) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
