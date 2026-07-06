import { z } from "zod";

export const TokenSchema = z.object({
  address: z.string().min(1),
  name: z.string().min(1),
  symbol: z.string().min(1)
});

export const TxnWindowSchema = z.object({
  buys: z.number().nonnegative().default(0),
  sells: z.number().nonnegative().default(0)
});

export const DexPairSchema = z.object({
  chainId: z.string().min(1),
  dexId: z.string().min(1).optional(),
  url: z.string().url().optional(),
  pairAddress: z.string().min(1),
  labels: z.array(z.string()).nullable().optional(),
  baseToken: TokenSchema,
  quoteToken: TokenSchema,
  priceNative: z.string().optional(),
  priceUsd: z.string().nullable().optional(),
  txns: z.record(z.string(), TxnWindowSchema).optional(),
  volume: z.record(z.string(), z.number().nonnegative()).optional(),
  priceChange: z.record(z.string(), z.number()).nullable().optional(),
  liquidity: z
    .object({
      usd: z.number().nonnegative().optional(),
      base: z.number().nonnegative().optional(),
      quote: z.number().nonnegative().optional()
    })
    .nullable()
    .optional(),
  fdv: z.number().nonnegative().nullable().optional(),
  marketCap: z.number().nonnegative().nullable().optional(),
  pairCreatedAt: z.number().int().nullable().optional(),
  info: z
    .object({
      websites: z.array(z.object({ url: z.string().url() })).optional(),
      socials: z
        .array(
          z.object({
            platform: z.string().min(1),
            handle: z.string().min(1).optional(),
            url: z.string().url().optional()
          })
        )
        .optional()
    })
    .optional(),
  boosts: z.object({ active: z.number().nonnegative().optional() }).optional()
});

export type DexPair = z.infer<typeof DexPairSchema>;

export const TokenScoreInputSchema = z.object({
  pair: DexPairSchema,
  nowMs: z.number().int().positive().default(() => Date.now())
});

export type TokenScoreInput = z.input<typeof TokenScoreInputSchema>;

export const RiskSeveritySchema = z.enum(["low", "medium", "high"]);

export const RiskFlagSchema = z.object({
  code: z.string().min(1),
  severity: RiskSeveritySchema,
  message: z.string().min(1)
});

export type RiskFlag = z.infer<typeof RiskFlagSchema>;

export const ScoreGradeSchema = z.enum(["A", "B", "C", "D", "F"]);

export const ScoreComponentSchema = z.object({
  name: z.string().min(1),
  points: z.number(),
  maxPoints: z.number(),
  reason: z.string().min(1)
});

export const TokenScoreOutputSchema = z.object({
  token: TokenSchema,
  chainId: z.string(),
  pairAddress: z.string(),
  pairUrl: z.string().url().optional(),
  priceUsd: z.number().nullable(),
  liquidityUsd: z.number(),
  marketCapUsd: z.number().nullable(),
  fdvUsd: z.number().nullable(),
  ageMinutes: z.number().nullable(),
  score: z.number().min(0).max(100),
  grade: ScoreGradeSchema,
  stance: z.enum(["reject", "avoid", "paper_watch", "watchlist"]),
  components: z.array(ScoreComponentSchema),
  riskFlags: z.array(RiskFlagSchema),
  reasons: z.array(z.string()),
  researchChecklist: z.array(z.string())
});

export type TokenScoreOutput = z.infer<typeof TokenScoreOutputSchema>;

export type TokenScoreResult =
  | { success: true; data: TokenScoreOutput }
  | {
      success: false;
      error: {
        code: "INVALID_INPUT" | "UNKNOWN_ERROR";
        message: string;
        recoverable: boolean;
      };
    };

export interface TokenScoreSpec {
  execute(input: TokenScoreInput): Promise<TokenScoreResult>;
}
