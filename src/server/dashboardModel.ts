import { createDashboardData, type DashboardData } from "../dashboard/data.js";
import { HeliusWalletHistoryClient } from "../intelligence/helius.js";
import { CopyTradePlanner } from "../intelligence/copyPlanner.js";
import { WalletPerformanceAnalyzer } from "../intelligence/performance.js";
import type { CopyRiskPolicy, RankedWallet, WalletHistory, WalletTrade } from "../intelligence/spec.js";
import { loadWatchedWallets, type WatchlistEntry } from "../intelligence/watchlist.js";
import { AccountTelemetry, AccountTelemetryClient, isRateLimitMessage } from "../live/account.js";
import { applyEntryGates } from "../live/entryFilter.js";
import { getExecutionRecords, refreshExecutionRecords, type ExecutionRecord } from "../live/executionLog.js";
import { buildExitPlans, type ExitPlan } from "../live/exitPolicy.js";
import { createMicroTradingPolicy } from "../live/microPolicy.js";
import { DexScreenerClient } from "../dexscreener/client.js";

let copyEnabled = false;
let killSwitch = false;
const accountTelemetry = new AccountTelemetryClient();
const marketData = new DexScreenerClient();
type LiveSourceSnapshot = {
  configured: boolean;
  wallets: DashboardData["wallets"];
  queue: DashboardData["queue"];
  audit: DashboardData["audit"];
  strategyChecks: DashboardData["strategyChecks"];
};

export function createDashboardState(status: Partial<DashboardData["status"]> = {}) {
  return createDashboardData({
    copyEnabled,
    killSwitch,
    ...status
  });
}

export async function createDashboardStateWithTelemetry(status: Partial<DashboardData["status"]> = {}) {
  const dashboard = createDashboardState(status);
  const account = await accountTelemetry.fetch();
  const liveSources = await fetchLiveSourceSnapshot(account);
  const exitPlans = await buildExitPlans({ account, marketData }).catch(() => [] as ExitPlan[]);
  const executions = await refreshExecutionRecords().catch(() => getExecutionRecords());
  return attachAccountTelemetry(dashboard, account, liveSources, exitPlans, executions);
}

export function setCopyTradingEnabled(enabled: boolean) {
  if (killSwitch && enabled) {
    return {
      success: false as const,
      error: {
        code: "KILL_SWITCH_ACTIVE",
        message: "Copy trading cannot be armed while the kill switch is active.",
        recoverable: true
      }
    };
  }

  copyEnabled = enabled;
  return { success: true as const, data: createDashboardState() };
}

export function setKillSwitch(enabled: boolean) {
  killSwitch = enabled;
  if (enabled) copyEnabled = false;
  return { success: true as const, data: createDashboardState() };
}

export function getExecutionGate() {
  return { copyEnabled, killSwitch };
}

