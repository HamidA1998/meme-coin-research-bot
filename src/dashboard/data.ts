import { PUBLIC_MAINNET_RPC_URL } from "../config/rpc.js";
import type { AccountTelemetry } from "../live/account.js";
import type { EntryGateResult } from "../live/entryFilter.js";
import type { ExecutionRecord } from "../live/executionLog.js";
import type { ExitPlan } from "../live/exitPolicy.js";
import { createMicroTradingPolicy } from "../live/microPolicy.js";

export type WalletRow = {
  address: string;
  label: string;
  score: number;
  winRate: number;
  closedTrades: number;
  realizedPnlUsd: number;
  averageReturnPct: number;
  maxDrawdownPct: number;
  averageHoldMinutes: number;
  copyEligible: boolean;
  source: string;
  reasons: string[];
};

export type CopyQueueItem = {
  id: string;
  sourceWallet: string;
  token: string;
  tokenAddress: string;
  venue: string;
  detectedAgo: string;
  action: "copy" | "block" | "review";
  solAmount: number;
  confidence: number;
  risk: "low" | "medium" | "high";
  reasons: string[];
  entryGate?: EntryGateResult;
};

export type LaunchEvent = {
  id: string;
  token: string;
  mint: string;
  venue: string;
  ageSeconds: number;
  liquidityUsd: number;
  matchedWallets: number;
  status: "new" | "watch" | "blocked";
};

export type Position = {
  token: string;
  tokenAddress: string;
  venue: string;
  entrySol: number;
  pnlPct: number;
  stopPct: number;
  takeProfitPct: number;
  sourceWallet: string;
  age: string;
  exitPlan?: ExitPlan;
};

export type VenueStatus = {
  venue: string;
  chain: string;
  discovery: string;
  execution: string;
  status: "live" | "watch" | "blocked";
  latencyMs: number;
};

export type AuditEvent = {
  id: string;
  time: string;
  severity: "info" | "warn" | "danger" | "success";
  actor: "risk" | "wallet" | "execution" | "launch" | "system";
  message: string;
};

export type StrategyCheck = {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
};

export type CommandSignal = {
  id: string;
  label: string;
  value: string;
  detail: string;
  tone: "good" | "warn" | "danger" | "info";
};

export type OpportunityStage = {
  id: string;
  label: string;
  count: number;
  detail: string;
  quality: number;
};

export type ExecutionLane = {
  id: string;
  label: string;
  count: number;
  status: "ready" | "review" | "blocked";
  detail: string;
};

export type IntelligenceInsight = {
  id: string;
  title: string;
  detail: string;
  action: string;
  priority: "high" | "medium" | "low";
};

export type Guardrail = {
  id: string;
  label: string;
  status: "active" | "waiting" | "missing";
  detail: string;
};

export type DashboardData = {
  status: {
    copyEnabled: boolean;
    mode: "observe" | "armed";
    apiOnline: boolean;
    walletConfigured: boolean;
    heliusConfigured: boolean;
    killSwitch: boolean;
    lastRefresh: string;
  };
  metrics: {
    accountSolBalance: number | null;
    recentAccountTrades: number;
    tokenHoldingCount: number;
    liveProviderCount: number;
    eligibleWallets: number;
    trackedWallets: number;
    queuedCopies: number;
    totalSignals: number;
    riskDeployedSol: number;
    sessionRiskCapSol: number;
    dailyLossRoomUsd: number;
    dailyLossLimitUsd: number;
  };
  risk: {
    maxSolPerTrade: number;
    plannedSol: number;
    feeReserveSol: number;
    minSolForNewEntry: number;
    availableForEntriesSol: number;
    canOpenNewTrade: boolean;
    dailyDrawdownUsd: number;
    dailyLossLimitUsd: number;
    openPositions: number;
    maxOpenPositions: number;
    minWalletScore: number;
    minClosedTrades: number;
  };
  account: AccountTelemetry;
  wallets: WalletRow[];
  queue: CopyQueueItem[];
  launches: LaunchEvent[];
  positions: Position[];
  executions: ExecutionRecord[];
  equityCurve: typeof equityCurve;
  venues: VenueStatus[];
  audit: AuditEvent[];
  strategyChecks: StrategyCheck[];
  commandSignals: CommandSignal[];
  opportunityStages: OpportunityStage[];
  executionLanes: ExecutionLane[];
  intelligenceInsights: IntelligenceInsight[];
  guardrails: Guardrail[];
};

