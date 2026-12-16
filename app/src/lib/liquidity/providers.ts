export type LiquidityProviderQuote = {
  provider: string;
  inputMint: string;
  outputMint: string;
  amountInBaseUnits: string;
  amountOutBaseUnits: string;
  minimumOutBaseUnits: string;
  slippageBps: number;
  priceImpactPct: string | null;
  routePayload: unknown;
};

export type LiquiditySwapPreparation = {
  swapTransaction: string;
  lastValidBlockHeight: number;
  prioritizationFeeLamports?: number;
};

export interface LiquidityProviderAdapter {
  readonly id: string;
  readonly networks: readonly string[];
  quote(input: { inputMint: string; outputMint: string; amountInBaseUnits: string; slippageBps: number }): Promise<LiquidityProviderQuote>;
  prepare(input: { quote: LiquidityProviderQuote; userPublicKey: string }): Promise<LiquiditySwapPreparation>;
}
