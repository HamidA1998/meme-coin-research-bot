import { describe, expect, it } from "vitest";
import { LiveTradeExecutor } from "./executor.js";
import { LiveTradeProvider } from "./spec.js";

describe("LiveTradeExecutor", () => {
  it("previews a live trade without requiring wallet secrets when send is false", async () => {
    const provider: LiveTradeProvider = {
      venue: "pumpportal-local",
      async buildTrade() {
        return { success: true, data: { transactionBytes: new Uint8Array([1, 2, 3]), providerFeeNote: "0.5% provider fee" } };
      }
    };
    const executor = new LiveTradeExecutor(provider, { SOLANA_PUBLIC_KEY: "wallet-public-key" });

    const result = await executor.execute({
      venue: "pumpportal-local",
      side: "buy",
      chainId: "solana",
      tokenAddress: "mint-address",
      amount: 0.05,
      denominatedInSol: true,
      slippagePercent: 5,
      priorityFeeSol: 0.00001,
      pool: "pump",
      send: false,
      acknowledgeLiveRisk: true,
      maxSolPerTrade: 0.1
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.status).toBe("built_not_sent");
      expect(result.data.signature).toBeUndefined();
      expect(result.data.transactionBase64).toBe("AQID");
    }
  });
});