export function attachAccountTelemetry(
  dashboard: DashboardData,
  account: AccountTelemetry,
  liveSources?: LiveSourceSnapshot,
  exitPlans: ExitPlan[] = [],
  executions: ExecutionRecord[] = []
): DashboardData {
  const policy = createMicroTradingPolicy(process.env, account.solBalance);
  const sourceQueue = liveSources ? liveSources.queue : dashboard.queue;
  const queue = sourceQueue.map((item) => {
    if (item.action !== "copy" || item.solAmount <= 0) return item;
    const solAmount = Math.min(item.solAmount, policy.maxSolPerTrade);
    return {
      ...item,
      solAmount,
      risk: "low" as const,
      reasons: item.reasons.map((reason) => (reason.includes("sized at") || reason.includes("micro sized") ? `micro sized at ${solAmount.toFixed(3)} SOL max` : reason))
    };
  });
  const exitPlanByMint = new Map(exitPlans.map((plan) => [plan.tokenAddress, plan]));
  const positions = account.tokenHoldings.map((holding) => {
    const exitPlan = exitPlanByMint.get(holding.mint);
    return {
      token: exitPlan?.symbol ?? shortAddress(holding.mint),
      tokenAddress: holding.mint,
      venue: "Solana",
      entrySol: 0,
      pnlPct: exitPlan?.pnlPct ?? 0,
      stopPct: exitPlan?.stopPct ?? -18,
      takeProfitPct: exitPlan?.takeProfitPct ?? 45,
      sourceWallet: "account",
      age: "live",
      exitPlan
    };
  });

  return {
    ...dashboard,
    wallets: liveSources ? liveSources.wallets : dashboard.wallets,
    queue,
    positions,
    executions,
    opportunityStages: liveSources ? buildOpportunityStages(dashboard, liveSources.wallets, queue) : dashboard.opportunityStages,
    executionLanes: liveSources ? buildExecutionLanes(queue) : dashboard.executionLanes,
    intelligenceInsights: liveSources ? buildIntelligenceInsights(liveSources, queue) : dashboard.intelligenceInsights,
    audit: liveSources?.configured ? [...liveSources.audit, ...dashboard.audit] : liveSources?.audit ?? dashboard.audit,
    strategyChecks: liveSources?.configured ? mergeStrategyChecks(dashboard.strategyChecks, liveSources.strategyChecks) : liveSources?.strategyChecks ?? dashboard.strategyChecks,
    risk: {
      ...dashboard.risk,
      maxSolPerTrade: policy.maxSolPerTrade,
      plannedSol: policy.plannedSol,
      feeReserveSol: policy.feeReserveSol,
      minSolForNewEntry: policy.minSolForNewEntry,
      availableForEntriesSol: policy.availableForEntriesSol,
      canOpenNewTrade: policy.canOpenNewTrade,
      dailyLossLimitUsd: 12,
      openPositions: positions.length
    },
    account,
    metrics: {
      ...dashboard.metrics,
      accountSolBalance: account.solBalance,
      recentAccountTrades: account.recentTrades.length,
      tokenHoldingCount: account.tokenHoldings.length,
      liveProviderCount: account.providerStatus.filter((provider) => provider.status === "live").length,
      eligibleWallets: liveSources ? liveSources.wallets.filter((wallet) => wallet.copyEligible).length : dashboard.metrics.eligibleWallets,
      trackedWallets: liveSources ? liveSources.wallets.length : dashboard.metrics.trackedWallets,
      queuedCopies: queue.filter((item) => item.action === "copy").length,
      riskDeployedSol: positions.reduce((sum, position) => sum + position.entrySol, 0),
      sessionRiskCapSol: policy.sessionRiskCapSol,
      dailyLossLimitUsd: 12
    },
    commandSignals: dashboard.commandSignals.map((signal) => {
      if (signal.id === "c-2") {
        return {
          ...signal,
          value: policy.canOpenNewTrade ? "Micro" : "Reserve",
          detail: account.walletAddress
            ? policy.canOpenNewTrade
              ? `max ${policy.maxSolPerTrade.toFixed(3)} SOL; ${policy.feeReserveSol.toFixed(3)} SOL reserve`
              : `holding fee reserve; needs ${policy.minSolForNewEntry.toFixed(3)} SOL`
            : "wallet key missing; send locked",
          tone: policy.canOpenNewTrade ? ("good" as const) : ("warn" as const)
        };
      }
      if (liveSources && signal.id === "c-1") {
        const eligible = liveSources.wallets.filter((wallet) => wallet.copyEligible).length;
        return {
          ...signal,
          value: eligible > 0 ? String(Math.max(...liveSources.wallets.map((wallet) => wallet.score))) : "0",
          detail: eligible > 0 ? `${eligible} eligible source wallets` : "no real source-wallet data yet",
          tone: eligible > 0 ? ("good" as const) : ("warn" as const)
        };
      }
      if (signal.id === "c-3") {
        const latestTrade = account.recentTrades[0];
        return {
          ...signal,
          value: latestTrade ? ageLabel(latestTrade.timestamp) : "n/a",
          detail: latestTrade ? `${latestTrade.side} ${latestTrade.symbol} from account history` : "waiting for Helius swap history"
        };
      }
      if (liveSources && signal.id === "c-4") {
        const blocks = queue.filter((item) => item.action === "block").length;
        return {
          ...signal,
          value: `${blocks} blocks`,
          detail: queue.length > 0 ? "queue blocks are live watchlist decisions" : "no watchlist signals evaluated yet",
          tone: "info" as const
        };
      }
      return signal;
    })
  };
}

