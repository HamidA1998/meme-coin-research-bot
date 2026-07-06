import { describe, expect, it } from "vitest";
import { validateLiveTrade } from "./risk.js";

describe("validateLiveTrade", () => {
  it("rejects live trades without an explicit risk acknowledgement", () => {
    const result = validateLiveTrade({
      venue: "pumpportal-local",
      side: "buy",
      chainId: "solana",
      tokenAddress: "So11111111111111111111111111111111111111112",
      amount: 0.05,
      denominatedInSol: true,
      slippagePercent: 5,
      priorityFeeSol: 0.00001,
      pool: "pump",
      send: true,
      acknowledgeLiveRisk: false,
      maxSolPerTrade: 0.1
    });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.code).toBe("LIVE_RISK_NOT_ACKNOWLEDGED");
  });

  it("caps SOL-denominated buy size before execution", () => {
    const result = validateLiveTrade({
      venue: "pumpportal-local",
      side: "buy",
      chainId: "solana",
      tokenAddress: "So11111111111111111111111111111111111111112",
      amount: 0.25,
      denominatedInSol: true,
      slippagePercent: 5,
      priorityFeeSol: 0.00001,
      pool: "pump",
      send: true,
      acknowledgeLiveRisk: true,
      maxSolPerTrade: 0.1
    });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.code).toBe("MAX_SOL_PER_TRADE_EXCEEDED");
  });
});
