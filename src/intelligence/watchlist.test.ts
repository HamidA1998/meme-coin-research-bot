import { describe, expect, it } from "vitest";
import { loadWatchedWallets } from "./watchlist.js";

describe("loadWatchedWallets", () => {
  it("parses comma-separated env watchlist entries", async () => {
    const wallets = await loadWatchedWallets({
      MEME_SCOUT_WATCHED_WALLETS: "wallet-a:fast wallet,wallet-b"
    });

    expect(wallets).toEqual([
      { address: "wallet-a", label: "fast wallet" },
      { address: "wallet-b", label: undefined }
    ]);
  });
});
