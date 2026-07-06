import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { HeliusEnhancedTransaction, HeliusWalletHistoryClient } from "./helius.js";
import { WalletPerformanceAnalyzer } from "./performance.js";
import { RankedWallet, WalletHistory } from "./spec.js";
import { DexScreenerClient } from "../dexscreener/client.js";
import { ScanHandler } from "../scan/handler.js";
import { MarketDataClient } from "../scan/spec.js";

export type SourceWalletDiscoveryInput = {
  tokenLimit?: number;
  candidateWalletLimit?: number;
  transactionsPerToken?: number;
  walletHistoryLimit?: number;
  minLiquidityUsd?: number;
  minScore?: number;
  minClosedTrades?: number;
  minWinRate?: number;
  maxDrawdownPct?: number;
};

export type DiscoveredWallet = RankedWallet & {
  buyTouches: number;
  sellTouches: number;
  latestTouch: string;
  discoveredFrom: Array<{ token: string; tokenAddress: string; side: "buy" | "sell"; signature?: string }>;
};

export type SourceWalletDiscoveryResult =
  | {
      success: true;
      data: {
        generatedAt: string;
        tokensScanned: number;
        candidateWallets: number;
        rankedWallets: DiscoveredWallet[];
      };
    }
  | {
      success: false;
      error: {
        code: "DISCOVERY_ERROR" | "PROVIDER_ERROR";
        message: string;
        recoverable: boolean;
      };
    };

type CandidateStats = {
  address: string;
  buyTouches: number;
  sellTouches: number;
  latestTouchMs: number;
  discoveredFrom: Array<{ token: string; tokenAddress: string; side: "buy" | "sell"; signature?: string }>;
};

type HeliusDiscoveryClient = Pick<HeliusWalletHistoryClient, "fetchEnhancedTransactions" | "fetchWalletSwaps">;

export class SourceWalletDiscovery {
  constructor(
    private readonly marketData: MarketDataClient = new DexScreenerClient(),
    private readonly helius: HeliusDiscoveryClient = new HeliusWalletHistoryClient()
  ) {}

  async execute(input: SourceWalletDiscoveryInput = {}): Promise<SourceWalletDiscoveryResult> {
    try {
      const tokenLimit = input.tokenLimit ?? 8;
      const transactionsPerToken = input.transactionsPerToken ?? 25;
      const candidateWalletLimit = input.candidateWalletLimit ?? 20;
      const walletHistoryLimit = input.walletHistoryLimit ?? 100;

      const scan = await new ScanHandler(this.marketData).execute({
        chains: ["solana"],
        limit: tokenLimit,
        minLiquidityUsd: input.minLiquidityUsd ?? 5_000,
        minScore: input.minScore ?? 45
      });
      if (!scan.success) {
        return {
          success: false,
          error: {
            code: "PROVIDER_ERROR",
            message: scan.error.message,
            recoverable: scan.error.recoverable
          }
        };
      }

      const candidates = new Map<string, CandidateStats>();
      for (const token of scan.data.results.slice(0, tokenLimit)) {
        const history = await this.helius.fetchEnhancedTransactions(token.token.address, {
          limit: transactionsPerToken,
          tokenAccounts: "all",
          commitment: "confirmed"
        });
        if (!history.success) continue;

        for (const transaction of history.data) {
          for (const touch of extractTokenTouches(token.token.address, token.token.symbol, transaction)) {
            const stats = candidates.get(touch.wallet) ?? {
              address: touch.wallet,
              buyTouches: 0,
              sellTouches: 0,
              latestTouchMs: 0,
              discoveredFrom: []
            };
            if (touch.side === "buy") stats.buyTouches += 1;
            if (touch.side === "sell") stats.sellTouches += 1;
            stats.latestTouchMs = Math.max(stats.latestTouchMs, touch.timestampMs);
            stats.discoveredFrom.push({
              token: touch.token,
              tokenAddress: touch.tokenAddress,
              side: touch.side,
              signature: touch.signature
            });
            candidates.set(touch.wallet, stats);
          }
        }
      }

      const topCandidates = [...candidates.values()]
        .sort((a, b) => b.buyTouches - a.buyTouches || b.latestTouchMs - a.latestTouchMs)
        .slice(0, candidateWalletLimit);

      const histories: WalletHistory[] = [];
      const statsByAddress = new Map(topCandidates.map((candidate) => [candidate.address, candidate]));
      for (const candidate of topCandidates) {
        const walletHistory = await this.helius.fetchWalletSwaps(candidate.address, {
          limit: walletHistoryLimit,
          tokenAccounts: "all",
          commitment: "confirmed"
        });
        if (walletHistory.success) histories.push(walletHistory.data);
      }

      const ranked = await new WalletPerformanceAnalyzer().execute({
        wallets: histories,
        minClosedTrades: input.minClosedTrades ?? 5,
        minWinRate: input.minWinRate ?? 0.58,
        maxDrawdownPct: input.maxDrawdownPct ?? 35
      });
      if (!ranked.success) {
        return {
          success: false,
          error: {
            code: "DISCOVERY_ERROR",
            message: ranked.error.message,
            recoverable: ranked.error.recoverable
          }
        };
      }

      return {
        success: true,
        data: {
          generatedAt: new Date().toISOString(),
          tokensScanned: scan.data.results.length,
          candidateWallets: topCandidates.length,
          rankedWallets: ranked.data.wallets.map((wallet) => {
            const stats = statsByAddress.get(wallet.address);
            return {
              ...wallet,
              label: wallet.label ?? `discovered ${shortAddress(wallet.address)}`,
              buyTouches: stats?.buyTouches ?? 0,
              sellTouches: stats?.sellTouches ?? 0,
              latestTouch: stats?.latestTouchMs ? new Date(stats.latestTouchMs).toISOString() : "",
              discoveredFrom: stats?.discoveredFrom.slice(0, 5) ?? []
            };
          })
        }
      };
    } catch (error) {
      return {
        success: false,
        error: {
          code: "DISCOVERY_ERROR",
          message: error instanceof Error ? error.message : String(error),
          recoverable: true
        }
      };
    }
  }
}