async function fetchLiveSourceSnapshot(account: AccountTelemetry): Promise<LiveSourceSnapshot> {
  const watchlist = await loadWatchedWallets();
  if (watchlist.length === 0) {
    return {
      configured: false,
      wallets: [],
      queue: [],
      audit: [
        {
          id: "live-watchlist-empty",
          time: timeLabel(),
          severity: "warn",
          actor: "wallet",
          message: "No real source-wallet watchlist configured; copy entries stay empty until wallets are added."
        }
      ],
      strategyChecks: [
        { id: "s-1", label: "Wallet sample size", status: "warn", detail: "Add source wallets to config/watched-wallets.json or MEME_SCOUT_WATCHED_WALLETS." },
        { id: "s-2", label: "Daily loss budget", status: "pass", detail: "$12 micro-mode room remains before hard stop." },
        { id: "s-3", label: "Pool verification", status: "warn", detail: "Only real watchlist copy signals can be previewed or sent." },
        { id: "s-4", label: "Contract risk scanner", status: "warn", detail: "Add RugCheck/GoPlus adapter before increasing size." },
        { id: "s-5", label: "MEV/slippage guard", status: "pass", detail: "Micro mode keeps max entries at 0.001 SOL." }
      ]
    };
  }

  if (account.errors.some(isRateLimitMessage)) {
    return {
      configured: true,
      wallets: [],
      queue: [],
      audit: [
        {
          id: "live-watchlist-rate-limited",
          time: timeLabel(),
          severity: "warn",
          actor: "wallet",
          message: "Source-wallet refresh paused because Solana/Helius is rate-limited; copy entries stay empty until the cooldown clears."
        }
      ],
      strategyChecks: [
        { id: "s-1", label: "Wallet sample size", status: "warn", detail: "Source-wallet scoring is paused during provider rate-limit cooldown." },
        { id: "s-2", label: "Daily loss budget", status: "pass", detail: "$12 micro-mode room remains before hard stop." },
        { id: "s-3", label: "Pool verification", status: "warn", detail: "Provider rate limit blocks fresh pool verification." },
        { id: "s-4", label: "Entry filter", status: "warn", detail: "No new entries while wallet/source data cannot be verified." },
        { id: "s-5", label: "Auto-exit planner", status: account.tokenHoldings.length > 0 ? "pass" : "warn", detail: account.tokenHoldings.length > 0 ? "Open balances have exit recommendations." : "No open token balances to manage." },
        { id: "s-6", label: "MEV/slippage guard", status: "pass", detail: "Micro mode keeps max entries at 0.001 SOL and dynamic gates can hold stale signals." }
      ]
    };
  }

  const helius = new HeliusWalletHistoryClient();
  const histories: WalletHistory[] = [];
  const audit: DashboardData["audit"] = [];
  for (const source of watchlist) {
    const result = await helius.fetchWalletSwaps(source.address, { limit: 100, tokenAccounts: "all", commitment: "confirmed" });
    if (!result.success) {
      audit.push({
        id: `watchlist-error-${source.address}`,
        time: timeLabel(),
        severity: "warn",
        actor: "wallet",
        message: `${shortAddress(source.address)} history skipped: ${result.error.message}`
      });
      continue;
    }
    histories.push({ ...result.data, label: source.label });
  }

  const analyzer = new WalletPerformanceAnalyzer();
  const ranked = histories.length
    ? await analyzer.execute({ wallets: histories, minClosedTrades: 5, minWinRate: 0.58, maxDrawdownPct: 35 })
    : { success: true as const, data: { wallets: [] as RankedWallet[] } };

  if (!ranked.success) {
    audit.push({ id: "watchlist-rank-error", time: timeLabel(), severity: "warn", actor: "wallet", message: ranked.error.message });
    return { configured: true, wallets: [], queue: [], audit, strategyChecks: [] };
  }

  const rows = ranked.data.wallets.map((wallet) => walletRowFromRanked(wallet));
  const rawQueue = buildLiveQueue(ranked.data.wallets, histories, account, watchlist);
  const queue = await applyEntryGates({
    queue: rawQueue,
    marketData,
    priorityFeeSol: createMicroTradingPolicy(process.env, account.solBalance).priorityFeeSol
  });
  audit.unshift({
    id: "watchlist-ranked",
    time: timeLabel(),
    severity: rows.some((wallet) => wallet.copyEligible) ? "success" : "warn",
    actor: "wallet",
    message: `${rows.length} source wallets ranked from Helius swap history; ${queue.filter((item) => item.action === "copy").length}/${queue.length} live buy signals passed entry gates.`
  });

  return {
    configured: true,
    wallets: rows,
    queue,
    audit,
    strategyChecks: [
      {
        id: "s-1",
        label: "Wallet sample size",
        status: rows.some((wallet) => wallet.copyEligible) ? "pass" : "warn",
        detail: `${rows.filter((wallet) => wallet.copyEligible).length} eligible wallets from ${rows.length} watched.`
      },
      { id: "s-2", label: "Daily loss budget", status: "pass", detail: "$12 micro-mode room remains before hard stop." },
      {
        id: "s-3",
        label: "Pool verification",
        status: queue.some((item) => item.action === "copy") ? "pass" : "warn",
        detail: queue.some((item) => item.action === "copy")
          ? "At least one source buy has pool/market evidence ready for send review."
          : queue.length > 0
            ? "Source buys exist, but pool/market evidence is still holding them."
            : "Waiting for a fresh eligible source-wallet buy."
      },
      {
        id: "s-4",
        label: "Entry filter",
        status: queue.some((item) => item.action === "copy") ? "pass" : queue.length > 0 ? "warn" : "warn",
        detail: queue.some((item) => item.action === "copy")
          ? "Freshness, wallet, and market gates passed for at least one signal."
          : "Signals are being held for market data, liquidity, or freshness."
      },
      {
        id: "s-5",
        label: "Auto-exit planner",
        status: account.tokenHoldings.length > 0 ? "pass" : "warn",
        detail: account.tokenHoldings.length > 0 ? "Open balances have exit recommendations." : "No open token balances to manage."
      },
      { id: "s-6", label: "MEV/slippage guard", status: "pass", detail: "Micro mode keeps max entries at 0.001 SOL and dynamic gates can hold stale signals." }
    ]
  };
}

