import { describe, expect, it } from "vitest";
import { SourceWalletDiscovery } from "./sourceDiscovery.js";

describe("SourceWalletDiscovery", () => {
  it("extracts candidate wallets from token swaps and ranks their wallet histories", async () => {
    const marketData = {
      fetchLatestCandidates: async () => [
        { source: "latest_profiles" as const, chainId: "solana", tokenAddress: "token-a" }
      ],
      fetchPairsByTokenAddresses: async () => [
        {
          chainId: "solana",
          pairAddress: "pair-a",
          baseToken: { address: "token-a", name: "Alpha", symbol: "ALPHA" },
          quoteToken: { address: "So11111111111111111111111111111111111111112", name: "Solana", symbol: "SOL" },
          priceUsd: "0.001",
          liquidity: { usd: 10000 },
          txns: { h24: { buys: 50, sells: 20 } },
          volume: { h24: 50000 },
          priceChange: { h1: 5, h6: 12, h24: 18 },
          pairCreatedAt: Date.now() - 60 * 60 * 1000,
          info: { websites: [{ url: "https://example.com" }] }
        }
      ],
      searchPairs: async () => []
    };
    const trades = Array.from({ length: 5 }).flatMap((_, index) => [
      {
        side: "buy" as const,
        tokenAddress: `closed-${index}`,
        symbol: `C${index}`,
        timestamp: `2026-05-0${index + 1}T10:00:00.000Z`,
        usdValue: 10,
        tokenQuantity: 100
      },
      {
        side: "sell" as const,
        tokenAddress: `closed-${index}`,
        symbol: `C${index}`,
        timestamp: `2026-05-0${index + 1}T11:00:00.000Z`,
        usdValue: 16,
        tokenQuantity: 100
      }
    ]);
    const helius = {
      fetchEnhancedTransactions: async () => ({
        success: true as const,
        data: [
          {
            timestamp: 1778491200,
            signature: "sig-a",
            tokenTransfers: [
              {
                fromUserAccount: "pool",
                toUserAccount: "wallet-address-alpha-111111111111",
                mint: "token-a",
                tokenAmount: 1000,
                symbol: "ALPHA"
              }
            ]
          }
        ]
      }),
      fetchWalletSwaps: async (address: string) => ({
        success: true as const,
        data: { address, trades }
      })
    };

    const result = await new SourceWalletDiscovery(marketData, helius).execute({
      tokenLimit: 1,
      candidateWalletLimit: 3,
      minLiquidityUsd: 0,
      minScore: 0,
      minClosedTrades: 3
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.rankedWallets[0]).toMatchObject({
        address: "wallet-address-alpha-111111111111",
        buyTouches: 1,
        copyEligible: true
      });
    }
  });
});
