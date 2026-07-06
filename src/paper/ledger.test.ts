import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PaperLedger } from "./ledger.js";

let tempDir: string | undefined;

afterEach(async () => {
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
  tempDir = undefined;
});

describe("PaperLedger", () => {
  it("records a paper buy and aggregates the open position", async () => {
    tempDir = await mkdtemp(join(tmpdir(), "meme-scout-"));
    const ledger = new PaperLedger(join(tempDir, "ledger.jsonl"));

    const trade = await ledger.recordTrade({
      side: "buy",
      chainId: "solana",
      tokenAddress: "token-good",
      symbol: "GOOD",
      usd: 100,
      priceUsd: 0.0005
    });
    const portfolio = await ledger.getPortfolio();

    expect(trade.success).toBe(true);
    expect(portfolio.success).toBe(true);
    if (portfolio.success) {
      expect(portfolio.data.positions[0]).toMatchObject({
        chainId: "solana",
        tokenAddress: "token-good",
        symbol: "GOOD",
        quantity: 200000,
        costBasisUsd: 100
      });
    }
  });

  it("calculates win rate and realized PnL from closed paper sells", async () => {
    tempDir = await mkdtemp(join(tmpdir(), "meme-scout-"));
    const ledger = new PaperLedger(join(tempDir, "ledger.jsonl"));

    await ledger.recordTrade({
      side: "buy",
      chainId: "solana",
      tokenAddress: "token-good",
      symbol: "GOOD",
      usd: 100,
      priceUsd: 1
    });
    await ledger.recordTrade({
      side: "sell",
      chainId: "solana",
      tokenAddress: "token-good",
      symbol: "GOOD",
      usd: 150,
      priceUsd: 1.5
    });

    const stats = await ledger.getStats();

    expect(stats.success).toBe(true);
    if (stats.success) {
      expect(stats.data.closedTrades).toBe(1);
      expect(stats.data.wins).toBe(1);
      expect(stats.data.winRate).toBe(1);
      expect(stats.data.realizedPnlUsd).toBe(50);
    }
  });
});
