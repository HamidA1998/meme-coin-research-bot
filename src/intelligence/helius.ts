import { z } from "zod";
import { WalletHistory, WalletTrade } from "./spec.js";

const HELIUS_MAINNET_BASE_URL = "https://api-mainnet.helius-rpc.com";
const SOL_MINT = "So11111111111111111111111111111111111111112";
const LAMPORTS_PER_SOL = 1_000_000_000;
const LAMPORT_SOL_USD_FALLBACK = 150;

type HeliusOptions = {
  apiKey?: string;
  baseUrl?: string;
  fetcher?: typeof fetch;
};

type HeliusFailure = {
  success: false;
  error: { code: "API_KEY_MISSING" | "PROVIDER_ERROR"; message: string; recoverable: boolean };
};

export type HeliusWalletSwapOptions = {
  limit?: number;
  beforeSignature?: string;
  afterSignature?: string;
  commitment?: "confirmed" | "finalized";
  tokenAccounts?: "none" | "balanceChanged" | "all";
  sortOrder?: "asc" | "desc";
};

const NumericAmountSchema = z.union([z.string(), z.number()]);

const TokenTransferSchema = z
  .object({
    fromUserAccount: z.string().optional(),
    toUserAccount: z.string().optional(),
    mint: z.string().min(1),
    tokenAmount: z.number().nonnegative(),
    symbol: z.string().optional()
  })
  .passthrough();

const NativeBalanceChangeSchema = z
  .object({
    account: z.string().optional(),
    amount: NumericAmountSchema
  })
  .passthrough();

const RawTokenAmountSchema = z
  .object({
    tokenAmount: NumericAmountSchema,
    decimals: z.number().int().nonnegative().default(0)
  })
  .passthrough();

const TokenBalanceChangeSchema = z
  .object({
    userAccount: z.string().optional(),
    tokenAccount: z.string().optional(),
    mint: z.string().min(1),
    rawTokenAmount: RawTokenAmountSchema
  })
  .passthrough();

const SwapEventSchema = z
  .object({
    nativeInput: NativeBalanceChangeSchema.nullish(),
    nativeOutput: NativeBalanceChangeSchema.nullish(),
    tokenInputs: z.array(TokenBalanceChangeSchema).nullish(),
    tokenOutputs: z.array(TokenBalanceChangeSchema).nullish()
  })
  .passthrough();

const EnhancedTransactionSchema = z
  .object({
    timestamp: z.number().optional(),
    type: z.string().optional(),
    tokenTransfers: z.array(TokenTransferSchema).optional(),
    nativeTransfers: z.array(z.unknown()).optional(),
    events: z
      .object({
        swap: SwapEventSchema.optional()
      })
      .passthrough()
      .nullish(),
    signature: z.string().optional()
  })
  .passthrough();

export type HeliusEnhancedTransaction = z.infer<typeof EnhancedTransactionSchema>;

export class HeliusWalletHistoryClient {
  private readonly apiKey: string | undefined;
  private readonly baseUrl: string;
  private readonly fetcher: typeof fetch;

  constructor(options: HeliusOptions = {}) {
    this.apiKey = options.apiKey ?? process.env.HELIUS_API_KEY;
    this.baseUrl = options.baseUrl ?? HELIUS_MAINNET_BASE_URL;
    this.fetcher = options.fetcher ?? fetch;
  }

  async fetchWalletSwaps(address: string, input: number | HeliusWalletSwapOptions = {}): Promise<
    | { success: true; data: WalletHistory }
    | HeliusFailure
  > {
    const result = await this.fetchEnhancedTransactions(address, input);
    if (!result.success) return result;

    return {
      success: true,
      data: {
        address,
        trades: result.data.flatMap((transaction) => normalizeSwap(address, transaction))
      }
    };
  }

  async fetchEnhancedTransactions(
    address: string,
    input: number | HeliusWalletSwapOptions = {}
  ): Promise<{ success: true; data: HeliusEnhancedTransaction[] } | HeliusFailure> {
    if (!this.apiKey) {
      return {
        success: false,
        error: {
          code: "API_KEY_MISSING",
          message: "Set HELIUS_API_KEY to fetch parsed wallet swap history.",
          recoverable: true
        }
      };
    }

    try {
      const url = buildTransactionsUrl(this.baseUrl, address, this.apiKey, normalizeOptions(input));
      const response = await this.fetcher(url);
      if (!response.ok) {
        return {
          success: false,
          error: {
            code: "PROVIDER_ERROR",
            message: `Helius wallet history failed (${response.status} ${response.statusText})`,
            recoverable: true
          }
        };
      }

      const payload = z.array(EnhancedTransactionSchema).parse(await response.json());
      return {
        success: true,
        data: payload
      };
    } catch (error) {
      return {
        success: false,
        error: {
          code: "PROVIDER_ERROR",
          message: error instanceof Error ? error.message : String(error),
          recoverable: true
        }
      };
    }
  }
}

function buildTransactionsUrl(baseUrl: string, address: string, apiKey: string, options: Required<HeliusWalletSwapOptions>) {
  const url = new URL(`/v0/addresses/${encodeURIComponent(address)}/transactions`, baseUrl);
  url.searchParams.set("api-key", apiKey);
  url.searchParams.set("type", "SWAP");
  url.searchParams.set("limit", String(options.limit));
  url.searchParams.set("commitment", options.commitment);
  url.searchParams.set("token-accounts", options.tokenAccounts);
  url.searchParams.set("sort-order", options.sortOrder);
  if (options.beforeSignature) url.searchParams.set("before-signature", options.beforeSignature);
  if (options.afterSignature) url.searchParams.set("after-signature", options.afterSignature);
  return url;
}

