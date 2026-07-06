import { describe, expect, it } from "vitest";
import { CopyTradePlanner } from "./copyPlanner.js";

describe("CopyTradePlanner", () => {
  it("blocks copy trades from ineligible wallets", () => {
    const planner = new CopyTradePlanner();
    const decision = planner.plan({
      wallet: {
        address: "weak",
        label: "Weak",
        score: 40,
        winRate: 0.95,
        closedTrades: 2,
        averageReturnPct: 80,
        realizedPnlUsd: 200,
        maxDrawdownPct: 10,
        copyEligible: false,
        reasons: []
      },
      sourceTrade: {
        side: "buy",
        tokenAddress: "mint",
        symbol: "MEME",
        timestamp: "2026-05-11T12:00:00.000Z",
        usdValue: 500,
        tokenQuantity: 1000000
      },
      policy: {
        enabled: true,
        maxSolPerTrade: 0.05,
        dailyLossLimitUsd: 150,
        currentDailyPnlUsd: 0,
        maxOpenPositions: 4,
        openPositions: 1,
        minWalletScore: 70,
        minWalletClosedTrades: 5
      }
    });

    expect(decision.action).toBe("block");
    expect(decision.reasons).toContain("wallet is not copy eligible");
  });

  it("sizes an allowed buy within max SOL and confidence limits", () => {
    const planner = new CopyTradePlanner();
    const decision = planner.plan({
      wallet: {
        address: "strong",
        label: "Strong",
        score: 88,
        winRate: 0.75,
        closedTrades: 30,
        averageReturnPct: 42,
        realizedPnlUsd: 4000,
        maxDrawdownPct: 18,
        copyEligible: true,
        reasons: []
      },
      sourceTrade: {
        side: "buy",
        tokenAddress: "mint",
        symbol: "MEME",
        timestamp: "2026-05-11T12:00:00.000Z",
        usdValue: 500,
        tokenQuantity: 1000000
      },
      policy: {
        enabled: true,
        maxSolPerTrade: 0.05,
        dailyLossLimitUsd: 150,
        currentDailyPnlUsd: 0,
        maxOpenPositions: 4,
        openPositions: 1,
        minWalletScore: 70,
        minWalletClosedTrades: 5
      }
    });

    expect(decision.action).toBe("copy");
    expect(decision.trade?.solAmount).toBeLessThanOrEqual(0.05);
    expect(decision.trade?.pool).toBe("auto");
  });
});
