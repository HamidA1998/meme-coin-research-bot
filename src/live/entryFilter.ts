import type { CopyQueueItem } from "../dashboard/data.js";
import type { DexPair, RiskFlag, TokenScoreOutput } from "../scoring/spec.js";
import { TokenScoreHandler } from "../scoring/handler.js";
import type { MarketDataClient } from "../scan/spec.js";

export type EntryGateStatus = "pass" | "review" | "block";

export type EntryGateCheck = {
  id: string;
  label: string;
  status: EntryGateStatus;
  detail: string;
};

export type EntryGateResult = {
  status: EntryGateStatus;
  score: number;
  checks: EntryGateCheck[];
  reasons: string[];
  recommendedSlippagePercent: number;
  recommendedPriorityFeeSol: number;
  market?: {
    symbol: string;
    pairAddress: string;
    pairUrl?: string;
    dexId?: string;
    priceUsd: number | null;
    liquidityUsd: number;
    ageMinutes: number | null;
    score: number;
    stance: TokenScoreOutput["stance"];
    riskFlags: RiskFlag[];
  };
};

type EntryGateOptions = {
  marketData: MarketDataClient;
  minMarketScore?: number;
  maxFreshAgeSeconds?: number;
  staleBlockSeconds?: number;
  minLiquidityUsd?: number;
  priorityFeeSol?: number;
};

export class EntryGateEvaluator {
  private readonly scorer = new TokenScoreHandler();
  private readonly minMarketScore: number;
  private readonly maxFreshAgeSeconds: number;
  private readonly staleBlockSeconds: number;
  private readonly minLiquidityUsd: number;
  private readonly priorityFeeSol: number;

  constructor(private readonly options: EntryGateOptions) {
    this.minMarketScore = options.minMarketScore ?? 42;
    this.maxFreshAgeSeconds = options.maxFreshAgeSeconds ?? 120;
    this.staleBlockSeconds = options.staleBlockSeconds ?? 600;
    this.minLiquidityUsd = options.minLiquidityUsd ?? 8_000;
    this.priorityFeeSol = options.priorityFeeSol ?? 0.00001;
  }

  async evaluate(item: CopyQueueItem): Promise<EntryGateResult> {
    const checks: EntryGateCheck[] = [];
    const ageSeconds = parseAgeSeconds(item.detectedAgo);
    const walletScore = scoreFromQueue(item);

    checks.push(freshnessCheck(ageSeconds, this.maxFreshAgeSeconds, this.staleBlockSeconds));
    checks.push(walletCheck(walletScore));
    checks.push(sizeCheck(item));

    let score = baseScore(checks, walletScore);
    let market: EntryGateResult["market"];

    try {
      const pairs = await this.options.marketData.fetchPairsByTokenAddresses("solana", [item.tokenAddress]);
      const bestPair = chooseBestPair(pairs, item.tokenAddress);
      if (!bestPair) {
        checks.push({
          id: "market-data",
          label: "Market data",
          status: item.tokenAddress.endsWith("pump") && ageSeconds <= this.maxFreshAgeSeconds ? "review" : "block",
          detail: item.tokenAddress.endsWith("pump")
            ? "DEX Screener has not surfaced the pool yet; preview only until depth is visible."
            : "No Solana DEX pair found for this token address."
        });
      } else {
        const scored = await this.scorer.execute({ pair: bestPair });
        if (scored.success) {
          const highRiskFlags = scored.data.riskFlags.filter((flag) => flag.severity === "high");
          market = marketFromScore(scored.data, bestPair);
          checks.push({
            id: "liquidity",
            label: "Liquidity",
            status: scored.data.liquidityUsd >= this.minLiquidityUsd ? "pass" : "review",
            detail: `$${Math.round(scored.data.liquidityUsd).toLocaleString()} liquidity`
          });
          checks.push({
            id: "market-score",
            label: "Market score",
            status: highRiskFlags.length > 0 ? "block" : scored.data.score >= this.minMarketScore ? "pass" : "review",
            detail: `${scored.data.score}/100 ${scored.data.stance}${highRiskFlags[0] ? `; ${highRiskFlags[0].message}` : ""}`
          });
          score = Math.round((score + scored.data.score) / 2);
        } else {
          checks.push({
            id: "market-score",
            label: "Market score",
            status: "review",
            detail: scored.error.message
          });
        }
      }
    } catch (error) {
      checks.push({
        id: "market-data",
        label: "Market data",
        status: "review",
        detail: error instanceof Error ? error.message : String(error)
      });
    }

    const status = finalStatus(checks);
    return {
      status,
      score: status === "block" ? Math.min(score, 49) : status === "review" ? Math.min(score, 72) : score,
      checks,
      reasons: checks.map((check) => `${check.label}: ${check.detail}`),
      recommendedSlippagePercent: recommendedSlippage(status, market),
      recommendedPriorityFeeSol: this.priorityFeeSol,
      market
    };
  }
}