export const accountTelemetry: AccountTelemetry = {
  rpcUrl: PUBLIC_MAINNET_RPC_URL,
  solBalance: null,
  lamports: null,
  tokenHoldings: [
    { account: "token-acct-1", mint: "6qs...pump", amount: 1284200, amountText: "1284200", decimals: 6 },
    { account: "token-acct-2", mint: "Fa9...pump", amount: 542000, amountText: "542000", decimals: 6 },
    { account: "token-acct-3", mint: "A83...bonk", amount: 219000, amountText: "219000", decimals: 6 }
  ],
  recentTrades: [
    {
      side: "buy",
      symbol: "QUARTZ",
      tokenAddress: "6qs...pump",
      timestamp: "2026-05-11T15:04:17.000Z",
      usdValue: 5.55,
      tokenQuantity: 1284200,
      signature: "preview"
    },
    {
      side: "sell",
      symbol: "SPLASH",
      tokenAddress: "A83...bonk",
      timestamp: "2026-05-11T14:47:02.000Z",
      usdValue: 18.92,
      tokenQuantity: 219000,
      signature: "preview"
    },
    {
      side: "buy",
      symbol: "MINTY",
      tokenAddress: "Bd1...pump",
      timestamp: "2026-05-11T14:21:40.000Z",
      usdValue: 4.2,
      tokenQuantity: 880000,
      signature: "preview"
    }
  ],
  realizedPnlUsd: 9.17,
  providerStatus: [
    { id: "solana-rpc", label: "Solana RPC", status: "waiting", detail: "Set SOLANA_PUBLIC_KEY to load native balance." },
    { id: "token-accounts", label: "SPL token accounts", status: "waiting", detail: "Token balances load after wallet configuration." },
    { id: "helius-history", label: "Helius swap history", status: "missing", detail: "Set HELIUS_API_KEY for parsed wallet trade history." },
    { id: "pumpportal", label: "PumpPortal local tx", status: "live", detail: "Unsigned preview transaction route is wired." },
    { id: "dexscreener", label: "DEX Screener", status: "live", detail: "Launch scan endpoint is wired." }
  ],
  errors: [],
  lastUpdated: new Date().toISOString()
};

export const wallets: WalletRow[] = [
  {
    address: "9pAq...F2Lm",
    label: "Early SOL rotation",
    score: 91,
    winRate: 0.74,
    closedTrades: 58,
    realizedPnlUsd: 18420,
    averageReturnPct: 39.4,
    maxDrawdownPct: 16.2,
    averageHoldMinutes: 96,
    copyEligible: true,
    source: "Helius SWAP history",
    reasons: ["58 closed trades", "74% win rate", "39.4% average return", "16.2% max drawdown"]
  },
  {
    address: "H8tL...Kq91",
    label: "Pump migration sniffer",
    score: 86,
    winRate: 0.68,
    closedTrades: 44,
    realizedPnlUsd: 9700,
    averageReturnPct: 32.1,
    maxDrawdownPct: 19.8,
    averageHoldMinutes: 42,
    copyEligible: true,
    source: "PumpPortal + Helius",
    reasons: ["fast entries", "cuts losers early", "copy size reduced by drawdown"]
  },
  {
    address: "3DxM...aV77",
    label: "Raydium late runner",
    score: 78,
    winRate: 0.61,
    closedTrades: 31,
    realizedPnlUsd: 5205,
    averageReturnPct: 21.7,
    maxDrawdownPct: 24.6,
    averageHoldMinutes: 188,
    copyEligible: true,
    source: "manual watchlist",
    reasons: ["steady realized PnL", "slower entries", "requires liquidity gate"]
  },
  {
    address: "2vQe...Mm03",
    label: "Lucky single wallet",
    score: 45,
    winRate: 1,
    closedTrades: 1,
    realizedPnlUsd: 880,
    averageReturnPct: 210,
    maxDrawdownPct: 0,
    averageHoldMinutes: 14,
    copyEligible: false,
    source: "launch feed",
    reasons: ["blocked: sample size too small", "blocked: copy score below 70"]
  }
];

