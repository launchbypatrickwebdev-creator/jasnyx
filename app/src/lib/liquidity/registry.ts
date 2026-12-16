import { jupiterLiquidityProvider } from "@/lib/liquidity/jupiter";
import type { LiquidityProviderAdapter } from "@/lib/liquidity/providers";

const providers = new Map<string, LiquidityProviderAdapter>();

export function registerLiquidityProvider(provider: LiquidityProviderAdapter) {
  if (providers.has(provider.id)) throw new Error(`Liquidity provider ${provider.id} is already registered.`);
  providers.set(provider.id, provider);
}

registerLiquidityProvider(jupiterLiquidityProvider);

export function getLiquidityProviders(network: string) {
  return [...providers.values()].filter((provider) => provider.networks.includes(network));
}

export function getLiquidityProvider(id: string) {
  return providers.get(id) ?? null;
}

export function getLiquidityProviderCapabilities() {
  return [...providers.values()].map((provider) => ({ id: provider.id, networks: [...provider.networks], quoteEnabled: true, executionPreparationEnabled: true }));
}
