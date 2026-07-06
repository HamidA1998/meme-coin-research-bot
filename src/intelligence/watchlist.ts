import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { z } from "zod";

const DEFAULT_WATCHLIST_PATH = "config/watched-wallets.json";

const WatchlistEntrySchema = z.object({
  address: z.string().min(1),
  label: z.string().optional()
});

const WatchlistFileSchema = z.object({
  wallets: z.array(z.union([z.string().min(1), WatchlistEntrySchema])).default([])
});

export type WatchlistEntry = z.infer<typeof WatchlistEntrySchema>;

export async function loadWatchedWallets(env: NodeJS.ProcessEnv = process.env): Promise<WatchlistEntry[]> {
  const fromEnv = parseEnvWatchlist(env.MEME_SCOUT_WATCHED_WALLETS);
  if (fromEnv.length > 0) return dedupeWatchlist(fromEnv);

  const path = env.MEME_SCOUT_WATCHLIST_PATH || DEFAULT_WATCHLIST_PATH;
  if (!existsSync(path)) return [];

  const parsed = WatchlistFileSchema.parse(JSON.parse(await readFile(path, "utf8")));
  return dedupeWatchlist(
    parsed.wallets.map((entry) => (typeof entry === "string" ? { address: entry } : entry))
  );
}

function parseEnvWatchlist(value: string | undefined): WatchlistEntry[] {
  if (!value?.trim()) return [];
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const [address, label] = item.split(":");
      return { address: address?.trim() ?? "", label: label?.trim() || undefined };
    })
    .filter((entry) => entry.address);
}

function dedupeWatchlist(entries: WatchlistEntry[]) {
  const byAddress = new Map<string, WatchlistEntry>();
  for (const entry of entries) {
    byAddress.set(entry.address, entry);
  }
  return [...byAddress.values()];
}