export const queue: CopyQueueItem[] = [
  {
    id: "q-101",
    sourceWallet: "9pAq...F2Lm",
    token: "QUARTZ",
    tokenAddress: "6qs...pump",
    venue: "Pump.fun",
    detectedAgo: "4s",
    action: "copy",
    solAmount: 0.037,
    confidence: 0.74,
    risk: "medium",
    reasons: ["wallet score 91", "source buy confirmed", "daily loss room available", "sized at 74% of max risk"]
  },
  {
    id: "q-102",
    sourceWallet: "H8tL...Kq91",
    token: "WAVE",
    tokenAddress: "A83...bonk",
    venue: "LetsBonk",
    detectedAgo: "17s",
    action: "review",
    solAmount: 0.022,
    confidence: 0.45,
    risk: "medium",
    reasons: ["pool needs confirmation", "liquidity below preferred range", "wallet still eligible"]
  },
  {
    id: "q-103",
    sourceWallet: "2vQe...Mm03",
    token: "FROTH",
    tokenAddress: "Bd1...pump",
    venue: "Pump.fun",
    detectedAgo: "28s",
    action: "block",
    solAmount: 0,
    confidence: 0.08,
    risk: "high",
    reasons: ["wallet is not copy eligible", "sample size too small", "extreme short-term pump"]
  }
];

export const launches: LaunchEvent[] = [
  { id: "l-1", token: "QUARTZ", mint: "6qs...pump", venue: "Pump.fun", ageSeconds: 12, liquidityUsd: 18200, matchedWallets: 2, status: "watch" },
  { id: "l-2", token: "WAVE", mint: "A83...bonk", venue: "LetsBonk", ageSeconds: 44, liquidityUsd: 32600, matchedWallets: 1, status: "watch" },
  { id: "l-3", token: "STATIC", mint: "91p...ray", venue: "Raydium", ageSeconds: 81, liquidityUsd: 8900, matchedWallets: 0, status: "blocked" },
  { id: "l-4", token: "NOVA", mint: "Fa9...pump", venue: "Pump.fun", ageSeconds: 103, liquidityUsd: 41500, matchedWallets: 3, status: "new" }
];

export const positions: Position[] = [
  { token: "MINTY", tokenAddress: "minty-demo", venue: "Pump.fun", entrySol: 0.028, pnlPct: 18.4, stopPct: -18, takeProfitPct: 65, sourceWallet: "9pAq...F2Lm", age: "6m" },
  { token: "CANDLE", tokenAddress: "candle-demo", venue: "Raydium", entrySol: 0.018, pnlPct: -7.2, stopPct: -15, takeProfitPct: 42, sourceWallet: "3DxM...aV77", age: "22m" },
  { token: "SPLASH", tokenAddress: "splash-demo", venue: "PumpSwap", entrySol: 0.033, pnlPct: 41.9, stopPct: -20, takeProfitPct: 90, sourceWallet: "H8tL...Kq91", age: "37m" }
];

export const equityCurve = [
  { time: "09:00", equity: 1000, drawdown: 0 },
  { time: "10:00", equity: 1044, drawdown: 0 },
  { time: "11:00", equity: 1028, drawdown: -1.5 },
  { time: "12:00", equity: 1085, drawdown: 0 },
  { time: "13:00", equity: 1112, drawdown: 0 },
  { time: "14:00", equity: 1094, drawdown: -1.6 },
  { time: "15:00", equity: 1168, drawdown: 0 }
];

