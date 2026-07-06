import { describe, expect, it } from "vitest";
import { buildExitPlans } from "./exitPolicy.js";
import type { AccountTelemetry } from "./account.js";
import type { DexPair } from "../scoring/spec.js";
import type { MarketDataClient } from "../scan/spec.js";

describe("buildExitPlans", () => {
  it("recommends a full exit when the hard stop is breached", async () => {
    const plans = await buildExitPlans({
      account: accountFixture(),
      marketData: marketDataWithPrice(0.0000007)
    });

    expect(plans[0]).toMatchObject({
      action: "sell_now",
      recommendedSellPercent: 100
    });
  });

  it("recommends a partial scale-out at the take-profit zone", async () => {
    const plans = await buildExitPlans({
      account: accountFixture(),
      marketData: marketDataWithPrice(0.0000015)
    });

    expect(plans[0]).toMatchObject({
      action: "preview_sell",
      recommendedSellPercent: 50
    });
  });
});

function accountFixture(): AccountTelemetry {
  return {
    walletAddress: "wallet",
    walletSource: "env",
    rpcUrl: "rpc",
    solBalance: 1,
    lamports: 1_000_000_000,
    tokenHoldings: [{ account: "token-account", mint: "Mint111111111111111111111111111111111111111", amount: 1_000_000, amountText: "1000000", decimals: 6 }],
    recentTrades: [
      {
        side: "buy",
        symbol: "MEME",
        tokenAddress: "Mint111111111111111111111111111111111111111",
        timestamp: new Date().toISOString(),
        usdValue: 1,
        tokenQuantity: 1_000_000,
        signature: "sig"
      }
    ],
    realizedPnlUsd: -1,
    providerStatus: [],
    errors: [],
    lastUpdated: new Date().toISOString()
  };
}

function marketDataWithPrice(priceUsd: number): MarketDataClient {
  return {
    async fetchLatestCandidates() {
      return [];
    },
    async fetchPairsByTokenAddresses() {
      return [pairFixture(priceUsd)];
    },
    async searchPairs() {
      return [];
    }
  };
}

function pairFixture(priceUsd: number): DexPair {
  return {
    chainId: "solana",
    pairAddress: "pair",
    baseToken: {
      address: "Mint111111111111111111111111111111111111111",
      name: "Meme",
      symbol: "MEME"
    },
    quoteToken: {
      address: "So11111111111111111111111111111111111111112",
      name: "Solana",
      symbol: "SOL"
    },
    priceUsd: String(priceUsd)
  };
}
