import { z } from "zod";
import { DexPair, DexPairSchema } from "../scoring/spec.js";
import { CandidateSource, CandidateSourceSchema, MarketDataClient } from "../scan/spec.js";

type Fetcher = typeof fetch;

type DexScreenerClientOptions = {
  baseUrl?: string;
  fetcher?: Fetcher;
};

const RawCandidateSchema = z.object({
  chainId: z.string().min(1),
  tokenAddress: z.string().min(1),
  url: z.string().url().optional(),
  description: z.string().optional()
});

const SearchResponseSchema = z.object({
  pairs: z.array(DexPairSchema).nullable().optional()
});

export class DexScreenerClient implements MarketDataClient {
  private readonly baseUrl: string;
  private readonly fetcher: Fetcher;

  constructor(options: DexScreenerClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? "https://api.dexscreener.com";
    this.fetcher = options.fetcher ?? fetch;
  }

  async fetchLatestCandidates(): Promise<CandidateSource[]> {
    const feeds: Array<{ path: string; source: CandidateSource["source"] }> = [
      { path: "/token-profiles/latest/v1", source: "latest_profiles" },
      { path: "/token-boosts/latest/v1", source: "latest_boosts" },
      { path: "/token-boosts/top/v1", source: "top_boosts" },
      { path: "/community-takeovers/latest/v1", source: "community_takeovers" }
    ];

    const candidates: CandidateSource[] = [];
    for (const feed of feeds) {
      const payload = await this.getJson(feed.path);
      for (const raw of normalizeArray(payload)) {
        const parsed = RawCandidateSchema.safeParse(raw);
        if (!parsed.success) continue;
        const candidate = CandidateSourceSchema.safeParse({
          ...parsed.data,
          source: feed.source
        });
        if (candidate.success) candidates.push(candidate.data);
      }
    }

    return candidates;
  }

  async fetchPairsByTokenAddresses(chainId: string, tokenAddresses: string[]): Promise<DexPair[]> {
    if (tokenAddresses.length === 0) return [];
    const safeChainId = encodeURIComponent(chainId);
    const safeAddresses = tokenAddresses.map((address) => encodeURIComponent(address)).join(",");
    const payload = await this.getJson(`/tokens/v1/${safeChainId}/${safeAddresses}`);
    return parsePairs(normalizeArray(payload));
  }

  async searchPairs(query: string): Promise<DexPair[]> {
    const payload = await this.getJson(`/latest/dex/search?q=${encodeURIComponent(query)}`);
    const parsed = SearchResponseSchema.safeParse(payload);
    return parsed.success ? parsed.data.pairs ?? [] : [];
  }

  private async getJson(path: string): Promise<unknown> {
    const response = await this.fetcher(`${this.baseUrl}${path}`);
    if (!response.ok) {
      throw new Error(`DEX Screener request failed (${response.status}) for ${path}`);
    }
    return response.json();
  }
}

function normalizeArray(payload: unknown) {
  return Array.isArray(payload) ? payload : [payload];
}

function parsePairs(items: unknown[]): DexPair[] {
  const pairs: DexPair[] = [];
  for (const item of items) {
    const parsed = DexPairSchema.safeParse(item);
    if (parsed.success) pairs.push(parsed.data);
  }
  return pairs;
}
