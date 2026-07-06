import { readFile } from "node:fs/promises";
import { Connection, Keypair, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";

export type WalletLoadResult =
  | { success: true; data: Keypair }
  | {
      success: false;
      error: {
        code: "WALLET_NOT_CONFIGURED" | "INVALID_INPUT";
        message: string;
        recoverable: boolean;
      };
    };

export type PublicKeyResolveResult =
  | { success: true; data: { publicKey: string; source: "env" | "keypair" } }
  | {
      success: false;
      error: {
        code: "WALLET_NOT_CONFIGURED" | "INVALID_INPUT";
        message: string;
        recoverable: boolean;
      };
    };

export async function resolveSolanaPublicKeyFromEnv(env: NodeJS.ProcessEnv = process.env): Promise<PublicKeyResolveResult> {
  if (env.SOLANA_PUBLIC_KEY) {
    return { success: true, data: { publicKey: env.SOLANA_PUBLIC_KEY, source: "env" } };
  }

  const wallet = await loadSolanaKeypairFromEnv(env);
  if (!wallet.success) {
    return {
      success: false,
      error: {
        code: wallet.error.code,
        message: "Set SOLANA_PUBLIC_KEY to show account balances, or configure SOLANA_KEYPAIR_PATH/SOLANA_PRIVATE_KEY locally.",
        recoverable: wallet.error.recoverable
      }
    };
  }

  return { success: true, data: { publicKey: wallet.data.publicKey.toBase58(), source: "keypair" } };
}

export async function loadSolanaKeypairFromEnv(env: NodeJS.ProcessEnv = process.env): Promise<WalletLoadResult> {
  try {
    if (env.SOLANA_KEYPAIR_PATH) {
      const content = await readFile(env.SOLANA_KEYPAIR_PATH, "utf8");
      return keypairFromSecret(content);
    }

    if (env.SOLANA_PRIVATE_KEY) {
      return keypairFromSecret(env.SOLANA_PRIVATE_KEY);
    }

    return {
      success: false,
      error: {
        code: "WALLET_NOT_CONFIGURED",
        message: "Set SOLANA_KEYPAIR_PATH or SOLANA_PRIVATE_KEY to send live trades.",
        recoverable: true
      }
    };
  } catch (error) {
    return {
      success: false,
      error: {
        code: "INVALID_INPUT",
        message: error instanceof Error ? error.message : String(error),
        recoverable: true
      }
    };
  }
}

export async function signAndSendSolanaTransaction(input: {
  transactionBytes: Uint8Array;
  keypair: Keypair;
  rpcUrl: string;
}): Promise<{ signature: string; confirmed: boolean; confirmationStatus: "confirmed" | "unknown"; confirmationError?: string }> {
  const transaction = VersionedTransaction.deserialize(input.transactionBytes);
  transaction.sign([input.keypair]);
  const connection = new Connection(input.rpcUrl, "confirmed");
  const signature = await connection.sendTransaction(transaction, { skipPreflight: false, maxRetries: 3 });
  try {
    const confirmation = await connection.confirmTransaction(signature, "confirmed");
    if (confirmation.value.err) {
      return {
        signature,
        confirmed: false,
        confirmationStatus: "unknown",
        confirmationError: JSON.stringify(confirmation.value.err)
      };
    }
    return { signature, confirmed: true, confirmationStatus: "confirmed" };
  } catch (error) {
    return {
      signature,
      confirmed: false,
      confirmationStatus: "unknown",
      confirmationError: error instanceof Error ? error.message : String(error)
    };
  }
}

function keypairFromSecret(secret: string): WalletLoadResult {
  const trimmed = secret.trim();
  const bytes = trimmed.startsWith("[") ? Uint8Array.from(JSON.parse(trimmed) as number[]) : bs58.decode(trimmed);
  return { success: true, data: Keypair.fromSecretKey(bytes) };
}
