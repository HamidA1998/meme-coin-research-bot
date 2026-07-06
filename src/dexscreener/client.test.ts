import { describe, expect, it } from "vitest";
import { DexScreenerClient } from "./client.js";

describe("DexScreenerClient", () => {
  it("normalizes latest candidate feeds into typed candidate sources", async () => {
    const fetcher: typeof fetch = async (url) => {
      const href = String(url);
      if (href.endsWith("/token-profiles/latest/v1")) {
        return jsonResponse([{ chainId: "solana", tokenAddress: "token-a", url: "https://dexscreener.com/solana/a" }]);
      }
      if (href.endsWith("/token-boosts/latest/v1")) {
        return jsonResponse({ chainId: "base", tokenAddress: "token-b", description: "boosted" });
      }
      if (href.endsWith("/token-boosts/top/v1")) {
        return jsonResponse([{ chainId: "solana", tokenAddress: "token-c" }]);
      }
      if (href.endsWith("/community-takeovers/latest/v1")) {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected URL ${href}`);
    };

    const client = new DexScreenerClient({ fetcher });
    const candidates = await client.fetchLatestCandidates();

    expect(candidates.map((candidate) => candidate.source)).toEqual([
      "latest_profiles",
      "latest_boosts",
      "top_boosts"
    ]);
    expect(candidates.map((candidate) => candidate.tokenAddress)).toEqual(["token-a", "token-b", "token-c"]);
  });
});

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}
