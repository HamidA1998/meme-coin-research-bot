import {
  PerformanceInput,
  PerformanceInputSchema,
  PerformanceResult,
  RankedWallet,
  WalletHistory,
  WalletTrade
} from "./spec.js";

export class WalletPerformanceAnalyzer {
  async execute(input: PerformanceInput): Promise<PerformanceResult> {
    try {
      const parsed = PerformanceInputSchema.safeParse(input);
      if (!parsed.success) {
        return {
          success: false,
          error: {
            code: "INVALID_INPUT",
            message: parsed.error.issues.map((issue) => issue.message).join("; "),
            recoverable: true
          }
        };
      }

      const wallets = parsed.data.wallets
        .map((wallet) => rankWallet(wallet, parsed.data))
        .sort((a, b) => b.score - a.score);

      return { success: true, data: { wallets } };
    } catch (error) {
      return {
        success: false,
        error: {
          code: "UNKNOWN_ERROR",
          message: error instanceof Error ? error.message : String(error),
          recoverable: false
        }
      };
    }
  }
}

function rankWallet(
  wallet: WalletHistory,
  policy: { minClosedTrades: number; minWinRate: number; maxDrawdownPct: number }
): RankedWallet {
  const closedTrades = buildClosedTrades(wallet.trades);
  const wins = closedTrades.filter((trade) => trade.returnPct > 0);
  const losses = closedTrades.filter((trade) => trade.returnPct <= 0);
  const winRate = closedTrades.length > 0 ? wins.length / closedTrades.length : 0;
  const realizedPnlUsd = roundCurrency(closedTrades.reduce((sum, trade) => sum + trade.pnlUsd, 0));
  const returns = closedTrades.map((trade) => trade.returnPct);
  const averageReturnPct = returns.length > 0 ? round(returns.reduce((sum, value) => sum + value, 0) / returns.length, 2) : 0;
  const medianReturnPct = median(returns);
  const maxDrawdownPct = calculateMaxDrawdownPct(closedTrades.map((trade) => trade.pnlUsd));
  const averageHoldMinutes =
    closedTrades.length > 0
      ? round(closedTrades.reduce((sum, trade) => sum + trade.holdMinutes, 0) / closedTrades.length, 1)
      : 0;
  const sampleScore = clamp((closedTrades.length / Math.max(policy.minClosedTrades, 1)) * 25, 0, 25);
  const winScore = clamp(((winRate - 0.45) / 0.35) * 25, 0, 25);
  const pnlScore = clamp((averageReturnPct / 55) * 20, -10, 20);
  const drawdownScore = clamp(20 - maxDrawdownPct * 0.45, 0, 20);
  const holdScore = averageHoldMinutes > 0 && averageHoldMinutes <= 240 ? 10 : averageHoldMinutes <= 1440 ? 6 : 3;
  const score = Math.round(clamp(sampleScore + winScore + pnlScore + drawdownScore + holdScore, 0, 100));

  const reasons = [
    `${closedTrades.length} closed trades`,
    `${Math.round(winRate * 100)}% win rate`,
    `${averageReturnPct}% average return`,
    `${maxDrawdownPct}% max drawdown`
  ];

  const copyEligible =
    closedTrades.length >= policy.minClosedTrades &&
    winRate >= policy.minWinRate &&
    maxDrawdownPct <= policy.maxDrawdownPct &&
    realizedPnlUsd > 0 &&
    score >= 70;

  if (!copyEligible) {
    if (closedTrades.length < policy.minClosedTrades) reasons.push("blocked: sample size too small");
    if (winRate < policy.minWinRate) reasons.push("blocked: win rate below threshold");
    if (maxDrawdownPct > policy.maxDrawdownPct) reasons.push("blocked: drawdown above threshold");
    if (realizedPnlUsd <= 0) reasons.push("blocked: no positive realized PnL");
    if (score < 70) reasons.push("blocked: copy score below 70");
  }

  return {
    address: wallet.address,
    label: wallet.label,
    score,
    winRate,
    closedTrades: closedTrades.length,
    wins: wins.length,
    losses: losses.length,
    averageReturnPct,
    medianReturnPct,
    realizedPnlUsd,
    maxDrawdownPct,
    averageHoldMinutes,
    copyEligible,
    reasons
  };
}

function buildClosedTrades(trades: WalletTrade[]) {
  const ordered = [...trades].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const positions = new Map<string, { quantity: number; costBasisUsd: number; openedAt: string }>();
  const closed: Array<{ pnlUsd: number; returnPct: number; holdMinutes: number }> = [];

  for (const trade of ordered) {
    const position = positions.get(trade.tokenAddress) ?? {
      quantity: 0,
      costBasisUsd: 0,
      openedAt: trade.timestamp
    };

    if (trade.side === "buy") {
      if (position.quantity <= 0) position.openedAt = trade.timestamp;
      position.quantity += trade.tokenQuantity;
      position.costBasisUsd += trade.usdValue;
      positions.set(trade.tokenAddress, position);
      continue;
    }

    const soldQuantity = Math.min(position.quantity, trade.tokenQuantity);
    const averageCost = position.quantity > 0 ? position.costBasisUsd / position.quantity : 0;
    const soldCostBasis = soldQuantity * averageCost;
    const pnlUsd = trade.usdValue - soldCostBasis;
    const returnPct = soldCostBasis > 0 ? (pnlUsd / soldCostBasis) * 100 : 0;
    const holdMinutes = Math.max(0, (Date.parse(trade.timestamp) - Date.parse(position.openedAt)) / 60_000);

    position.quantity -= soldQuantity;
    position.costBasisUsd -= soldCostBasis;
    positions.set(trade.tokenAddress, position);
    closed.push({ pnlUsd: roundCurrency(pnlUsd), returnPct: round(returnPct, 2), holdMinutes });
  }

  return closed;
}

function calculateMaxDrawdownPct(pnls: number[]) {
  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  for (const pnl of pnls) {
    equity += pnl;
    peak = Math.max(peak, equity);
    if (peak > 0) {
      maxDrawdown = Math.max(maxDrawdown, ((peak - equity) / peak) * 100);
    }
  }
  return round(maxDrawdown, 2);
}

function median(values: number[]) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return round(sorted.length % 2 ? sorted[middle] ?? 0 : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2, 2);
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function round(value: number, decimals = 0) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function roundCurrency(value: number) {
  return round(value, 2);
}
