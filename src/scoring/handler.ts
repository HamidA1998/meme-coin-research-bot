import {
  DexPair,
  RiskFlag,
  ScoreComponentSchema,
  TokenScoreInput,
  TokenScoreInputSchema,
  TokenScoreOutput,
  TokenScoreResult,
  TokenScoreSpec
} from "./spec.js";

const SUPPORTED_RESEARCH_CHAINS = new Set([
  "solana",
  "ethereum",
  "base",
  "bsc",
  "arbitrum",
  "polygon",
  "avalanche"
]);

export class TokenScoreHandler implements TokenScoreSpec {
  async execute(input: TokenScoreInput): Promise<TokenScoreResult> {
    try {
      const parsed = TokenScoreInputSchema.safeParse(input);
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

      return {
        success: true,
        data: scorePair(parsed.data.pair, parsed.data.nowMs)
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
}

function scorePair(pair: DexPair, nowMs: number): TokenScoreOutput {
  const riskFlags = buildRiskFlags(pair, nowMs);
  const liquidityUsd = pair.liquidity?.usd ?? 0;
  const marketCapUsd = pair.marketCap ?? null;
  const fdvUsd = pair.fdv ?? null;
  const priceUsd = parseUsd(pair.priceUsd);
  const ageMinutes = getAgeMinutes(pair, nowMs);
  const components = [
    liquidityComponent(liquidityUsd),
    demandComponent(pair),
    momentumComponent(pair),
    volumeDepthComponent(pair, liquidityUsd),
    ageComponent(ageMinutes),
    socialComponent(pair),
    valuationComponent(marketCapUsd ?? fdvUsd),
    boostComponent(pair)
  ];

  const rawScore = components.reduce((sum, component) => sum + component.points, 0);
  const cappedScore = applyRiskCaps(rawScore, riskFlags);
  const score = Math.round(clamp(cappedScore, 0, 100));
  const grade = score >= 82 ? "A" : score >= 70 ? "B" : score >= 58 ? "C" : score >= 42 ? "D" : "F";

  return {
    token: pair.baseToken,
    chainId: pair.chainId,
    pairAddress: pair.pairAddress,
    pairUrl: pair.url,
    priceUsd,
    liquidityUsd,
    marketCapUsd,
    fdvUsd,
    ageMinutes,
    score,
    grade,
    stance: chooseStance(score, riskFlags),
    components: components.map((component) => ScoreComponentSchema.parse(component)),
    riskFlags,
    reasons: buildReasons(pair, components, riskFlags),
    researchChecklist: [
      "Open the chart and inspect liquidity trend, holder concentration, and recent candles manually.",
      "Verify contract permissions, mint/freeze authority, tax settings, and honeypot risk in a chain-specific scanner.",
      "Confirm website and social links are official; avoid links surfaced only by paid boosts or ads.",
      "Paper trade first, then size any real trade so a full loss would not damage the account."
    ]
  };
}

function liquidityComponent(liquidityUsd: number) {
  const points =
    liquidityUsd >= 250_000
      ? 20
      : liquidityUsd >= 100_000
        ? 18
        : liquidityUsd >= 50_000
          ? 15
          : liquidityUsd >= 20_000
            ? 10
            : liquidityUsd >= 10_000
              ? 6
              : 1;

  return {
    name: "liquidity",
    points,
    maxPoints: 20,
    reason: `$${formatNumber(liquidityUsd)} liquidity`
  };
}

function demandComponent(pair: DexPair) {
  const h1 = pair.txns?.h1 ?? { buys: 0, sells: 0 };
  const total = h1.buys + h1.sells;
  const buyRatio = total > 0 ? h1.buys / total : 0;
  const activityPoints = clamp((total / 240) * 10, 0, 10);
  const ratioPoints = clamp(((buyRatio - 0.42) / 0.22) * 12, 0, 12);

  return {
    name: "demand",
    points: round(activityPoints + ratioPoints),
    maxPoints: 22,
    reason: `${h1.buys}/${h1.sells} h1 buys/sells`
  };
}

function momentumComponent(pair: DexPair) {
  const m5 = pair.priceChange?.m5 ?? 0;
  const h1 = pair.priceChange?.h1 ?? 0;
  const h6 = pair.priceChange?.h6 ?? 0;
  const smoothMomentum = clamp((h1 / 35) * 8, -4, 8) + clamp((h6 / 90) * 8, -5, 8);
  const pumpPenalty = m5 > 55 || h1 > 140 ? 8 : m5 > 35 || h1 > 90 ? 4 : 0;

  return {
    name: "momentum",
    points: round(clamp(smoothMomentum - pumpPenalty + 4, 0, 16)),
    maxPoints: 16,
    reason: `${formatPercent(m5)} m5, ${formatPercent(h1)} h1, ${formatPercent(h6)} h6`
  };
}

function volumeDepthComponent(pair: DexPair, liquidityUsd: number) {
  const h24Volume = pair.volume?.h24 ?? 0;
  const ratio = liquidityUsd > 0 ? h24Volume / liquidityUsd : 0;
  let points = 0;
  if (ratio >= 0.5 && ratio <= 12) points = 10;
  else if (ratio > 12 && ratio <= 24) points = 6;
  else if (ratio > 0.2) points = 5;

  return {
    name: "volume_depth",
    points,
    maxPoints: 10,
    reason: `${round(ratio, 2)}x 24h volume/liquidity`
  };
}

function ageComponent(ageMinutes: number | null) {
  let points = 0;
  if (ageMinutes === null) points = 2;
  else if (ageMinutes >= 60 * 2 && ageMinutes <= 60 * 72) points = 10;
  else if (ageMinutes >= 30 && ageMinutes < 60 * 2) points = 6;
  else if (ageMinutes > 60 * 72 && ageMinutes <= 60 * 24 * 30) points = 7;
  else if (ageMinutes > 60 * 24 * 30) points = 4;

  return {
    name: "age",
    points,
    maxPoints: 10,
    reason: ageMinutes === null ? "unknown pair age" : `${round(ageMinutes / 60, 1)}h old`
  };
}

function socialComponent(pair: DexPair) {
  const websiteCount = pair.info?.websites?.length ?? 0;
  const socialCount = pair.info?.socials?.length ?? 0;
  const points = Math.min(8, websiteCount * 3 + socialCount * 3);

  return {
    name: "social_verification",
    points,
    maxPoints: 8,
    reason: `${websiteCount} website(s), ${socialCount} social(s)`
  };
}

function valuationComponent(valuationUsd: number | null) {
  let points = 0;
  if (valuationUsd === null) points = 2;
  else if (valuationUsd >= 250_000 && valuationUsd <= 25_000_000) points = 9;
  else if (valuationUsd >= 50_000 && valuationUsd < 250_000) points = 5;
  else if (valuationUsd > 25_000_000 && valuationUsd <= 100_000_000) points = 5;
  else points = 2;

  return {
    name: "valuation",
    points,
    maxPoints: 9,
    reason: valuationUsd === null ? "unknown valuation" : `$${formatNumber(valuationUsd)} valuation`
  };
}

function boostComponent(pair: DexPair) {
  const activeBoosts = pair.boosts?.active ?? 0;
  const points = activeBoosts > 0 ? 5 : 2;

  return {
    name: "visibility",
    points,
    maxPoints: 5,
    reason: activeBoosts > 0 ? `${activeBoosts} active boost(s)` : "no active boost"
  };
}

function buildRiskFlags(pair: DexPair, nowMs: number): RiskFlag[] {
  const flags: RiskFlag[] = [];
  const liquidityUsd = pair.liquidity?.usd ?? 0;
  const h1 = pair.txns?.h1 ?? { buys: 0, sells: 0 };
  const m5Change = pair.priceChange?.m5 ?? 0;
  const h1Change = pair.priceChange?.h1 ?? 0;
  const h6Change = pair.priceChange?.h6 ?? 0;
  const h24Volume = pair.volume?.h24 ?? 0;
  const ageMinutes = getAgeMinutes(pair, nowMs);
  const volumeLiquidityRatio = liquidityUsd > 0 ? h24Volume / liquidityUsd : 0;

  if (!SUPPORTED_RESEARCH_CHAINS.has(pair.chainId)) {
    flags.push({
      code: "CHAIN_RESEARCH_LIMITED",
      severity: "medium",
      message: `Scanner has limited assumptions for ${pair.chainId}; verify chain-specific risks manually.`
    });
  }

  if (parseUsd(pair.priceUsd) === null) {
    flags.push({
      code: "MISSING_USD_PRICE",
      severity: "high",
      message: "DEX Screener did not provide a usable USD price."
    });
  }

  if (liquidityUsd < 10_000) {
    flags.push({
      code: "LIQUIDITY_TOO_LOW",
      severity: "high",
      message: "Liquidity is thin enough that slippage, exits, and manipulation risk are severe."
    });
  } else if (liquidityUsd < 25_000) {
    flags.push({
      code: "LOW_LIQUIDITY",
      severity: "medium",
      message: "Liquidity is below the scanner's preferred minimum."
    });
  }

  if (ageMinutes !== null && ageMinutes < 30) {
    flags.push({
      code: "PAIR_TOO_NEW",
      severity: "high",
      message: "Pair is less than 30 minutes old; early candles are easy to manipulate."
    });
  }

  if (h1.sells > h1.buys * 1.35 && h1.sells >= 12) {
    flags.push({
      code: "SELL_PRESSURE",
      severity: "high",
      message: "Recent sell count is materially higher than buy count."
    });
  }

  if (m5Change > 60 || h1Change > 150) {
    flags.push({
      code: "EXTREME_SHORT_TERM_PUMP",
      severity: "high",
      message: "Short-term price move is extreme; late entries can be exit liquidity."
    });
  }

  if (h6Change < -35) {
    flags.push({
      code: "BROKEN_MOMENTUM",
      severity: "medium",
      message: "Six-hour momentum is deeply negative."
    });
  }

  if ((pair.info?.websites?.length ?? 0) === 0 && (pair.info?.socials?.length ?? 0) === 0) {
    flags.push({
      code: "NO_PUBLIC_IDENTITY",
      severity: "medium",
      message: "No website or social metadata is available from the pair."
    });
  }

  if (volumeLiquidityRatio > 24) {
    flags.push({
      code: "EXCESSIVE_CHURN",
      severity: "medium",
      message: "24h volume is unusually high versus liquidity; check for wash trading or unstable depth."
    });
  }

  if ((pair.boosts?.active ?? 0) >= 3) {
    flags.push({
      code: "HEAVILY_BOOSTED",
      severity: "low",
      message: "Multiple active boosts can indicate paid attention rather than organic demand."
    });
  }

  return flags;
}

function buildReasons(pair: DexPair, components: Array<{ name: string; points: number; reason: string }>, flags: RiskFlag[]) {
  const sorted = [...components].sort((a, b) => b.points - a.points).slice(0, 4);
  const reasons = sorted.map((component) => `${component.name}: ${component.reason}`);
  const highRisk = flags.find((flag) => flag.severity === "high");
  if (highRisk) reasons.unshift(`high risk: ${highRisk.message}`);
  if ((pair.boosts?.active ?? 0) > 0) reasons.push("boosts are treated as visibility, not proof of quality");
  return reasons;
}

function applyRiskCaps(rawScore: number, riskFlags: RiskFlag[]) {
  const high = riskFlags.filter((flag) => flag.severity === "high").length;
  const medium = riskFlags.filter((flag) => flag.severity === "medium").length;
  if (high >= 2) return Math.min(rawScore, 49);
  if (high === 1) return Math.min(rawScore, 68);
  if (medium >= 3) return Math.min(rawScore, 72);
  return rawScore;
}

function chooseStance(score: number, riskFlags: RiskFlag[]) {
  const highRisk = riskFlags.some((flag) => flag.severity === "high");
  if (score < 42 || highRisk) return highRisk && score >= 42 ? "avoid" : "reject";
  if (score >= 76) return "watchlist";
  return "paper_watch";
}

function getAgeMinutes(pair: DexPair, nowMs: number) {
  if (!pair.pairCreatedAt) return null;
  return Math.max(0, (nowMs - pair.pairCreatedAt) / 60_000);
}

function parseUsd(value: string | null | undefined) {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function round(value: number, decimals = 0) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
}

function formatPercent(value: number) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${round(value, 1)}%`;
}
