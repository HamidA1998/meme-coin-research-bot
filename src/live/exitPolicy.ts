import type { AccountTelemetry, AccountTrade, TokenHolding } from "./account.js";
import type { MarketDataClient } from "../scan/spec.js";

export type ExitAction = "hold" | "preview_sell" | "sell_now" | "price_unknown";

export type ExitPlan = {
  tokenAddress: string;
  symbol: string;
  action: ExitAction;
  recommendedSellPercent: number;
  reason: string;
  confidence: number;
  entryPriceUsd: number | null;
  currentPriceUsd: number | null;
  currentValueUsd: number | null;
  pnlPct: number | null;
  stopPct: number;
  takeProfitPct: number;
  trailingStopPct: number;
};

export async function buildExitPlans(input: {
  account: AccountTelemetry;
  marketData: MarketDataClient;
}): Promise<ExitPlan[]> {
  if (input.account.tokenHoldings.length === 0) return [];

  let priceByMint = new Map<string, number | null>();
  try {
    const pairs = await input.marketData.fetchPairsByTokenAddresses(
      "solana",
      input.account.tokenHoldings.map((holding) => holding.mint)
    );
    priceByMint = new Map(
      pairs
        .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))
        .map((pair) => [pair.baseToken.address, numberOrNull(pair.priceUsd)])
    );
  } catch {
    priceByMint = new Map();
  }

  return input.account.tokenHoldings.map((holding) => {
    const entry = latestBuyForMint(input.account.recentTrades, holding.mint);
    const currentPriceUsd = priceByMint.get(holding.mint) ?? null;
    return planExit(holding, entry, currentPriceUsd);
  });
}

function planExit(holding: TokenHolding, entry: AccountTrade | undefined, currentPriceUsd: number | null): ExitPlan {
  const entryPriceUsd = entry && entry.tokenQuantity > 0 ? entry.usdValue / entry.tokenQuantity : null;
  const currentValueUsd = currentPriceUsd === null ? null : currentPriceUsd * holding.amount;
  const pnlPct =
    entryPriceUsd !== null && currentPriceUsd !== null && entryPriceUsd > 0
      ? round(((currentPriceUsd - entryPriceUsd) / entryPriceUsd) * 100, 2)
      : null;

  const base = {
    tokenAddress: holding.mint,
    symbol: entry?.symbol ?? shortAddress(holding.mint),
    entryPriceUsd,
    currentPriceUsd,
    currentValueUsd,
    pnlPct,
    stopPct: -18,
    takeProfitPct: 45,
    trailingStopPct: 24
  };

  if (currentPriceUsd === null || entryPriceUsd === null || pnlPct === null) {
    return {
      ...base,
      action: "price_unknown",
      recommendedSellPercent: 0,
      confidence: 0.2,
      reason: "Entry or live price is missing; show manual/preview sell only, no automated exit."
    };
  }

  if (pnlPct <= -18) {
    return {
      ...base,
      action: "sell_now",
      recommendedSellPercent: 100,
      confidence: 0.9,
      reason: `Hard stop hit at ${pnlPct}%.`
    };
  }

  if (pnlPct >= 90) {
    return {
      ...base,
      action: "preview_sell",
      recommendedSellPercent: 35,
      confidence: 0.82,
      reason: `Runner profit ${pnlPct}%; scale out and trail the rest.`
    };
  }

  if (pnlPct >= 45) {
    return {
      ...base,
      action: "preview_sell",
      recommendedSellPercent: 50,
      confidence: 0.78,
      reason: `Take-profit zone reached at ${pnlPct}%.`
    };
  }

  return {
    ...base,
    action: "hold",
    recommendedSellPercent: 0,
    confidence: 0.65,
    reason: `Holding inside stop/target band at ${pnlPct}%.`
  };
}

function latestBuyForMint(trades: AccountTrade[], mint: string) {
  return [...trades]
    .filter((trade) => trade.side === "buy" && trade.tokenAddress === mint)
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0];
}

function numberOrNull(value: string | null | undefined) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function shortAddress(value: string) {
  if (value.length <= 12) return value;
  return `${value.slice(0, 5)}...${value.slice(-4)}`;
}

function round(value: number, decimals = 0) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
