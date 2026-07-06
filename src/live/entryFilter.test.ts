import { describe, expect, it } from "vitest";
import { EntryGateEvaluator } from "./entryFilter.js";
import type { CopyQueueItem } from "../dashboard/data.js";
import type { DexPair } from "../scoring/spec.js";
import type { MarketDataClient } from "../scan/spec.js";

describe("EntryGateEvaluator", () => {
  it("passes a fresh source signal with visible liquidity and no high-risk flags", async () => {
    const evaluator = new EntryGateEvaluator({
      marketData: marketDataWithPairs([pairFixture({ liquidityUsd: 120_000, ageMinutes: 90 })])
    });

    const result = await evaluator.evaluate(queueFixture());

    expect(result.status).toBe("pass");
    expect(result.market?.liquidityUsd).toBe(120_000);
    expect(result.recommendedSlippagePercent).toBeGreaterThan(0);
  });

  it("keeps a fresh pump signal in review when DEX depth is not visible yet", async () => {
    const evaluator = new EntryGateEvaluator({ marketData: marketDataWithPairs([]) });

    const result = await evaluator.evaluate(queueFixture({ tokenAddress: "FreshMint111111111111111111111111111111pump" }));

    expect(result.status).toBe("review");
    expect(result.recommendedSlippagePercent).toBe(0);
    expect(result.reasons.join(" ")).toContain("preview only");
  });
});

function queueFixture(overrides: Partial<CopyQueueItem> = {}): CopyQueueItem {
  return {
    id: "q-1",
    sourceWallet: "source",
    token: "MEME",
    tokenAddress: "Mint111111111111111111111111111111111111111",
    venue: "PumpPortal",
    detectedAgo: "20s",
    action: "copy",
    solAmount: 0.001,
    confidence: 0.88,
    risk: "low",
    reasons: ["wallet score 88", "70% win rate over 20 closed trades"],
    ...overrides
  };
}

function marketDataWithPairs(pairs: DexPair[]): MarketDataClient {
  return {
    async fetchLatestCandidates() {
      return [];
    },
    async fetchPairsByTokenAddresses() {
      return pairs;
    },
    async searchPairs() {
      return [];
    }
  };
}

function pairFixture(input: { liquidityUsd: number; ageMinutes: number }): DexPair {
  return {
    chainId: "solana",
    dexId: "pump-amm",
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
    priceUsd: "0.000001",
    txns: { h1: { buys: 190, sells: 70 } },
    volume: { h24: input.liquidityUsd * 2 },
    priceChange: { m5: 8, h1: 22, h6: 48 },
    liquidity: { usd: input.liquidityUsd },
    fdv: 750_000,
    marketCap: 700_000,
    pairCreatedAt: Date.now() - input.ageMinutes * 60_000,
    info: { websites: [{ url: "https://example.com" }], socials: [{ platform: "x", url: "https://x.com/example" }] }
  };
}
