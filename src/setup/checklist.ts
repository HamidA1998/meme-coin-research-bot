import { existsSync } from "node:fs";
import { getLoadedEnvFiles } from "../config/env.js";
import { isPublicSolanaRpc, maskRpcUrl, resolveSolanaRpcUrl } from "../config/rpc.js";
import { loadSolanaKeypairFromEnv, resolveSolanaPublicKeyFromEnv } from "../live/wallet.js";

export type SetupCheck = {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
};

export type SetupChecklist = {
  readyForPreview: boolean;
  readyForLiveSend: boolean;
  checks: SetupCheck[];
  nextSteps: string[];
};

export async function buildSetupChecklist(env: NodeJS.ProcessEnv = process.env): Promise<SetupChecklist> {
  const checks: SetupCheck[] = [];
  const loadedFiles = getLoadedEnvFiles();
  checks.push({
    id: "local-env",
    label: "Local env file",
    status: loadedFiles.length > 0 ? "pass" : "warn",
    detail: loadedFiles.length > 0 ? loadedFiles.map(maskHome).join(", ") : "No .env or .env.local file loaded; shell exports still work."
  });

  const publicKey = await resolveSolanaPublicKeyFromEnv(env);
  checks.push({
    id: "public-wallet",
    label: "Public wallet",
    status: publicKey.success ? "pass" : "fail",
    detail: publicKey.success ? `Using ${shortAddress(publicKey.data.publicKey)} from ${publicKey.data.source}.` : publicKey.error.message
  });

  const signingWallet = await loadSolanaKeypairFromEnv(env);
  checks.push({
    id: "signing-wallet",
    label: "Local signing wallet",
    status: signingWallet.success ? "pass" : "fail",
    detail: signingWallet.success ? `Signer loaded locally as ${shortAddress(signingWallet.data.publicKey.toBase58())}.` : signingWallet.error.message
  });

  checks.push({
    id: "keypair-path",
    label: "Keypair path",
    status: env.SOLANA_KEYPAIR_PATH ? (existsSync(env.SOLANA_KEYPAIR_PATH) ? "pass" : "fail") : "warn",
    detail: env.SOLANA_KEYPAIR_PATH ? (existsSync(env.SOLANA_KEYPAIR_PATH) ? maskHome(env.SOLANA_KEYPAIR_PATH) : "SOLANA_KEYPAIR_PATH is set but the file was not found.") : "Prefer SOLANA_KEYPAIR_PATH over putting a private key directly in env."
  });

  const rpc = resolveSolanaRpcUrl(env);
  const publicRpc = isPublicSolanaRpc(rpc.url);
  checks.push({
    id: "rpc",
    label: "Solana RPC",
    status: !publicRpc ? "pass" : "warn",
    detail: rpc.source === "helius-api-key"
      ? rpc.ignoredPublicUrl
        ? `Using Helius RPC ${maskRpcUrl(rpc.url)} because SOLANA_RPC_URL is public and rate-limited.`
        : `Using Helius RPC ${maskRpcUrl(rpc.url)} from HELIUS_API_KEY.`
      : env.SOLANA_RPC_URL
        ? publicRpc
          ? `${maskRpcUrl(rpc.url)} is a public, rate-limited endpoint; use a dedicated/private RPC before live sends.`
          : maskRpcUrl(rpc.url)
      : "Unset; app will fall back to public mainnet RPC, which is not ideal for live entries."
  });

  checks.push({
    id: "helius",
    label: "Helius history",
    status: env.HELIUS_API_KEY ? "pass" : "warn",
    detail: env.HELIUS_API_KEY
      ? "HELIUS_API_KEY is set for Enhanced Transactions swap history."
      : "Set HELIUS_API_KEY to fill account trade tape and tracked-wallet research."
  });

  checks.push({
    id: "pumpportal",
    label: "PumpPortal local transaction",
    status: "pass",
    detail: "No API key required; transaction preview route is wired and still signs locally."
  });

  checks.push({
    id: "dexscreener",
    label: "DEX Screener feeds",
    status: "pass",
    detail: "No API key required; scan endpoint is wired."
  });

  checks.push({
    id: "risk-gates",
    label: "Live risk gates",
    status: "pass",
    detail: "Live sends still require --send --i-understand-live-risk and max trade caps."
  });

  const readyForPreview = publicKey.success;
  const readyForLiveSend = signingWallet.success && !publicRpc;
  const nextSteps = buildNextSteps(checks, readyForPreview, readyForLiveSend);

  return { readyForPreview, readyForLiveSend, checks, nextSteps };
}

function buildNextSteps(checks: SetupCheck[], readyForPreview: boolean, readyForLiveSend: boolean) {
  const steps: string[] = [];
  if (!readyForPreview) steps.push("Set SOLANA_PUBLIC_KEY or SOLANA_KEYPAIR_PATH so previews and balances can use a wallet address.");
  if (!readyForLiveSend) steps.push("Set SOLANA_KEYPAIR_PATH for an isolated funded wallet and a dedicated/private SOLANA_RPC_URL for live sends.");
  if (checks.find((check) => check.id === "helius")?.status !== "pass") steps.push("Set HELIUS_API_KEY for parsed swap history and wallet-performance research.");
  steps.push("Start with a tiny isolated wallet balance and run one unsigned preview before any live send.");
  return steps;
}

function shortAddress(value: string) {
  if (value.length <= 12) return value;
  return `${value.slice(0, 5)}...${value.slice(-4)}`;
}

function maskHome(path: string) {
  return path.replace(process.env.HOME ?? "", "~");
}