export const venues: VenueStatus[] = [
  {
    venue: "Pump.fun / PumpSwap",
    chain: "Solana",
    discovery: "PumpPortal WebSocket",
    execution: "PumpPortal local tx",
    status: "live",
    latencyMs: 220
  },
  {
    venue: "Raydium LaunchLab / LetsBonk",
    chain: "Solana",
    discovery: "DEX Screener + provider pools",
    execution: "pool auto / launchlab / bonk",
    status: "watch",
    latencyMs: 640
  },
  {
    venue: "Moonshot / Moonit / Meteora",
    chain: "Solana",
    discovery: "watch connector planned",
    execution: "not enabled",
    status: "watch",
    latencyMs: 0
  },
  {
    venue: "Base / Ethereum / BSC",
    chain: "EVM",
    discovery: "DEX Screener research",
    execution: "not enabled",
    status: "blocked",
    latencyMs: 0
  }
];

export const audit: AuditEvent[] = [
  { id: "a-1", time: "15:04:11", severity: "success", actor: "wallet", message: "9pAq...F2Lm promoted above score threshold after 58 closed trades." },
  { id: "a-2", time: "15:04:17", severity: "warn", actor: "risk", message: "WAVE kept in review because pool confirmation is pending." },
  { id: "a-3", time: "15:04:28", severity: "danger", actor: "risk", message: "FROTH blocked: source wallet has one closed trade and token pumped too fast." },
  { id: "a-4", time: "15:05:02", severity: "info", actor: "launch", message: "Launch radar matched NOVA with three tracked accounts; waiting for liquidity floor." },
  { id: "a-5", time: "15:05:31", severity: "success", actor: "execution", message: "Preview build path available; live send still requires CLI acknowledgement." }
];

export const strategyChecks: StrategyCheck[] = [
  { id: "s-1", label: "Wallet sample size", status: "pass", detail: "3 eligible wallets exceed closed-trade floor." },
  { id: "s-2", label: "Daily loss budget", status: "pass", detail: "$12 micro-mode room remains before hard stop." },
  { id: "s-3", label: "Pool verification", status: "warn", detail: "Review trades need pool confirmation before copy." },
  { id: "s-4", label: "Contract risk scanner", status: "warn", detail: "Add RugCheck/GoPlus adapter before increasing size." },
  { id: "s-5", label: "MEV/slippage guard", status: "pass", detail: "Trade sizes capped and slippage limited per signal." }
];

export const commandSignals: CommandSignal[] = [
  { id: "c-1", label: "Desk edge", value: "82", detail: "weighted from wallets, queue, and loss room", tone: "good" },
  { id: "c-2", label: "Execution readiness", value: "Preview", detail: "wallet key missing; send locked", tone: "warn" },
  { id: "c-3", label: "Signal freshness", value: "4s", detail: "latest copyable source trade", tone: "info" },
  { id: "c-4", label: "Avoided risk", value: "2 blocks", detail: "sample-size and pump filters protected entries", tone: "good" }
];

export const opportunityStages: OpportunityStage[] = [
  { id: "o-1", label: "New launches", count: 31, detail: "PumpPortal stream", quality: 38 },
  { id: "o-2", label: "Wallet matched", count: 9, detail: "tracked accounts touched", quality: 61 },
  { id: "o-3", label: "Risk passed", count: 3, detail: "liquidity, wallet, drawdown gates", quality: 78 },
  { id: "o-4", label: "Ready to preview", count: 1, detail: "copy plan sized and waiting", quality: 91 }
];

export const executionLanes: ExecutionLane[] = [
  { id: "e-1", label: "Ready", count: 1, status: "ready", detail: "QUARTZ can build unsigned transaction." },
  { id: "e-2", label: "Review", count: 1, status: "review", detail: "WAVE needs pool and liquidity confirmation." },
  { id: "e-3", label: "Blocked", count: 1, status: "blocked", detail: "FROTH fails wallet sample-size and pump filters." }
];

export const intelligenceInsights: IntelligenceInsight[] = [
  {
    id: "i-1",
    title: "Do not increase size yet",
    detail: "The system has wallet edge, but contract-risk automation is still marked missing.",
    action: "Keep max trade at 0.001 SOL",
    priority: "high"
  },
  {
    id: "i-2",
    title: "Best current source wallet",
    detail: "Early SOL rotation has the strongest score and healthiest drawdown profile.",
    action: "Prioritize its buys in the queue",
    priority: "medium"
  },
  {
    id: "i-3",
    title: "Blocked trades are useful alpha",
    detail: "Two avoided trades show the model is filtering hype instead of chasing every launch.",
    action: "Keep block reasons visible",
    priority: "low"
  }
];

