import { LiveTradeProvider, LiveTradeProviderInput } from "./spec.js";

type PumpPortalOptions = {
  endpoint?: string;
  fetcher?: typeof fetch;
};

export class PumpPortalLocalTradeProvider implements LiveTradeProvider {
  readonly venue = "pumpportal-local" as const;
  private readonly endpoint: string;
  private readonly fetcher: typeof fetch;

  constructor(options: PumpPortalOptions = {}) {
    this.endpoint = options.endpoint ?? "https://pumpportal.fun/api/trade-local";
    this.fetcher = options.fetcher ?? fetch;
  }

  async buildTrade(input: LiveTradeProviderInput) {
    try {
      const response = await this.fetcher(this.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          publicKey: input.publicKey,
          action: input.side,
          mint: input.tokenAddress,
          denominatedInSol: input.denominatedInSol ? "true" : "false",
          amount: input.amount,
          slippage: input.slippagePercent,
          priorityFee: input.priorityFeeSol,
          pool: input.pool
        })
      });

      if (!response.ok) {
        return {
          success: false as const,
          error: {
            code: "PROVIDER_ERROR" as const,
            message: `PumpPortal local transaction build failed (${response.status} ${response.statusText})`,
            recoverable: true
          }
        };
      }

      return {
        success: true as const,
        data: {
          transactionBytes: new Uint8Array(await response.arrayBuffer()),
          providerFeeNote: "PumpPortal states its trading API charges a provider fee; check current venue terms before use."
        }
      };
    } catch (error) {
      return {
        success: false as const,
        error: {
          code: "PROVIDER_ERROR" as const,
          message: error instanceof Error ? error.message : String(error),
          recoverable: true
        }
      };
    }
  }
}
