import { TokenScoreHandler } from "../scoring/handler.js";
import { DexPair } from "../scoring/spec.js";
import {
  CandidateSource,
  MarketDataClient,
  ScanInput,
  ScanInputSchema,
  ScanResult,
  ScanSpec
} from "./spec.js";

export class ScanHandler implements ScanSpec {
  private readonly scorer = new TokenScoreHandler();

  constructor(private readonly marketData: MarketDataClient) {}

  async execute(input: ScanInput): Promise<ScanResult> {
    try {
      const parsed = ScanInputSchema.safeParse(input);
      if (!parsed.success) {
        return {
          success: false,
          error: {
            code: "INVALID_INPUT",
            message: parsed.error.issues.map((issue) => issue.message).join("; "),
            recoverable: true
          }
        };
      }

      const scanInput = parsed.data;
      const allowedChains = new Set(scanInput.chains.map((chain) => chain.toLowerCase()));
      const candidates = scanInput.query
        ? []
        : (await this.marketData.fetchLatestCandidates()).filter((candidate) =>
            allowedChains.has(candidate.chainId.toLowerCase())
          );
      const sourceMap = buildSourceMap(candidates);
      const pairs = scanInput.query
        ? await this.marketData.searchPairs(scanInput.query)
        : await this.fetchCandidatePairs(candidates);
      const dedupedPairs = dedupePairs(pairs).filter((pair) => allowedChains.has(pair.chainId.toLowerCase()));
      const scored = [];

      for (const pair of dedupedPairs) {
        const result = await this.scorer.execute({ pair });
        if (!result.success) {
          return {
            success: false,
            error: {
              code: "SCORING_ERROR",
              message: result.error.message,
              recoverable: result.error.recoverable
            }
          };
        }

        const liquidityUsd = result.data.liquidityUsd;
        if (liquidityUsd >= scanInput.minLiquidityUsd && result.data.score >= scanInput.minScore) {
          scored.push({
            ...result.data,
            candidateSources: sourceMap.get(sourceKey(pair.chainId, pair.baseToken.address)) ?? []
          });
        }
      }

      scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return b.liquidityUsd - a.liquidityUsd;
      });

      return {
        success: true,
        data: {
          generatedAt: new Date().toISOString(),
          input: scanInput,
          candidateCount: candidates.length,
          pairCount: dedupedPairs.length,
          results: scored.slice(0, scanInput.limit)
        }
      };
    } catch (error) {
      return {
        success: false,
        error: {
          code: "UNKNOWN_ERROR",
          message: error instanceof Error ? error.message : String(error),
          recoverable: false
        }
      };
    }
  }

  private async fetchCandidatePairs(candidates: CandidateSource[]): Promise<DexPair[]> {
    const byChain = new Map<string, Set<string>>();
    for (const candidate of candidates) {
      const chainId = candidate.chainId.toLowerCase();
      if (!byChain.has(chainId)) byChain.set(chainId, new Set());
      byChain.get(chainId)?.add(candidate.tokenAddress);
    }

    const pairs: DexPair[] = [];
    for (const [chainId, addresses] of byChain) {
      const chunks = chunk([...addresses], 30);
      for (const addressChunk of chunks) {
        pairs.push(...(await this.marketData.fetchPairsByTokenAddresses(chainId, addressChunk)));
      }
    }

    return pairs;
  }
}

function dedupePairs(pairs: DexPair[]) {
  const bestByPair = new Map<string, DexPair>();
  for (const pair of pairs) {
    const key = `${pair.chainId}:${pair.pairAddress}`;
    const existing = bestByPair.get(key);
    if (!existing || (pair.liquidity?.usd ?? 0) > (existing.liquidity?.usd ?? 0)) {
      bestByPair.set(key, pair);
    }
  }
  return [...bestByPair.values()];
}

function buildSourceMap(candidates: CandidateSource[]) {
  const sourceMap = new Map<string, string[]>();
  for (const candidate of candidates) {
    const key = sourceKey(candidate.chainId, candidate.tokenAddress);
    const sources = sourceMap.get(key) ?? [];
    sources.push(candidate.source);
    sourceMap.set(key, [...new Set(sources)]);
  }
  return sourceMap;
}

function sourceKey(chainId: string, tokenAddress: string) {
  return `${chainId.toLowerCase()}:${tokenAddress.toLowerCase()}`;
}

function chunk<T>(items: T[], size: number) {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}
