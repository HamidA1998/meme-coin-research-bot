import { describe, expect, it } from "vitest";
import { PumpPortalLocalTradeProvider } from "./pumpportal.js";

describe("PumpPortalLocalTradeProvider", () => {
  it("builds a local transaction request without sending private key material", async () => {
    const seenBodies: unknown[] = [];
    const provider = new PumpPortalLocalTradeProvider({
      fetcher: async (_url, init) => {
        seenBodies.push(JSON.parse(String(init?.body)));
        return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      }
    });

    const result = await provider.buildTrade({
      publicKey: "wallet-public-key",
      side: "buy",
      tokenAddress: "mint-address",
      amount: 0.05,
      denominatedInSol: true,
      slippagePercent: 3,
      priorityFeeSol: 0.00001,
      pool: "pump"
    });

    expect(result.success).toBe(true);
    expect(seenBodies[0]).toEqual({
      publicKey: "wallet-public-key",
      action: "buy",
      mint: "mint-address",
      denominatedInSol: "true",
      amount: 0.05,
      slippage: 3,
      priorityFee: 0.00001,
      pool: "pump"
    });
    expect(JSON.stringify(seenBodies[0])).not.toContain("private");
  });
});