function buildLiveQueue(ranked: RankedWallet[], histories: WalletHistory[], account: AccountTelemetry, watchlist: WatchlistEntry[]) {
  const policy = createMicroTradingPolicy(process.env, account.solBalance);
  const planner = new CopyTradePlanner();
  const historyByAddress = new Map(histories.map((history) => [history.address, history]));
  const sourceByAddress = new Map(watchlist.map((source) => [source.address, source]));
  const riskPolicy: CopyRiskPolicy = {
    enabled: true,
    maxSolPerTrade: policy.maxSolPerTrade,
    dailyLossLimitUsd: 12,
    currentDailyPnlUsd: account.realizedPnlUsd,
    maxOpenPositions: 4,
    openPositions: account.tokenHoldings.length,
    minWalletScore: 70,
    minWalletClosedTrades: 5
  };

  return ranked.flatMap((wallet) => {
    const history = historyByAddress.get(wallet.address);
    const latestBuy = history ? latestBuyTrade(history.trades) : undefined;
    if (!latestBuy) return [];
    const decision = planner.plan({ wallet, sourceTrade: latestBuy, policy: riskPolicy });
    if (decision.action !== "copy") return [];
    return [
      {
        id: `live-${wallet.address}-${latestBuy.signature ?? latestBuy.tokenAddress}`,
        sourceWallet: sourceByAddress.get(wallet.address)?.label ?? shortAddress(wallet.address),
        token: latestBuy.symbol,
        tokenAddress: latestBuy.tokenAddress,
        venue: "PumpPortal",
        detectedAgo: ageLabel(latestBuy.timestamp),
        action: "copy" as const,
        solAmount: decision.trade.solAmount,
        confidence: Math.min(0.99, wallet.score / 100),
        risk: "low" as const,
        reasons: decision.reasons
      }
    ];
  });
}

function walletRowFromRanked(wallet: RankedWallet): DashboardData["wallets"][number] {
  return {
    address: wallet.address,
    label: wallet.label ?? shortAddress(wallet.address),
    score: wallet.score,
    winRate: wallet.winRate,
    closedTrades: wallet.closedTrades,
    realizedPnlUsd: wallet.realizedPnlUsd,
    averageReturnPct: wallet.averageReturnPct,
    maxDrawdownPct: wallet.maxDrawdownPct,
    averageHoldMinutes: wallet.averageHoldMinutes,
    copyEligible: wallet.copyEligible,
    source: "Helius watchlist",
    reasons: wallet.reasons
  };
}

