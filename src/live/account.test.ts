import { PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { AccountTelemetryClient } from "./account.js";

describe("AccountTelemetryClient", () => {
  it("returns a waiting state when no wallet public key is configured", async () => {
    const connection = {
      getBalance: vi.fn(),
      getParsedTokenAccountsByOwner: vi.fn()
    };
    const client = new AccountTelemetryClient({ env: {}, connection, helius: { fetchWalletSwaps: vi.fn() } });

    const telemetry = await client.fetch();

    expect(telemetry.walletAddress).toBeUndefined();
    expect(telemetry.solBalance).toBeNull();
    expect(telemetry.providerStatus.find((provider) => provider.id === "solana-rpc")?.status).toBe("waiting");
    expect(connection.getBalance).not.toHaveBeenCalled();
  });

  it("loads SOL balance, token balances, and parsed Helius trades", async () => {
    const owner = new PublicKey("11111111111111111111111111111111");
    const connection = {
      getBalance: vi.fn(async () => 1_250_000_000),
      getParsedTokenAccountsByOwner: vi.fn(async () => ({
        value: [
          {
            pubkey: { toBase58: () => "token-account-1" },
            account: {
              data: {
                parsed: {
                  info: {
                    mint: "meme-mint",
                    tokenAmount: { decimals: 6, uiAmount: 4200, uiAmountString: "4200" }
                  }
                }
              }
            }
          }
        ]
      }))
    };
    const helius = {
      fetchWalletSwaps: vi.fn(async () => ({
        success: true as const,
        data: {
          address: owner.toBase58(),
          trades: [
            {
              side: "buy" as const,
              tokenAddress: "meme-mint",
              symbol: "MEME",
              timestamp: "2026-05-11T12:00:00.000Z",
              usdValue: 25,
              tokenQuantity: 4200,
              signature: "sig-1"
            }
          ]
        }
      }))
    };

    const client = new AccountTelemetryClient({
      env: { SOLANA_PUBLIC_KEY: owner.toBase58(), SOLANA_RPC_URL: "https://rpc.example", HELIUS_API_KEY: "key" },
      connection,
      helius
    });

    const telemetry = await client.fetch();

    expect(telemetry.walletAddress).toBe(owner.toBase58());
    expect(telemetry.rpcUrl).toBe("https://rpc.example/");
    expect(telemetry.solBalance).toBe(1.25);
    expect(telemetry.tokenHoldings[0]).toMatchObject({ mint: "meme-mint", amount: 4200 });
    expect(telemetry.recentTrades[0]).toMatchObject({ symbol: "MEME", signature: "sig-1" });
    expect(helius.fetchWalletSwaps).toHaveBeenCalledWith(owner.toBase58(), 50);
  });

  it("backs off provider calls after a rate limit response", async () => {
    const owner = new PublicKey("11111111111111111111111111111111");
    const rateLimit = new Error('429 Too Many Requests: {"error":{"message":"max usage reached"}}');
    const connection = {
      getBalance: vi.fn(async () => {
        throw rateLimit;
      }),
      getParsedTokenAccountsByOwner: vi.fn(async () => {
        throw rateLimit;
      })
    };
    const helius = {
      fetchWalletSwaps: vi.fn(async () => ({
        success: false as const,
        error: { code: "PROVIDER_ERROR" as const, message: "Helius wallet history failed (429 Too Many Requests)", recoverable: true }
      }))
    };
    const client = new AccountTelemetryClient({
      env: {
        SOLANA_PUBLIC_KEY: owner.toBase58(),
        SOLANA_RPC_URL: "https://rpc.example",
        HELIUS_API_KEY: "key",
        MEME_SCOUT_RATE_LIMIT_COOLDOWN_MS: "60000"
      },
      connection,
      helius
    });

    const first = await client.fetch();
    const second = await client.fetch();

    expect(first.errors.some((message) => message.includes("429"))).toBe(true);
    expect(second.errors[0]).toContain("Provider rate limit cooldown active");
    expect(connection.getBalance).toHaveBeenCalledTimes(1);
    expect(connection.getParsedTokenAccountsByOwner).toHaveBeenCalledTimes(1);
    expect(helius.fetchWalletSwaps).toHaveBeenCalledTimes(1);
  });
});