export const guardrails: Guardrail[] = [
  { id: "g-1", label: "Local signing only", status: "active", detail: "Private keys never leave the machine." },
  { id: "g-2", label: "Hard max SOL", status: "active", detail: "Trade size capped before transaction build." },
  { id: "g-3", label: "Daily stop", status: "active", detail: "New entries stop when loss budget is breached." },
  { id: "g-4", label: "Contract scanner", status: "missing", detail: "Add RugCheck/GoPlus adapter before scaling." },
  { id: "g-5", label: "Source wallet webhooks", status: "waiting", detail: "Helius key unlocks live tracked-wallet monitoring." }
];

export function createDashboardData(overrides: Partial<DashboardData["status"]> = {}): DashboardData {
  const policy = createMicroTradingPolicy(envForDashboard(), accountTelemetry.solBalance);
  const eligibleWallets = wallets.filter((wallet) => wallet.copyEligible).length;
  const microQueue = scaleQueueForPolicy(queue, policy.maxSolPerTrade);
  const queuedCopies = microQueue.filter((item) => item.action === "copy").length;
  const riskDeployedSol = positions.reduce((sum, position) => sum + position.entrySol, 0);
  const liveProviderCount = accountTelemetry.providerStatus.filter((provider) => provider.status === "live").length;
  const status = {
    copyEnabled: false,
    mode: "observe" as const,
    apiOnline: true,
    walletConfigured: Boolean(typeof process !== "undefined" && (process.env.SOLANA_PUBLIC_KEY || process.env.SOLANA_KEYPAIR_PATH || process.env.SOLANA_PRIVATE_KEY)),
    heliusConfigured: Boolean(typeof process !== "undefined" && process.env.HELIUS_API_KEY),
    killSwitch: false,
    lastRefresh: new Date().toISOString(),
    ...overrides
  };

  return {
    status: {
      ...status,
      mode: status.copyEnabled ? "armed" : "observe"
    },
    metrics: {
      accountSolBalance: accountTelemetry.solBalance,
      recentAccountTrades: accountTelemetry.recentTrades.length,
      tokenHoldingCount: accountTelemetry.tokenHoldings.length,
      liveProviderCount,
      eligibleWallets,
      trackedWallets: wallets.length,
      queuedCopies,
      totalSignals: queue.length,
      riskDeployedSol,
      sessionRiskCapSol: policy.sessionRiskCapSol,
      dailyLossRoomUsd: 12,
      dailyLossLimitUsd: 12
    },
    risk: {
      maxSolPerTrade: policy.maxSolPerTrade,
      plannedSol: policy.plannedSol,
      feeReserveSol: policy.feeReserveSol,
      minSolForNewEntry: policy.minSolForNewEntry,
      availableForEntriesSol: policy.availableForEntriesSol,
      canOpenNewTrade: policy.canOpenNewTrade,
      dailyDrawdownUsd: 0,
      dailyLossLimitUsd: 12,
      openPositions: positions.length,
      maxOpenPositions: 4,
      minWalletScore: 70,
      minClosedTrades: 5
    },
    account: accountTelemetry,
    wallets,
    queue: microQueue,
    launches,
    positions,
    executions: [],
    equityCurve,
    venues,
    audit,
    strategyChecks,
    commandSignals,
    opportunityStages,
    executionLanes,
    intelligenceInsights,
    guardrails
  };
}

function scaleQueueForPolicy(items: CopyQueueItem[], maxSolPerTrade: number): CopyQueueItem[] {
  return items.map((item) => {
    if (item.action !== "copy" || item.solAmount <= 0) return item;
    const microAmount = Math.min(item.solAmount, maxSolPerTrade);
    return {
      ...item,
      solAmount: microAmount,
      risk: "low",
      reasons: item.reasons.map((reason) => (reason.includes("sized at") ? `micro sized at ${microAmount.toFixed(3)} SOL max` : reason))
    };
  });
}

function envForDashboard(): NodeJS.ProcessEnv {
  return typeof process !== "undefined" ? process.env : {};
}