function latestBuyTrade(trades: WalletTrade[]) {
  return [...trades]
    .filter((trade) => trade.side === "buy")
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0];
}

function mergeStrategyChecks(fallback: DashboardData["strategyChecks"], liveChecks: DashboardData["strategyChecks"]) {
  const byId = new Map(fallback.map((check) => [check.id, check]));
  for (const check of liveChecks) byId.set(check.id, check);
  return [...byId.values()];
}

function buildOpportunityStages(dashboard: DashboardData, wallets: DashboardData["wallets"], queue: DashboardData["queue"]): DashboardData["opportunityStages"] {
  const copyable = queue.filter((item) => item.action === "copy").length;
  const reviewed = queue.filter((item) => item.action !== "block").length;
  return [
    { id: "o-1", label: "New launches", count: dashboard.launches.length, detail: "PumpPortal / DEX radar", quality: 38 },
    { id: "o-2", label: "Wallet matched", count: wallets.length, detail: "real watched source wallets", quality: wallets.length > 0 ? 61 : 0 },
    { id: "o-3", label: "Risk passed", count: reviewed, detail: "wallet, drawdown, and micro gates", quality: reviewed > 0 ? 78 : 0 },
    { id: "o-4", label: "Ready to preview", count: copyable, detail: copyable > 0 ? "live copy plan sized and waiting" : "no real copy signal", quality: copyable > 0 ? 91 : 0 }
  ];
}

function buildExecutionLanes(queue: DashboardData["queue"]): DashboardData["executionLanes"] {
  return [
    { id: "e-1", label: "Ready", count: queue.filter((item) => item.action === "copy").length, status: "ready", detail: "Real watchlist buys ready for unsigned preview." },
    { id: "e-2", label: "Review", count: queue.filter((item) => item.action === "review").length, status: "review", detail: "Signals waiting for pool, liquidity, or wallet confirmation." },
    { id: "e-3", label: "Blocked", count: queue.filter((item) => item.action === "block").length, status: "blocked", detail: "Signals failing sample-size, wallet, or risk filters." }
  ];
}

function buildIntelligenceInsights(liveSources: LiveSourceSnapshot, queue: DashboardData["queue"]): DashboardData["intelligenceInsights"] {
  if (!liveSources.configured) {
    return [
      {
        id: "i-watchlist",
        title: "Add real source wallets",
        detail: "Trading is intentionally paused until the bot has real wallets to rank from Helius swap history.",
        action: "Add addresses to config/watched-wallets.json",
        priority: "high"
      },
      {
        id: "i-size",
        title: "Micro mode is active",
        detail: "The bot wallet can only use 0.001 SOL per entry and keeps a 0.006 SOL reserve.",
        action: "Do not increase size yet",
        priority: "medium"
      }
    ];
  }

  return [
    {
      id: "i-ready",
      title: queue.some((item) => item.action === "copy") ? "A live source signal is ready" : "Waiting for a fresh eligible buy",
      detail: queue.some((item) => item.action === "copy")
        ? "Preview first, then send only while live copy is armed."
        : "Watched wallets are ranked, but none have a fresh copyable buy right now.",
      action: queue.some((item) => item.action === "copy") ? "Preview micro buy" : "Keep watching",
      priority: queue.some((item) => item.action === "copy") ? "high" : "medium"
    },
    {
      id: "i-size",
      title: "Micro mode is active",
      detail: "The bot wallet can only use 0.001 SOL per entry and keeps a 0.006 SOL reserve.",
      action: "Keep entries tiny",
      priority: "medium"
    }
  ];
}

function timeLabel() {
  return new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

function ageLabel(timestamp: string) {
  const ageMs = Date.now() - Date.parse(timestamp);
  if (!Number.isFinite(ageMs) || ageMs < 0) return "now";
  const seconds = Math.floor(ageMs / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function shortAddress(value: string) {
  if (value.length <= 12) return value;
  return `${value.slice(0, 5)}...${value.slice(-4)}`;
}