export async function persistDiscoveredWallets(path: string, wallets: DiscoveredWallet[], limit = 10) {
  const existing = existsSync(path) ? JSON.parse(await readFile(path, "utf8")) : { wallets: [] };
  const existingWallets = Array.isArray(existing.wallets) ? existing.wallets : [];
  const byAddress = new Map<string, { address: string; label?: string }>();

  for (const entry of existingWallets) {
    if (typeof entry === "string") byAddress.set(entry, { address: entry });
    else if (entry?.address) byAddress.set(entry.address, { address: entry.address, label: entry.label });
  }

  for (const wallet of wallets.filter((wallet) => wallet.copyEligible).slice(0, limit)) {
    byAddress.set(wallet.address, {
      address: wallet.address,
      label: `${wallet.label ?? "discovered"} score ${wallet.score}`
    });
  }

  const data = {
    wallets: [...byAddress.values()].sort((a, b) => a.address.localeCompare(b.address))
  };
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  return data;
}

function extractTokenTouches(tokenAddress: string, tokenSymbol: string, transaction: HeliusEnhancedTransaction) {
  const touches: Array<{
    wallet: string;
    token: string;
    tokenAddress: string;
    side: "buy" | "sell";
    timestampMs: number;
    signature?: string;
  }> = [];
  const timestampMs = (transaction.timestamp ?? Math.floor(Date.now() / 1000)) * 1000;

  for (const transfer of transaction.tokenTransfers ?? []) {
    if (transfer.mint !== tokenAddress) continue;
    if (isWalletAddress(transfer.toUserAccount, tokenAddress)) {
      touches.push({ wallet: transfer.toUserAccount, token: tokenSymbol, tokenAddress, side: "buy", timestampMs, signature: transaction.signature });
    }
    if (isWalletAddress(transfer.fromUserAccount, tokenAddress)) {
      touches.push({ wallet: transfer.fromUserAccount, token: tokenSymbol, tokenAddress, side: "sell", timestampMs, signature: transaction.signature });
    }
  }

  const swap = transaction.events?.swap;
  for (const output of swap?.tokenOutputs ?? []) {
    if (output.mint === tokenAddress && isWalletAddress(output.userAccount, tokenAddress)) {
      touches.push({ wallet: output.userAccount, token: tokenSymbol, tokenAddress, side: "buy", timestampMs, signature: transaction.signature });
    }
  }
  for (const input of swap?.tokenInputs ?? []) {
    if (input.mint === tokenAddress && isWalletAddress(input.userAccount, tokenAddress)) {
      touches.push({ wallet: input.userAccount, token: tokenSymbol, tokenAddress, side: "sell", timestampMs, signature: transaction.signature });
    }
  }

  return dedupeTouches(touches);
}

function dedupeTouches<T extends { wallet: string; side: string; signature?: string }>(touches: T[]) {
  const seen = new Set<string>();
  return touches.filter((touch) => {
    const key = `${touch.wallet}:${touch.side}:${touch.signature ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isWalletAddress(value: string | undefined, tokenAddress: string): value is string {
  return Boolean(value && value !== tokenAddress && value.length > 20);
}

function shortAddress(value: string) {
  return value.length <= 12 ? value : `${value.slice(0, 5)}...${value.slice(-4)}`;
}
