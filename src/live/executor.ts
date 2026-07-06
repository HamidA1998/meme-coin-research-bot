import { Connection, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { resolveSolanaRpcUrl } from "../config/rpc.js";
import { createMicroTradingPolicy } from "./microPolicy.js";
import { LiveTradeInput, LiveTradeProvider, LiveTradeResult } from "./spec.js";
import { validateLiveTrade } from "./risk.js";
import { loadSolanaKeypairFromEnv, signAndSendSolanaTransaction } from "./wallet.js";

export class LiveTradeExecutor {
  constructor(
    private readonly provider: LiveTradeProvider,
    private readonly env: NodeJS.ProcessEnv = process.env
  ) {}

  async execute(input: LiveTradeInput): Promise<LiveTradeResult> {
    try {
      const validation = validateLiveTrade(input);
      if (!validation.success) return validation;

      if (validation.data.venue !== this.provider.venue) {
        return {
          success: false,
          error: {
            code: "UNSUPPORTED_VENUE",
            message: `Executor is configured for ${this.provider.venue}, not ${validation.data.venue}.`,
            recoverable: true
          }
        };
      }

      const wallet = input.send ? await loadSolanaKeypairFromEnv(this.env) : undefined;
      if (wallet && !wallet.success) {
        return {
          success: false,
          error: {
            code: "WALLET_NOT_CONFIGURED",
            message: wallet.error.message,
            recoverable: wallet.error.recoverable
          }
        };
      }

      const publicKey = wallet?.success ? wallet.data.publicKey.toBase58() : this.env.SOLANA_PUBLIC_KEY;
      if (!publicKey) {
        return {
          success: false,
          error: {
            code: "WALLET_NOT_CONFIGURED",
            message: "Set SOLANA_PUBLIC_KEY for unsigned live previews, or SOLANA_KEYPAIR_PATH/SOLANA_PRIVATE_KEY for --send.",
            recoverable: true
          }
        };
      }

      const rpcUrl = resolveSolanaRpcUrl(this.env).url;
      if (input.send && wallet?.success && validation.data.side === "buy" && validation.data.denominatedInSol && typeof validation.data.amount === "number") {
        const balanceLamports = await new Connection(rpcUrl, "confirmed").getBalance(wallet.data.publicKey, "confirmed");
        const balanceSol = balanceLamports / LAMPORTS_PER_SOL;
        const policy = createMicroTradingPolicy(this.env, balanceSol);
        if (validation.data.amount > policy.maxSolPerTrade) {
          return {
            success: false,
            error: {
              code: "MAX_SOL_PER_TRADE_EXCEEDED",
              message: `Micro mode allows ${policy.maxSolPerTrade} SOL for this wallet balance while keeping ${policy.feeReserveSol} SOL reserved for fees and exits.`,
              recoverable: true
            }
          };
        }
        if (!policy.canOpenNewTrade) {
          return {
            success: false,
            error: {
              code: "INSUFFICIENT_SOL_RESERVE",
              message: `Wallet has ${round(balanceSol, 6)} SOL; needs at least ${round(policy.minSolForNewEntry, 6)} SOL to open a new micro trade and keep fee reserve.`,
              recoverable: true
            }
          };
        }
      }

      const built = await this.provider.buildTrade({
        publicKey,
        side: validation.data.side,
        tokenAddress: validation.data.tokenAddress,
        amount: validation.data.amount,
        denominatedInSol: validation.data.denominatedInSol,
        slippagePercent: validation.data.slippagePercent,
        priorityFeeSol: validation.data.priorityFeeSol,
        pool: validation.data.pool
      });
      if (!built.success) return built;

      if (!input.send) {
        return {
          success: true,
          data: {
            ...validation.data,
            publicKey,
            transactionBase64: Buffer.from(built.data.transactionBytes).toString("base64"),
            providerFeeNote: built.data.providerFeeNote
          }
        };
      }

      if (!wallet?.success) {
        return {
          success: false,
          error: {
            code: "WALLET_NOT_CONFIGURED",
            message: "Wallet could not be loaded for live send.",
            recoverable: true
          }
        };
      }

      const sent = await signAndSendSolanaTransaction({
        transactionBytes: built.data.transactionBytes,
        keypair: wallet.data,
        rpcUrl
      });

      return {
        success: true,
        data: {
          ...validation.data,
          status: sent.confirmed ? "sent" : "confirmation_unknown",
          publicKey,
          signature: sent.signature,
          explorerUrl: `https://solscan.io/tx/${sent.signature}`,
          confirmationStatus: sent.confirmationStatus,
          confirmationError: sent.confirmationError,
          providerFeeNote: built.data.providerFeeNote
        }
      };
    } catch (error) {
      return {
        success: false,
        error: {
          code: "TRANSACTION_ERROR",
          message: error instanceof Error ? error.message : String(error),
          recoverable: false
        }
      };
    }
  }
}

function round(value: number, decimals = 0) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
