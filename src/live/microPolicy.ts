export type MicroTradingPolicy = {
  maxSolPerTrade: number;
  plannedSol: number;
  sessionRiskCapSol: number;
  feeReserveSol: number;
  minSolForNewEntry: number;
  priorityFeeSol: number;
  canOpenNewTrade: boolean;
  availableForEntriesSol: number;
};

const DEFAULT_MAX_SOL_PER_TRADE = 0.001;
const DEFAULT_SESSION_RISK_CAP_SOL = 0.003;
const DEFAULT_FEE_RESERVE_SOL = 0.006;
const DEFAULT_PRIORITY_FEE_SOL = 0.00001;

export function createMicroTradingPolicy(env: NodeJS.ProcessEnv = process.env, solBalance: number | null = null): MicroTradingPolicy {
  const configuredMaxSolPerTrade = envNumber(env.MEME_SCOUT_MAX_SOL_PER_TRADE, DEFAULT_MAX_SOL_PER_TRADE);
  const feeReserveSol = envNumber(env.MEME_SCOUT_SOL_FEE_RESERVE, DEFAULT_FEE_RESERVE_SOL);
  const priorityFeeSol = envNumber(env.MEME_SCOUT_PRIORITY_FEE_SOL, DEFAULT_PRIORITY_FEE_SOL);
  const sessionRiskCapSol = envNumber(env.MEME_SCOUT_SESSION_RISK_CAP_SOL, DEFAULT_SESSION_RISK_CAP_SOL);
  const minSolForNewEntry = feeReserveSol + configuredMaxSolPerTrade + priorityFeeSol;
  const availableForEntriesSol = solBalance === null ? configuredMaxSolPerTrade : Math.max(0, solBalance - feeReserveSol - priorityFeeSol);
  const maxSolPerTrade = round(Math.min(configuredMaxSolPerTrade, availableForEntriesSol), 6);
  const canOpenNewTrade = solBalance === null ? true : solBalance >= minSolForNewEntry && maxSolPerTrade > 0;

  return {
    maxSolPerTrade,
    plannedSol: canOpenNewTrade ? maxSolPerTrade : 0,
    sessionRiskCapSol,
    feeReserveSol,
    minSolForNewEntry,
    priorityFeeSol,
    canOpenNewTrade,
    availableForEntriesSol: round(availableForEntriesSol, 6)
  };
}

function envNumber(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function round(value: number, decimals = 0) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
