import { z } from "zod";

export const LiveVenueSchema = z.enum(["pumpportal-local"]);
export type LiveVenue = z.infer<typeof LiveVenueSchema>;

export const PumpPoolSchema = z.enum(["pump", "raydium", "pump-amm", "launchlab", "raydium-cpmm", "bonk", "auto"]);
export type PumpPool = z.infer<typeof PumpPoolSchema>;

export const LiveTradeInputSchema = z.object({
  venue: LiveVenueSchema.default("pumpportal-local"),
  side: z.enum(["buy", "sell"]),
  chainId: z.literal("solana"),
  tokenAddress: z.string().min(1),
  amount: z.union([z.number().positive(), z.string().min(1)]),
  denominatedInSol: z.boolean(),
  slippagePercent: z.number().min(0.1).max(50).default(5),
  priorityFeeSol: z.number().min(0).max(0.25).default(0.00001),
  pool: PumpPoolSchema.default("pump"),
  send: z.boolean().default(false),
  acknowledgeLiveRisk: z.boolean().default(false),
  maxSolPerTrade: z.number().positive().max(5).default(0.05)
});

export type LiveTradeInput = z.input<typeof LiveTradeInputSchema>;
export type ParsedLiveTradeInput = z.output<typeof LiveTradeInputSchema>;

export type LiveTradeErrorCode =
  | "INVALID_INPUT"
  | "LIVE_RISK_NOT_ACKNOWLEDGED"
  | "MAX_SOL_PER_TRADE_EXCEEDED"
  | "INSUFFICIENT_SOL_RESERVE"
  | "UNSUPPORTED_VENUE"
  | "PROVIDER_ERROR"
  | "WALLET_NOT_CONFIGURED"
  | "TRANSACTION_ERROR"
  | "UNKNOWN_ERROR";

export type LiveTradeFailure = {
  success: false;
  error: {
    code: LiveTradeErrorCode;
    message: string;
    recoverable: boolean;
  };
};

export type LiveTradeBuild = {
  transactionBytes: Uint8Array;
  providerFeeNote?: string;
};

export type LiveTradeProviderInput = {
  publicKey: string;
  side: "buy" | "sell";
  tokenAddress: string;
  amount: number | string;
  denominatedInSol: boolean;
  slippagePercent: number;
  priorityFeeSol: number;
  pool: PumpPool;
};

export interface LiveTradeProvider {
  venue: LiveVenue;
  buildTrade(input: LiveTradeProviderInput): Promise<{ success: true; data: LiveTradeBuild } | LiveTradeFailure>;
}

export type LiveTradeSuccess = {
  success: true;
  data: {
    status: "built_not_sent" | "sent" | "confirmation_unknown";
    venue: LiveVenue;
    side: "buy" | "sell";
    chainId: "solana";
    tokenAddress: string;
    amount: number | string;
    denominatedInSol: boolean;
    slippagePercent: number;
    priorityFeeSol: number;
    pool: PumpPool;
    publicKey?: string;
    signature?: string;
    explorerUrl?: string;
    confirmationStatus?: "confirmed" | "unknown";
    confirmationError?: string;
    transactionBase64?: string;
    providerFeeNote?: string;
  };
};

export type LiveTradeResult = LiveTradeSuccess | LiveTradeFailure;
