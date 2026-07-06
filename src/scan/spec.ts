import { z } from "zod";
import { DexPair, DexPairSchema, TokenScoreOutputSchema } from "../scoring/spec.js";

export const CandidateSourceSchema = z.object({
  source: z.enum(["latest_profiles", "latest_boosts", "top_boosts", "community_takeovers", "search"]),
  chainId: z.string().min(1),
  tokenAddress: z.string().min(1),
  url: z.string().url().optional(),
  description: z.string().optional()
});

export type CandidateSource = z.infer<typeof CandidateSourceSchema>;

export interface MarketDataClient {
  fetchLatestCandidates(): Promise<CandidateSource[]>;
  fetchPairsByTokenAddresses(chainId: string, tokenAddresses: string[]): Promise<DexPair[]>;
  searchPairs(query: string): Promise<DexPair[]>;
}

export const ScanInputSchema = z.object({
  chains: z.array(z.string().min(1)).default(["solana", "base", "ethereum", "bsc"]),
  limit: z.number().int().min(1).max(100).default(25),
  minLiquidityUsd: z.number().nonnegative().default(0),
  minScore: z.number().min(0).max(100).default(0),
  query: z.string().min(1).optional()
});

export type ScanInput = z.input<typeof ScanInputSchema>;

export const ScanResultItemSchema = TokenScoreOutputSchema.extend({
  candidateSources: z.array(z.string()).default([])
});

export const ScanOutputSchema = z.object({
  generatedAt: z.string().datetime(),
  input: ScanInputSchema,
  candidateCount: z.number().int().nonnegative(),
  pairCount: z.number().int().nonnegative(),
  results: z.array(ScanResultItemSchema)
});

export type ScanOutput = z.infer<typeof ScanOutputSchema>;

export type ScanResult =
  | { success: true; data: ScanOutput }
  | {
      success: false;
      error: {
        code: "INVALID_INPUT" | "MARKET_DATA_ERROR" | "SCORING_ERROR" | "UNKNOWN_ERROR";
        message: string;
        recoverable: boolean;
      };
    };

export interface ScanSpec {
  execute(input: ScanInput): Promise<ScanResult>;
}

export const DexPairArraySchema = z.array(DexPairSchema);
