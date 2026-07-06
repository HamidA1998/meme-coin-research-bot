import { describe, expect, it } from "vitest";
import { maskRpcUrl, resolveSolanaRpcUrl } from "./rpc.js";

describe("resolveSolanaRpcUrl", () => {
  it("uses Helius RPC when the configured Solana RPC is public", () => {
    const rpc = resolveSolanaRpcUrl({
      SOLANA_RPC_URL: "https://api.mainnet.solana.com",
      HELIUS_API_KEY: "secret-key"
    });

    expect(rpc).toMatchObject({
      source: "helius-api-key",
      ignoredPublicUrl: true
    });
    expect(rpc.url).toBe("https://mainnet.helius-rpc.com/?api-key=secret-key");
  });

  it("masks API-key query strings for dashboard display", () => {
    expect(maskRpcUrl("https://mainnet.helius-rpc.com/?api-key=secret-key")).toBe("https://mainnet.helius-rpc.com/?...");
  });
});