function normalizeSwap(wallet: string, transaction: z.infer<typeof EnhancedTransactionSchema>): WalletTrade[] {
  const fromTransfers = normalizeTransferSwap(wallet, transaction);
  if (fromTransfers.length > 0) return fromTransfers;

  return normalizeEventSwap(wallet, transaction);
}

function normalizeTransferSwap(wallet: string, transaction: z.infer<typeof EnhancedTransactionSchema>): WalletTrade[] {
  const transfers = transaction.tokenTransfers ?? [];
  const outgoing = transfers.find((transfer) => transfer.fromUserAccount === wallet);
  const incoming = transfers.find((transfer) => transfer.toUserAccount === wallet);
  const timestamp = new Date((transaction.timestamp ?? Math.floor(Date.now() / 1000)) * 1000).toISOString();

  if (outgoing?.mint === SOL_MINT && outgoing.tokenAmount > 0 && incoming && incoming.mint !== SOL_MINT && incoming.tokenAmount > 0) {
    return [
      {
        side: "buy",
        tokenAddress: incoming.mint,
        symbol: incoming.symbol ?? "UNKNOWN",
        timestamp,
        usdValue: roundCurrency(outgoing.tokenAmount * LAMPORT_SOL_USD_FALLBACK),
        tokenQuantity: incoming.tokenAmount,
        signature: transaction.signature
      }
    ];
  }

  if (incoming?.mint === SOL_MINT && incoming.tokenAmount > 0 && outgoing && outgoing.mint !== SOL_MINT && outgoing.tokenAmount > 0) {
    return [
      {
        side: "sell",
        tokenAddress: outgoing.mint,
        symbol: outgoing.symbol ?? "UNKNOWN",
        timestamp,
        usdValue: roundCurrency(incoming.tokenAmount * LAMPORT_SOL_USD_FALLBACK),
        tokenQuantity: outgoing.tokenAmount,
        signature: transaction.signature
      }
    ];
  }

  return [];
}

function normalizeEventSwap(wallet: string, transaction: z.infer<typeof EnhancedTransactionSchema>): WalletTrade[] {
  const swap = transaction.events?.swap;
  if (!swap) return [];

  const timestamp = new Date((transaction.timestamp ?? Math.floor(Date.now() / 1000)) * 1000).toISOString();

  if (swap.nativeInput) {
    const output = findWalletTokenChange(swap.tokenOutputs ?? [], wallet);
    const solAmount = lamportsToSol(swap.nativeInput.amount);
    const tokenQuantity = output ? rawTokenQuantity(output.rawTokenAmount) : undefined;

    if (output && solAmount > 0 && tokenQuantity && output.mint !== SOL_MINT) {
      return [
        {
          side: "buy",
          tokenAddress: output.mint,
          symbol: "UNKNOWN",
          timestamp,
          usdValue: roundCurrency(solAmount * LAMPORT_SOL_USD_FALLBACK),
          tokenQuantity,
          signature: transaction.signature
        }
      ];
    }
  }

  if (swap.nativeOutput) {
    const input = findWalletTokenChange(swap.tokenInputs ?? [], wallet);
    const solAmount = lamportsToSol(swap.nativeOutput.amount);
    const tokenQuantity = input ? rawTokenQuantity(input.rawTokenAmount) : undefined;

    if (input && solAmount > 0 && tokenQuantity && input.mint !== SOL_MINT) {
      return [
        {
          side: "sell",
          tokenAddress: input.mint,
          symbol: "UNKNOWN",
          timestamp,
          usdValue: roundCurrency(solAmount * LAMPORT_SOL_USD_FALLBACK),
          tokenQuantity,
          signature: transaction.signature
        }
      ];
    }
  }

  return [];
}

function normalizeOptions(input: number | HeliusWalletSwapOptions): Required<HeliusWalletSwapOptions> {
  const options = typeof input === "number" ? { limit: input } : input;
  return {
    limit: clampInteger(options.limit ?? 100, 1, 100),
    commitment: options.commitment ?? "confirmed",
    tokenAccounts: options.tokenAccounts ?? "all",
    sortOrder: options.sortOrder ?? "desc",
    beforeSignature: options.beforeSignature ?? "",
    afterSignature: options.afterSignature ?? ""
  };
}

function findWalletTokenChange(changes: z.infer<typeof TokenBalanceChangeSchema>[], wallet: string) {
  return changes.find((change) => change.userAccount === wallet) ?? changes[0];
}

function rawTokenQuantity(raw: z.infer<typeof RawTokenAmountSchema>) {
  const amount = numericAmount(raw.tokenAmount);
  if (!Number.isFinite(amount) || amount <= 0) return undefined;
  return amount / 10 ** raw.decimals;
}

function lamportsToSol(value: string | number) {
  const lamports = numericAmount(value);
  return Number.isFinite(lamports) ? lamports / LAMPORTS_PER_SOL : 0;
}

function numericAmount(value: string | number) {
  return typeof value === "number" ? value : Number(value);
}

function clampInteger(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return max;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function roundCurrency(value: number) {
  if (value <= 0) return 0;
  return Math.max(0.000001, Math.round(value * 1_000_000) / 1_000_000);
}
