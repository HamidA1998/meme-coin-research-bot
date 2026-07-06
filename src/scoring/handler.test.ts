import { describe, expect, it } from "vitest";
import { TokenScoreHandler } from "./handler.js";

describe("TokenScoreHandler", () => {
  it("scores a liquid token with balanced demand higher than a thin illiquid token", async () => {
    const handler = new TokenScoreHandler();

    const strong = await handler.execute({
      pair: {
        chainId: "solana",
        dexId: "raydium",
        pairAddress: "pair-strong",
        url: "https://dexscreener.com/solana/pair-strong",
        baseToken: {
          address: "token-strong",
          name: "Strong Meme",
          symbol: "STRONG"
        },
        quoteToken: {
          address: "So11111111111111111111111111111111111111112",
          name: "Wrapped SOL",
          symbol: "SOL"
        },
        priceUsd: "0.00042",
        txns: {
          m5: { buys: 18, sells: 10 },
          h1: { buys: 160, sells: 95 },
          h6: { buys: 620, sells: 420 },
          h24: { buys: 2100, sells: 1700 }
        },
        volume: { m5: 12000, h1: 95000, h6: 420000, h24: 1300000 },
        priceChange: { m5: 4.2, h1: 18, h6: 36, h24: 82 },
        liquidity: { usd: 175000, base: 100000000, quote: 900 },
        fdv: 4200000,
        marketCap: 3900000,
        pairCreatedAt: Date.now() - 1000 * 60 * 60 * 14,
        info: {
          websites: [{ url: "https://example.com" }],
          socials: [{ platform: "twitter", handle: "strongmeme" }]
        },
        boosts: { active: 1 }
      }
    });

    const weak = await handler.execute({
      pair: {
        chainId: "solana",
        dexId: "raydium",
        pairAddress: "pair-weak",
        url: "https://dexscreener.com/solana/pair-weak",
        baseToken: {
          address: "token-weak",
          name: "Weak Meme",
          symbol: "WEAK"
        },
        quoteToken: {
          address: "So11111111111111111111111111111111111111112",
          name: "Wrapped SOL",
          symbol: "SOL"
        },
        priceUsd: "0.000001",
        txns: {
          m5: { buys: 1, sells: 8 },
          h1: { buys: 8, sells: 30 },
          h6: { buys: 20, sells: 80 },
          h24: { buys: 55, sells: 180 }
        },
        volume: { m5: 120, h1: 850, h6: 2200, h24: 9000 },
        priceChange: { m5: 96, h1: 155, h6: -44, h24: -71 },
        liquidity: { usd: 3200, base: 100000000, quote: 18 },
        fdv: 68000,
        marketCap: 52000,
        pairCreatedAt: Date.now() - 1000 * 60 * 12,
        info: {},
        boosts: { active: 0 }
      }
    });

    expect(strong.success).toBe(true);
    expect(weak.success).toBe(true);
    if (strong.success && weak.success) {
      expect(strong.data.score).toBeGreaterThan(weak.data.score);
      expect(strong.data.grade).toMatch(/[ABC]/);
      expect(weak.data.riskFlags.length).toBeGreaterThan(0);
    }
  });
});
