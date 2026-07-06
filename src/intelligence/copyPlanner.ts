import { CopyRiskPolicy, CopyTradeDecision, RankedWallet, WalletTrade } from "./spec.js";

export class CopyTradePlanner {
  plan(input: { wallet: RankedWallet; sourceTrade: WalletTrade; policy: CopyRiskPolicy }): CopyTradeDecision {
    const reasons: string[] = [];

    if (!input.policy.enabled) reasons.push("copy trading is disabled");
    if (!input.wallet.copyEligible) reasons.push("wallet is not copy eligible");
    if (input.wallet.score < input.policy.minWalletScore) reasons.push("wallet score below policy threshold");
    if (input.wallet.closedTrades < input.policy.minWalletClosedTrades) reasons.push("wallet closed-trade count below policy threshold");
    if (input.policy.currentDailyPnlUsd <= -Math.abs(input.policy.dailyLossLimitUsd)) reasons.push("daily loss limit reached");
    if (input.policy.openPositions >= input.policy.maxOpenPositions) reasons.push("maximum open positions reached");
    if (input.sourceTrade.side !== "buy") reasons.push("source trade is not a buy entry");

    if (reasons.length > 0) return { action: "block", reasons };

    const confidence = confidenceMultiplier(input.wallet);
    const solAmount = round(Math.max(0.001, input.policy.maxSolPerTrade * confidence), 4);

    return {
      action: "copy",
      reasons: [
        `wallet score ${input.wallet.score}`,
        `${Math.round(input.wallet.winRate * 100)}% win rate over ${input.wallet.closedTrades} closed trades`,
        `${input.wallet.averageReturnPct}% average return`,
        `sized at ${Math.round(confidence * 100)}% of max risk`
      ],
      trade: {
        tokenAddress: input.sourceTrade.tokenAddress,
        symbol: input.sourceTrade.symbol,
        side: "buy",
        solAmount: Math.min(solAmount, input.policy.maxSolPerTrade),
        pool: "auto",
        maxSlippagePercent: input.wallet.score >= 85 ? 8 : 5,
        sourceWallet: input.wallet.address
      }
    };
  }
}

function confidenceMultiplier(wallet: RankedWallet) {
  const scorePart = (wallet.score - 70) / 30;
  const winPart = Math.max(0, wallet.winRate - 0.55);
  const drawdownPenalty = Math.min(0.35, wallet.maxDrawdownPct / 100);
  return clamp(0.35 + scorePart * 0.35 + winPart - drawdownPenalty, 0.15, 1);
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function round(value: number, decimals = 0) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
