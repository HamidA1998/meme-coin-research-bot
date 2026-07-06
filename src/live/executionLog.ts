import { Connection } from "@solana/web3.js";
import { resolveSolanaRpcUrl } from "../config/rpc.js";
import type { LiveTradeResult } from "./spec.js";

export type ExecutionRecord = {
  id: string;
  time: string;
  side: "buy" | "sell";
  tokenAddress: string;
  amount: number | string;
  status: "sent" | "confirmation_unknown" | "confirmed" | "failed" | "not_found";
  signature?: string;
  explorerUrl?: string;
  message: string;
};

const executionRecords: ExecutionRecord[] = [];

export function recordLiveTradeResult(input: {
  side: "buy" | "sell";
  tokenAddress: string;
  amount: number | string;
  result: LiveTradeResult;
}) {
  const signature = input.result.success ? input.result.data.signature : signatureFromMessage(input.result.error.message);
  const status = input.result.success
    ? input.result.data.status === "sent"
      ? "sent"
      : input.result.data.status === "confirmation_unknown"
        ? "confirmation_unknown"
        : "sent"
    : "failed";

  const message = input.result.success
    ? input.result.data.confirmationError ?? `${input.result.data.status} ${input.side}`
    : input.result.error.message;

  executionRecords.unshift({
    id: `${Date.now()}-${input.side}-${input.tokenAddress}`,
    time: new Date().toISOString(),
    side: input.side,
    tokenAddress: input.tokenAddress,
    amount: input.amount,
    status,
    signature,
    explorerUrl: signature ? `https://solscan.io/tx/${signature}` : undefined,
    message
  });

  executionRecords.splice(20);
}

export function getExecutionRecords() {
  return [...executionRecords];
}

export async function refreshExecutionRecords(env: NodeJS.ProcessEnv = process.env) {
  const signatures = executionRecords.filter((record) => record.signature).map((record) => record.signature as string);
  if (signatures.length === 0) return getExecutionRecords();

  const connection = new Connection(resolveSolanaRpcUrl(env).url, "confirmed");
  const statuses = await connection.getSignatureStatuses(signatures, { searchTransactionHistory: true });
  statuses.value.forEach((status, index) => {
    const signature = signatures[index];
    const record = executionRecords.find((item) => item.signature === signature);
    if (!record) return;
    if (!status) {
      if (record.status === "confirmation_unknown") record.status = "not_found";
      return;
    }
    if (status.err) {
      record.status = "failed";
      record.message = JSON.stringify(status.err);
      return;
    }
    if (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized") {
      record.status = "confirmed";
      record.message = `Confirmed at slot ${status.slot}.`;
    }
  });

  return getExecutionRecords();
}

function signatureFromMessage(message: string) {
  const match = message.match(/signature\s+([1-9A-HJ-NP-Za-km-z]{60,90})/i);
  return match?.[1];
}
