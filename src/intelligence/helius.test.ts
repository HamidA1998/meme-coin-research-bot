import { describe, expect, it } from "vitest";
import { HeliusWalletHistoryClient } from "./helius.js";

describe("HeliusWalletHistoryClient", () => {
  it("normalizes enhanced SWAP history into wallet trades", async () => {
    const client = new HeliusWalletHistoryClient({
      apiKey: "test-key",
      fetcher: async (url) => {
        const requestUrl = String(url);
        expect(requestUrl).toContain("/v0/addresses/wallet-1/transactions");
        expect(requestUrl).toContain("type=SWAP");
        expect(requestUrl).toContain("limit=10");
        expect(requestUrl).toContain("commitment=confirmed");
        expect(requestUrl).toContain("token-accounts=all");
        expect(requestUrl).toContain("sort-order=desc");
        return new Response(
          JSON.stringify([
            {
              timestamp: 1778491200,
              type: "SWAP",
              tokenTransfers: [
                {
                  fromUserAccount: "wallet-1",
                  toUserAccount: "pool",
                  mint: "So11111111111111111111111111111111111111112",
                  tokenAmount: 0.1,
                  symbol: "SOL"
                },
                {
                  fromUserAccount: "pool",
                  toUserAccount: "wallet-1",
                  mint: "meme-mint",
                  tokenAmount: 1000000,
                  symbol: "MEME"
                }
              ]
            }
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
    });

    const result = await client.fetchWalletSwaps("wallet-1", 10);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.trades[0]).toMatchObject({
        side: "buy",
        tokenAddress: "meme-mint",
        symbol: "MEME",
        tokenQuantity: 1000000
      });
    }
  });

  it("normalizes structured swap events when native SOL legs are not token transfers", async () => {
    const client = new HeliusWalletHistoryClient({
      apiKey: "test-key",
      fetcher: async (url) => {
        const requestUrl = String(url);
        expect(requestUrl).toContain("before-signature=sig-before");
        expect(requestUrl).toContain("limit=100");
        return new Response(
          JSON.stringify([
            {
              timestamp: 1778491300,
              type: "SWAP",
              signature: "swap-sig",
              tokenTransfers: [],
              events: {
                swap: {
                  nativeInput: {
                    account: "wallet-1",
                    amount: "250000000"
                  },
                  tokenOutputs: [
                    {
                      userAccount: "wallet-1",
                      mint: "fresh-meme-mint",
                      rawTokenAmount: {
                        tokenAmount: "1250000000",
                        decimals: 6
                      }
                    }
                  ]
                }
              }
            }
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
    });

    const result = await client.fetchWalletSwaps("wallet-1", { limit: 999, beforeSignature: "sig-before" });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.trades[0]).toMatchObject({
        side: "buy",
        tokenAddress: "fresh-meme-mint",
        symbol: "UNKNOWN",
        tokenQuantity: 1250,
        usdValue: 37.5,
        signature: "swap-sig"
      });
    }
  });
});
