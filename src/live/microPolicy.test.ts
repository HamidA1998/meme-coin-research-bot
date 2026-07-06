import { describe, expect, it } from "vitest";
import { createMicroTradingPolicy } from "./microPolicy.js";

describe("createMicroTradingPolicy", () => {
  it("keeps a fee reserve and allows a 0.001 SOL micro entry for the funded bot wallet", () => {
    const policy = createMicroTradingPolicy({}, 0.009158);

    expect(policy.maxSolPerTrade).toBe(0.001);
    expect(policy.feeReserveSol).toBe(0.006);
    expect(policy.canOpenNewTrade).toBe(true);
  });

  it("blocks new entries when only fee reserve remains", () => {
    const policy = createMicroTradingPolicy({}, 0.0065);

    expect(policy.maxSolPerTrade).toBeLessThan(0.001);
    expect(policy.canOpenNewTrade).toBe(false);
  });
});
