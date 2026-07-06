import { describe, expect, it } from "vitest";
import { ScanHandler } from "./handler.js";
import { MarketDataClient } from "./spec.js";

describe("ScanHandler", () => {
  it("enriches latest candidates, scores pairs, and returns the highest ranked matches first", async () => {
    const client: MarketDataClient = {
      async fetchLatestCandidates() {
        return [
          { source: "latest_profiles", chainId: "solana", tokenAddress: "token-good" },
          { source: "latest_profiles", chainId: "solana", tokenAddress: "token-bad" }
        ];
      },
      async fetchPairsByTokenAddresses() {
        return [
          {
            chainId: "solana",
            dexId: "raydium",
            pairAddress: "pair-bad",
            baseToken: { address: "token-bad", name: "Bad Meme", symbol: "BAD" },
            quoteToken: { address: "So11111111111111111111111111111111111111112", name: "Wrapped SOL", symbol: "SOL" },
            priceUsd: "0.0001",
            txns: { h1: { buys: 8, sells: 40 }, h6: { buys: 40, sells: 130 }, h24: { buys: 100, sells: 420 } },
            volume: { h24: 4000 },
            priceChange: { m5: 80, h1: 170, h6: -40 },
            liquidity: { usd: 4500 },
            fdv: 80000,
            pairCreatedAt: Date.now() - 1000 * 60 * 8,
            info: {},
            boosts: { active: 0 }
          },
          {
            chainId: "solana",
            dexId: "raydium",
            pairAddress: "pair-good",
            baseToken: { address: "token-good", name: "Good Meme", symbol: "GOOD" },
            quoteToken: { address: "So11111111111111111111111111111111111111112", name: "Wrapped SOL", symbol: "SOL" },
            priceUsd: "0.0005",
            txns: { h1: { buys: 150, sells: 90 }, h6: { buys: 500, sells: 350 }, h24: { buys: 1800, sells: 1300 } },
            volume: { h24: 850000 },
            priceChange: { m5: 5, h1: 22, h6: 65 },
            liquidity: { usd: 160000 },
            marketCap: 3_500_000,
            pairCreatedAt: Date.now() - 1000 * 60 * 60 * 10,
            info: { websites: [{ url: "https://example.com" }], socials: [{ platform: "twitter", handle: "goodmeme" }] },
            boosts: { active: 1 }
          }
        ];
      },
      async searchPairs() {
        return [];
      }
    };

    const handler = new ScanHandler(client);
    const result = await handler.execute({ chains: ["solana"], limit: 2 });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.results).toHaveLength(2);
      expect(result.data.results[0]?.token.symbol).toBe("GOOD");
      expect(result.data.results[0]?.score).toBeGreaterThan(result.data.results[1]?.score ?? 0);
    }
  });
});
