import { z } from "zod";

export const WalletTradeSchema = z.object({
  side: z.enum(["buy", "sell"]),
  tokenAddress: z.string().min(1),
  symbol: z.string().min(1).default("UNKNOWN"),
  timestamp: z.string().datetime(),
  usdValue: z.number().positive(),
  tokenQuantity: z.number().positive(),
  signature: z.string().optional()
});

export type WalletTrade = z.infer<typeof WalletTradeSchema>;

export const WalletHistorySchema = z.object({
  address: z.string().min(1),
  label: z.string().optional(),
  trades: z.array(WalletTradeSchema)
});

export type WalletHistory = z.infer<typeof WalletHistorySchema>;

export const PerformanceInputSchema = z.object({
  wallets: z.array(WalletHistorySchema),
  minClosedTrades: z.number().int().positive().default(8),
  minWinRate: z.number().min(0).max(1).default(0.58),
  maxDrawdownPct: z.number().min(0).max(100).default(35)
});

export type PerformanceInput = z.input<typeof PerformanceInputSchema>;

export type RankedWallet = {
  address: string;
  label?: string;
  score: number;
  winRate: number;
  closedTrades: number;
  wins: number;
  losses: number;
  averageReturnPct: number;
  medianReturnPct: number;
  realizedPnlUsd: number;
  maxDrawdownPct: number;
  averageHoldMinutes: number;
  copyEligible: boolean;
  reasons: string[];
};

export type PerformanceResult =
  | { success: true; data: { wallets: RankedWallet[] } }
  | {
      success: false;
      error: {
        code: "INVALID_INPUT" | "UNKNOWN_ERROR";
        message: string;
        recoverable: boolean;
      };
    };

export type CopyRiskPolicy = {
  enabled: boolean;
  maxSolPerTrade: number;
  dailyLossLimitUsd: number;
  currentDailyPnlUsd: number;
  maxOpenPositions: number;
  openPositions: number;
  minWalletScore: number;
  minWalletClosedTrades: number;
};

export type CopyTradeDecision =
  | {
      action: "copy";
      reasons: string[];
      trade: {
        tokenAddress: string;
        symbol: string;
        side: "buy" | "sell";
        solAmount: number;
        pool: "auto";
        maxSlippagePercent: number;
        sourceWallet: string;
      };
    }
  | {
      action: "block";
      reasons: string[];
      trade?: undefined;
    };
