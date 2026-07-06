import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";

export const PaperTradeInputSchema = z.object({
  side: z.enum(["buy", "sell"]),
  chainId: z.string().min(1),
  tokenAddress: z.string().min(1),
  symbol: z.string().min(1),
  usd: z.number().positive(),
  priceUsd: z.number().positive(),
  timestamp: z.string().datetime().default(() => new Date().toISOString()),
  note: z.string().optional()
});

export type PaperTradeInput = z.input<typeof PaperTradeInputSchema>;

export const PaperTradeSchema = PaperTradeInputSchema.extend({
  id: z.string(),
  quantity: z.number().positive()
});

export type PaperTrade = z.infer<typeof PaperTradeSchema>;

export type PaperResult<T> =
  | { success: true; data: T }
  | {
      success: false;
      error: {
        code: "INVALID_INPUT" | "IO_ERROR" | "UNKNOWN_ERROR";
        message: string;
        recoverable: boolean;
      };
    };

export type PaperPosition = {
  chainId: string;
  tokenAddress: string;
  symbol: string;
  quantity: number;
  costBasisUsd: number;
  realizedPnlUsd: number;
  trades: number;
};

export type PaperStats = {
  totalTrades: number;
  closedTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  realizedPnlUsd: number;
  averageWinUsd: number;
  averageLossUsd: number;
};

export class PaperLedger {
  constructor(private readonly ledgerPath: string) {}

  async recordTrade(input: PaperTradeInput): Promise<PaperResult<PaperTrade>> {
    try {
      const parsed = PaperTradeInputSchema.safeParse(input);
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

      const trade: PaperTrade = {
        ...parsed.data,
        id: crypto.randomUUID(),
        quantity: parsed.data.usd / parsed.data.priceUsd
      };
      await mkdir(dirname(this.ledgerPath), { recursive: true });
      const existing = await this.readTrades();
      await writeFile(this.ledgerPath, [...existing, trade].map((entry) => JSON.stringify(entry)).join("\n") + "\n");

      return { success: true, data: trade };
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

  async getPortfolio(): Promise<PaperResult<{ positions: PaperPosition[]; trades: PaperTrade[] }>> {
    try {
      const trades = await this.readTrades();
      const positions = aggregatePositions(trades);
      return { success: true, data: { positions, trades } };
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

  async getStats(): Promise<PaperResult<PaperStats>> {
    try {
      const trades = await this.readTrades();
      const closed = buildClosedTrades(trades);
      const wins = closed.filter((trade) => trade.pnlUsd > 0);
      const losses = closed.filter((trade) => trade.pnlUsd <= 0);
      const realizedPnlUsd = roundCurrency(closed.reduce((sum, trade) => sum + trade.pnlUsd, 0));

      return {
        success: true,
        data: {
          totalTrades: trades.length,
          closedTrades: closed.length,
          wins: wins.length,
          losses: losses.length,
          winRate: closed.length > 0 ? wins.length / closed.length : 0,
          realizedPnlUsd,
          averageWinUsd: wins.length > 0 ? roundCurrency(wins.reduce((sum, trade) => sum + trade.pnlUsd, 0) / wins.length) : 0,
          averageLossUsd:
            losses.length > 0 ? roundCurrency(losses.reduce((sum, trade) => sum + trade.pnlUsd, 0) / losses.length) : 0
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

  private async readTrades(): Promise<PaperTrade[]> {
    try {
      const content = await readFile(this.ledgerPath, "utf8");
      return content
        .split("\n")
        .filter(Boolean)
        .map((line) => PaperTradeSchema.parse(JSON.parse(line)));
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
      throw error;
    }
  }
}

function aggregatePositions(trades: PaperTrade[]): PaperPosition[] {
  const positions = new Map<string, PaperPosition>();
  for (const trade of trades) {
    const key = `${trade.chainId}:${trade.tokenAddress}`;
    const position =
      positions.get(key) ??
      ({
        chainId: trade.chainId,
        tokenAddress: trade.tokenAddress,
        symbol: trade.symbol,
        quantity: 0,
        costBasisUsd: 0,
        realizedPnlUsd: 0,
        trades: 0
      } satisfies PaperPosition);

    if (trade.side === "buy") {
      position.quantity += trade.quantity;
      position.costBasisUsd += trade.usd;
    } else {
      const averageCost = position.quantity > 0 ? position.costBasisUsd / position.quantity : 0;
      const soldCostBasis = Math.min(position.quantity, trade.quantity) * averageCost;
      position.quantity -= trade.quantity;
      position.costBasisUsd -= soldCostBasis;
      position.realizedPnlUsd += trade.usd - soldCostBasis;
    }
    position.trades += 1;
    positions.set(key, position);
  }

  return [...positions.values()].filter((position) => Math.abs(position.quantity) > 1e-12);
}

function buildClosedTrades(trades: PaperTrade[]) {
  const positions = new Map<string, { quantity: number; costBasisUsd: number }>();
  const closed: Array<{ tradeId: string; pnlUsd: number }> = [];

  for (const trade of trades) {
    const key = `${trade.chainId}:${trade.tokenAddress}`;
    const position = positions.get(key) ?? { quantity: 0, costBasisUsd: 0 };

    if (trade.side === "buy") {
      position.quantity += trade.quantity;
      position.costBasisUsd += trade.usd;
      positions.set(key, position);
      continue;
    }

    const soldQuantity = Math.min(position.quantity, trade.quantity);
    const averageCost = position.quantity > 0 ? position.costBasisUsd / position.quantity : 0;
    const soldCostBasis = soldQuantity * averageCost;
    const pnlUsd = roundCurrency(trade.usd - soldCostBasis);

    position.quantity -= soldQuantity;
    position.costBasisUsd -= soldCostBasis;
    positions.set(key, position);
    closed.push({ tradeId: trade.id, pnlUsd });
  }

  return closed;
}

function roundCurrency(value: number) {
  return Math.round(value * 100) / 100;
}
