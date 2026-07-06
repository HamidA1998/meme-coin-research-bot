import { describe, expect, it } from "vitest";
import { WalletPerformanceAnalyzer } from "./performance.js";

describe("WalletPerformanceAnalyzer", () => {
  it("ranks wallets by risk-adjusted closed-trade quality instead of raw win rate alone", async () => {
    const analyzer = new WalletPerformanceAnalyzer();
    const result = await analyzer.execute({
      wallets: [
        {
          address: "high-win-low-sample",
          label: "Tiny Sample",
          trades: [
            { side: "buy", tokenAddress: "A", symbol: "A", timestamp: "2026-05-01T00:00:00.000Z", usdValue: 100, tokenQuantity: 100 },
            { side: "sell", tokenAddress: "A", symbol: "A", timestamp: "2026-05-01T01:00:00.000Z", usdValue: 140, tokenQuantity: 100 }
          ]
        },
        {
          address: "steady-wallet",
          label: "Steady Wallet",
          trades: [
            { side: "buy", tokenAddress: "B", symbol: "B", timestamp: "2026-05-01T00:00:00.000Z", usdValue: 100, tokenQuantity: 100 },
            { side: "sell", tokenAddress: "B", symbol: "B", timestamp: "2026-05-01T02:00:00.000Z", usdValue: 160, tokenQuantity: 100 },
            { side: "buy", tokenAddress: "C", symbol: "C", timestamp: "2026-05-02T00:00:00.000Z", usdValue: 100, tokenQuantity: 100 },
            { side: "sell", tokenAddress: "C", symbol: "C", timestamp: "2026-05-02T02:00:00.000Z", usdValue: 145, tokenQuantity: 100 },
            { side: "buy", tokenAddress: "D", symbol: "D", timestamp: "2026-05-03T00:00:00.000Z", usdValue: 100, tokenQuantity: 100 },
            { side: "sell", tokenAddress: "D", symbol: "D", timestamp: "2026-05-03T02:00:00.000Z", usdValue: 82, tokenQuantity: 100 },
            { side: "buy", tokenAddress: "E", symbol: "E", timestamp: "2026-05-04T00:00:00.000Z", usdValue: 100, tokenQuantity: 100 },
            { side: "sell", tokenAddress: "E", symbol: "E", timestamp: "2026-05-04T02:00:00.000Z", usdValue: 155, tokenQuantity: 100 },
            { side: "buy", tokenAddress: "F", symbol: "F", timestamp: "2026-05-05T00:00:00.000Z", usdValue: 100, tokenQuantity: 100 },
            { side: "sell", tokenAddress: "F", symbol: "F", timestamp: "2026-05-05T02:00:00.000Z", usdValue: 150, tokenQuantity: 100 },
            { side: "buy", tokenAddress: "G", symbol: "G", timestamp: "2026-05-06T00:00:00.000Z", usdValue: 100, tokenQuantity: 100 },
            { side: "sell", tokenAddress: "G", symbol: "G", timestamp: "2026-05-06T02:00:00.000Z", usdValue: 170, tokenQuantity: 100 }
          ]
        }
      ],
      minClosedTrades: 3
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.wallets[0]?.address).toBe("steady-wallet");
      expect(result.data.wallets[0]?.copyEligible).toBe(true);
      expect(result.data.wallets.find((wallet) => wallet.address === "high-win-low-sample")?.copyEligible).toBe(false);
    }
  });
});
