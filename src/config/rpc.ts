export const PUBLIC_MAINNET_RPC_URL = "https://api.mainnet.solana.com";
export const HELIUS_MAINNET_RPC_URL = "https://mainnet.helius-rpc.com/";

export type ResolvedSolanaRpc = {
  url: string;
  source: "solana-rpc-url" | "helius-api-key" | "public-fallback";
  ignoredPublicUrl: boolean;
};

const PUBLIC_SOLANA_RPC_HOSTS = new Set([
  "api.mainnet.solana.com",
  "api.mainnet-beta.solana.com",
  "api.devnet.solana.com",
  "api.testnet.solana.com"
]);

export function isPublicSolanaRpc(value: string | undefined) {
  if (!value) return false;
  try {
    return PUBLIC_SOLANA_RPC_HOSTS.has(new URL(value).host);
  } catch {
    return false;
  }
}

export function buildHeliusMainnetRpcUrl(apiKey: string) {
  const url = new URL(HELIUS_MAINNET_RPC_URL);
  url.searchParams.set("api-key", apiKey);
  return url.toString();
}

export function resolveSolanaRpcUrl(env: NodeJS.ProcessEnv = process.env): ResolvedSolanaRpc {
  const configured = env.SOLANA_RPC_URL?.trim();
  const heliusKey = env.HELIUS_API_KEY?.trim();
  const configuredIsPublic = isPublicSolanaRpc(configured);

  if (configured && !configuredIsPublic) {
    return { url: configured, source: "solana-rpc-url", ignoredPublicUrl: false };
  }

  if (heliusKey) {
    return {
      url: buildHeliusMainnetRpcUrl(heliusKey),
      source: "helius-api-key",
      ignoredPublicUrl: Boolean(configured && configuredIsPublic)
    };
  }

  return {
    url: configured || PUBLIC_MAINNET_RPC_URL,
    source: configured ? "solana-rpc-url" : "public-fallback",
    ignoredPublicUrl: false
  };
}

export function maskRpcUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.search) url.search = "?...";
    return url.toString();
  } catch {
    return value;
  }
}