export async function applyEntryGates(input: {
  queue: CopyQueueItem[];
  marketData: MarketDataClient;
  priorityFeeSol?: number;
}): Promise<CopyQueueItem[]> {
  const evaluator = new EntryGateEvaluator({
    marketData: input.marketData,
    priorityFeeSol: input.priorityFeeSol
  });

  return Promise.all(
    input.queue.map(async (item) => {
      if (item.action !== "copy") return item;
      const entryGate = await evaluator.evaluate(item);
      const action = entryGate.status === "pass" ? "copy" : entryGate.status;
      return {
        ...item,
        action,
        risk: entryGate.status === "block" ? "high" : entryGate.status === "review" ? "medium" : item.risk,
        confidence: Math.min(item.confidence, entryGate.score / 100),
        entryGate,
        reasons: [...item.reasons, ...entryGate.reasons.slice(0, 3)]
      } satisfies CopyQueueItem;
    })
  );
}

function freshnessCheck(ageSeconds: number, maxFreshAgeSeconds: number, staleBlockSeconds: number): EntryGateCheck {
  if (!Number.isFinite(ageSeconds)) {
    return { id: "freshness", label: "Freshness", status: "review", detail: "Signal age could not be parsed." };
  }
  if (ageSeconds > staleBlockSeconds) {
    return { id: "freshness", label: "Freshness", status: "block", detail: `${ageSeconds}s old; too stale for meme-copy entry.` };
  }
  if (ageSeconds > maxFreshAgeSeconds) {
    return { id: "freshness", label: "Freshness", status: "review", detail: `${ageSeconds}s old; preview only unless it refreshes.` };
  }
  return { id: "freshness", label: "Freshness", status: "pass", detail: `${ageSeconds}s old` };
}

function walletCheck(score: number): EntryGateCheck {
  if (score < 70) return { id: "wallet-score", label: "Wallet score", status: "block", detail: `${score}/100 below live threshold.` };
  if (score < 78) return { id: "wallet-score", label: "Wallet score", status: "review", detail: `${score}/100 is eligible but not strong.` };
  return { id: "wallet-score", label: "Wallet score", status: "pass", detail: `${score}/100` };
}

function sizeCheck(item: CopyQueueItem): EntryGateCheck {
  if (item.solAmount <= 0) return { id: "size", label: "Size", status: "block", detail: "No executable SOL amount." };
  if (item.solAmount > 0.001) return { id: "size", label: "Size", status: "review", detail: `${item.solAmount} SOL exceeds current micro target.` };
  return { id: "size", label: "Size", status: "pass", detail: `${item.solAmount.toFixed(3)} SOL micro cap` };
}

function finalStatus(checks: EntryGateCheck[]): EntryGateStatus {
  if (checks.some((check) => check.status === "block")) return "block";
  if (checks.some((check) => check.status === "review")) return "review";
  return "pass";
}

function baseScore(checks: EntryGateCheck[], walletScore: number) {
  const passCount = checks.filter((check) => check.status === "pass").length;
  const reviewCount = checks.filter((check) => check.status === "review").length;
  const blockCount = checks.filter((check) => check.status === "block").length;
  return Math.round(Math.max(0, Math.min(100, walletScore * 0.65 + passCount * 10 - reviewCount * 8 - blockCount * 30)));
}

function parseAgeSeconds(value: string) {
  if (value === "now") return 0;
  const match = value.match(/(\d+)\s*([smhd])/i);
  if (!match) return Number.POSITIVE_INFINITY;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (unit === "s") return amount;
  if (unit === "m") return amount * 60;
  if (unit === "h") return amount * 3600;
  return amount * 86400;
}

function scoreFromQueue(item: CopyQueueItem) {
  const text = item.reasons.join(" ");
  const match = text.match(/wallet score\s+(\d+)/i);
  if (match) return Number(match[1]);
  return Math.round(item.confidence * 100);
}

function chooseBestPair(pairs: DexPair[], tokenAddress: string) {
  return pairs
    .filter((pair) => pair.baseToken.address.toLowerCase() === tokenAddress.toLowerCase())
    .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
}

function marketFromScore(score: TokenScoreOutput, pair: DexPair): EntryGateResult["market"] {
  return {
    symbol: score.token.symbol,
    pairAddress: score.pairAddress,
    pairUrl: score.pairUrl,
    dexId: pair.dexId,
    priceUsd: score.priceUsd,
    liquidityUsd: score.liquidityUsd,
    ageMinutes: score.ageMinutes,
    score: score.score,
    stance: score.stance,
    riskFlags: score.riskFlags
  };
}

function recommendedSlippage(status: EntryGateStatus, market: EntryGateResult["market"]) {
  if (status !== "pass") return 0;
  if (!market) return 5;
  if (market.liquidityUsd >= 50_000 && market.score >= 70) return 5;
  return 4;
}
