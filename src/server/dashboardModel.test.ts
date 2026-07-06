import { describe, expect, it } from "vitest";
import { createDashboardState } from "./dashboardModel.js";

describe("createDashboardState", () => {
  it("returns a connected dashboard snapshot with risk, wallets, queue, venues, and audit events", () => {
    const snapshot = createDashboardState({ copyEnabled: true });

    expect(snapshot.status.copyEnabled).toBe(true);
    expect(snapshot.status.mode).toBe("armed");
    expect(snapshot.metrics.eligibleWallets).toBeGreaterThan(0);
    expect(snapshot.risk.maxSolPerTrade).toBeGreaterThan(0);
    expect(snapshot.wallets.length).toBeGreaterThan(0);
    expect(snapshot.queue.length).toBeGreaterThan(0);
    expect(snapshot.venues.some((venue) => venue.status === "live")).toBe(true);
    expect(snapshot.audit.length).toBeGreaterThan(0);
  });
});
