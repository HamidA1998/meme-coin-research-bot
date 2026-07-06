import { LiveTradeInput, LiveTradeInputSchema, LiveTradeResult } from "./spec.js";

export function validateLiveTrade(input: LiveTradeInput): LiveTradeResult {
  const parsed = LiveTradeInputSchema.safeParse(input);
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

  if (parsed.data.send && !parsed.data.acknowledgeLiveRisk) {
    return {
      success: false,
      error: {
        code: "LIVE_RISK_NOT_ACKNOWLEDGED",
        message: "Live broadcast requires --i-understand-live-risk.",
        recoverable: true
      }
    };
  }

  if (parsed.data.side === "buy" && parsed.data.denominatedInSol && typeof parsed.data.amount === "number") {
    if (parsed.data.amount > parsed.data.maxSolPerTrade) {
      return {
        success: false,
        error: {
          code: "MAX_SOL_PER_TRADE_EXCEEDED",
          message: `Trade amount ${parsed.data.amount} SOL exceeds maxSolPerTrade ${parsed.data.maxSolPerTrade} SOL.`,
          recoverable: true
        }
      };
    }
  }

  return {
    success: true,
    data: {
      status: "built_not_sent",
      venue: parsed.data.venue,
      side: parsed.data.side,
      chainId: parsed.data.chainId,
      tokenAddress: parsed.data.tokenAddress,
      amount: parsed.data.amount,
      denominatedInSol: parsed.data.denominatedInSol,
      slippagePercent: parsed.data.slippagePercent,
      priorityFeeSol: parsed.data.priorityFeeSol,
      pool: parsed.data.pool
    }
  };
}
