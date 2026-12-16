import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { getSolanaConnection, getSolanaNetwork } from "@/lib/network/rpc-manager";
import { recordFinancialEvent } from "@/lib/network/financial-events";
import { getLiquidityProvider } from "@/lib/liquidity/registry";
import { assertQuoteBounds } from "@/lib/liquidity/validation.mjs";
import { assertDealRouteAccess, getOwnedLiquidityQuote } from "@/lib/liquidity/router";

export async function prepareLiquidityExecution(input: { quoteId: string; ownerUserId: string; walletAddress: string }) {
  const wallet = new PublicKey(input.walletAddress);
  const quote = await getOwnedLiquidityQuote(input.quoteId, input.ownerUserId);
  if (Date.parse(String(quote.expires_at)) <= Date.now()) {
    const admin = createSupabaseAdminClient();
    await (admin as any).from("trustlayer_liquidity_quotes").update({ status: "expired" }).eq("id", quote.id).eq("status", "quoted");
    throw new Error("Liquidity quote has expired. Request a fresh quote.");
  }
  assertQuoteBounds({
    amountInBaseUnits: quote.amount_in_base_units,
    amountOutBaseUnits: quote.amount_out_base_units,
    minimumOutBaseUnits: quote.minimum_out_base_units,
    expiresAt: quote.expires_at,
  });
  if (quote.status !== "quoted") throw new Error("This quote has already been prepared, consumed or rejected.");
  if (quote.network !== getSolanaNetwork()) throw new Error("Quote belongs to a different Solana cluster.");
  if (quote.deal_id) {
    const dealContext = await assertDealRouteAccess({ dealId: quote.deal_id, legIndex: quote.leg_index, ownerUserId: input.ownerUserId });
    if (!dealContext || dealContext.targetAssetCode !== String(quote.output_asset_code).toUpperCase()) throw new Error("The deal settlement leg no longer matches this liquidity quote.");
  }
  const admin = createSupabaseAdminClient();
  const { data: linkedWallet, error: walletError } = await (admin as any).from("wallets")
    .select("id").eq("user_id", input.ownerUserId).eq("address", wallet.toBase58()).eq("network", quote.network).limit(1).maybeSingle();
  if (walletError || !linkedWallet) throw new Error("The signing wallet must already be linked to this account on the selected Solana cluster.");
  const provider = getLiquidityProvider(String(quote.provider));
  if (!provider || !provider.networks.includes(quote.network)) throw new Error("The quote's liquidity provider is no longer enabled for this network.");
  const prepared = await provider.prepare({
    quote: {
      provider: String(quote.provider), inputMint: String(quote.input_mint), outputMint: String(quote.output_mint),
      amountInBaseUnits: String(quote.amount_in_base_units), amountOutBaseUnits: String(quote.amount_out_base_units),
      minimumOutBaseUnits: String(quote.minimum_out_base_units), slippageBps: Number(quote.slippage_bps),
      priceImpactPct: quote.price_impact_pct == null ? null : String(quote.price_impact_pct), routePayload: quote.route_payload,
    },
    userPublicKey: wallet.toBase58(),
  });
  const serialized = Buffer.from(prepared.swapTransaction, "base64");
  if (!serialized.length || serialized.length > 1_000_000) throw new Error("Liquidity provider returned an invalid transaction payload.");
  const transaction = VersionedTransaction.deserialize(serialized);
  const requiredSigners = transaction.message.staticAccountKeys.slice(0, transaction.message.header.numRequiredSignatures);
  if (!requiredSigners.some((key: PublicKey) => key.equals(wallet))) throw new Error("Prepared swap does not require the linked owner wallet to sign.");
  const { data: claimedQuote, error: claimError } = await (admin as any).from("trustlayer_liquidity_quotes")
    .update({ status: "prepared" }).eq("id", quote.id).eq("status", "quoted").select("id").maybeSingle();
  if (claimError || !claimedQuote) throw new Error("Liquidity quote was already claimed by another preparation request.");
  const { data: execution, error } = await (admin as any).from("trustlayer_liquidity_executions").insert({
    quote_id: quote.id, owner_user_id: input.ownerUserId, deal_id: quote.deal_id,
    network: quote.network, wallet_address: wallet.toBase58(), status: "prepared",
    minimum_out_base_units: quote.minimum_out_base_units,
    metadata: { provider: quote.provider, last_valid_block_height: prepared.lastValidBlockHeight },
  }).select("id,status,quote_id,deal_id,network,wallet_address,minimum_out_base_units").single();
  if (error || !execution) {
    await (admin as any).from("trustlayer_liquidity_quotes").update({ status: "quoted" }).eq("id", quote.id).eq("status", "prepared");
    throw new Error(`Liquidity execution record could not be created: ${error?.message || "unknown error"}`);
  }
  await recordFinancialEvent({
    eventType: "liquidity.swap_prepared", eventIdempotencyKey: `liquidity:prepared:${execution.id}`, rail: "crypto", network: `solana-${quote.network}`,
    dealId: quote.deal_id, actorUserId: input.ownerUserId,
    payload: { quoteId: quote.id, executionId: execution.id, provider: quote.provider, walletAddress: wallet.toBase58(), lastValidBlockHeight: prepared.lastValidBlockHeight },
  });
  return { execution, swapTransaction: prepared.swapTransaction, lastValidBlockHeight: prepared.lastValidBlockHeight, requiresWalletSignature: true, settlementEffect: "none_until_independently_verified_and_funded" };
}

function tokenBalanceAmount(balances: Array<{ mint?: string; owner?: string; uiTokenAmount?: { amount?: string } }> | null | undefined, mint: string, owner: string) {
  let total = 0n;
  for (const balance of balances ?? []) {
    if (balance.mint === mint && balance.owner === owner) total += BigInt(balance.uiTokenAmount?.amount || "0");
  }
  return total;
}

function keyString(key: any) {
  return typeof key === "string" ? key : key?.pubkey?.toBase58?.() || key?.pubkey?.toString?.() || key?.toBase58?.() || String(key);
}

export async function verifyLiquidityExecution(input: { executionId: string; ownerUserId: string; signature: string }) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,100}$/.test(input.signature)) throw new Error("A valid Solana transaction signature is required.");
  const admin = createSupabaseAdminClient();
  const { data: execution, error } = await (admin as any).from("trustlayer_liquidity_executions")
    .select("*").eq("id", input.executionId).eq("owner_user_id", input.ownerUserId).maybeSingle();
  if (error || !execution) throw new Error("Liquidity execution was not found for this owner.");
  if (execution.network !== getSolanaNetwork()) throw new Error("Execution belongs to a different Solana cluster.");
  if (execution.status === "finalized") {
    if (execution.transaction_signature !== input.signature) throw new Error("A finalized execution cannot be replaced with another signature.");
    return { status: "finalized", idempotent: true, amountInBaseUnits: execution.amount_in_base_units, amountOutBaseUnits: execution.amount_out_base_units, slot: execution.slot };
  }
  if (execution.status !== "prepared" && execution.status !== "submitted") throw new Error(`Execution cannot be verified from status ${execution.status}.`);
  if (execution.transaction_signature && execution.transaction_signature !== input.signature) throw new Error("This execution is already associated with a different transaction signature.");
  const { data: quote, error: quoteError } = await (admin as any).from("trustlayer_liquidity_quotes").select("*").eq("id", execution.quote_id).maybeSingle();
  if (quoteError || !quote || quote.owner_user_id !== input.ownerUserId) throw new Error("The original liquidity quote could not be verified.");
  const connection = getSolanaConnection();
  const tx = await connection.getParsedTransaction(input.signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
  if (!tx) {
    await (admin as any).from("trustlayer_liquidity_executions").update({ status: "submitted", transaction_signature: input.signature }).eq("id", execution.id);
    return { status: "pending_finality", finalized: false, reason: "Transaction is not yet visible at finalized commitment." };
  }
  if (tx.meta?.err) {
    await (admin as any).from("trustlayer_liquidity_executions").update({ status: "failed", transaction_signature: input.signature, error: "Transaction failed on-chain." }).eq("id", execution.id);
    await recordFinancialEvent({ eventType: "liquidity.swap_failed", eventIdempotencyKey: `liquidity:failed:${execution.id}`, rail: "crypto", network: `solana-${execution.network}`, dealId: execution.deal_id, actorUserId: input.ownerUserId, signature: input.signature, payload: { executionId: execution.id, error: tx.meta.err } });
    return { status: "failed", finalized: true, reason: "Transaction failed on-chain." };
  }
  const wallet = execution.wallet_address;
  const accountKeys = tx.transaction.message.accountKeys as any[];
  const walletIndex = accountKeys.findIndex((key) => keyString(key) === wallet);
  if (walletIndex < 0 || !accountKeys[walletIndex]?.signer) throw new Error("The linked wallet is not a signer in the finalized swap transaction.");
  const amountInExpected = BigInt(quote.amount_in_base_units);
  const minimumOut = BigInt(quote.minimum_out_base_units);
  const inputMint = String(quote.input_mint);
  const outputMint = String(quote.output_mint);
  if (outputMint === "So11111111111111111111111111111111111111112") {
    await (admin as any).from("trustlayer_liquidity_executions").update({ status: "reconciliation_required", transaction_signature: input.signature, slot: tx.slot, error: "Native SOL output requires provider-specific inner-instruction reconciliation to isolate rent refunds." }).eq("id", execution.id);
    await recordFinancialEvent({ eventType: "liquidity.swap_requires_reconciliation", eventIdempotencyKey: `liquidity:native-output-review:${execution.id}`, rail: "crypto", network: `solana-${execution.network}`, dealId: execution.deal_id, actorUserId: input.ownerUserId, signature: input.signature, payload: { executionId: execution.id, slot: tx.slot, reason: "native_sol_output_requires_rent_refund_reconciliation" } });
    return { status: "reconciliation_required", finalized: true, reason: "Native SOL output is not auto-certified until rent/refund effects can be separated from swap proceeds." };
  }
  let actualInput: bigint;
  let actualOutput: bigint;
  const walletFee = walletIndex === 0 ? BigInt(tx.meta?.fee ?? 0) : 0n;
  if (inputMint === "So11111111111111111111111111111111111111112") {
    actualInput = BigInt(tx.meta?.preBalances[walletIndex] ?? 0) - BigInt(tx.meta?.postBalances[walletIndex] ?? 0) - walletFee;
  } else {
    const before = tokenBalanceAmount(tx.meta?.preTokenBalances as any, inputMint, wallet);
    const after = tokenBalanceAmount(tx.meta?.postTokenBalances as any, inputMint, wallet);
    actualInput = before - after;
  }
  if (outputMint === "So11111111111111111111111111111111111111112") {
    actualOutput = BigInt(tx.meta?.postBalances[walletIndex] ?? 0) - BigInt(tx.meta?.preBalances[walletIndex] ?? 0) + walletFee;
  } else {
    const before = tokenBalanceAmount(tx.meta?.preTokenBalances as any, outputMint, wallet);
    const after = tokenBalanceAmount(tx.meta?.postTokenBalances as any, outputMint, wallet);
    actualOutput = after - before;
  }
  if (actualInput < amountInExpected) throw new Error("Finalized swap input debit does not match the quoted exact-input amount.");
  if (actualOutput < minimumOut) {
    await (admin as any).from("trustlayer_liquidity_executions").update({ status: "reconciliation_required", transaction_signature: input.signature, amount_in_base_units: quote.amount_in_base_units, amount_out_base_units: actualOutput.toString(), slot: tx.slot, error: "Actual output was below the quote minimum.", metadata: { ...(execution.metadata || {}), walletNetDebitBaseUnits: actualInput.toString() } }).eq("id", execution.id);
    await recordFinancialEvent({ eventType: "liquidity.swap_output_below_minimum", eventIdempotencyKey: `liquidity:below-min:${execution.id}`, rail: "crypto", network: `solana-${execution.network}`, dealId: execution.deal_id, actorUserId: input.ownerUserId, signature: input.signature, payload: { executionId: execution.id, actualOutput: actualOutput.toString(), minimumOut: minimumOut.toString(), slot: tx.slot } });
    return { status: "reconciliation_required", finalized: true, actualOutputBaseUnits: actualOutput.toString(), minimumOutBaseUnits: minimumOut.toString(), slot: tx.slot };
  }
  const { error: updateError } = await (admin as any).from("trustlayer_liquidity_executions").update({
    status: "finalized", transaction_signature: input.signature,
    amount_in_base_units: quote.amount_in_base_units, amount_out_base_units: actualOutput.toString(),
    slot: tx.slot, error: null, metadata: { ...(execution.metadata || {}), walletNetDebitBaseUnits: actualInput.toString(), verifiedInputBaseUnits: quote.amount_in_base_units },
  }).eq("id", execution.id);
  if (updateError) throw new Error(`Finalized swap evidence could not be persisted: ${updateError.message}`);
  await (admin as any).from("trustlayer_liquidity_quotes").update({ status: "consumed" }).eq("id", quote.id);
  await recordFinancialEvent({
    eventType: "liquidity.swap_verified", eventIdempotencyKey: `liquidity:verified:${execution.id}`, rail: "crypto", network: `solana-${execution.network}`,
    dealId: execution.deal_id, actorUserId: input.ownerUserId, signature: input.signature,
    payload: { executionId: execution.id, quoteId: quote.id, inputAssetCode: quote.input_asset_code, outputAssetCode: quote.output_asset_code, actualInputBaseUnits: actualInput.toString(), actualOutputBaseUnits: actualOutput.toString(), minimumOutBaseUnits: minimumOut.toString(), slot: tx.slot, finality: "finalized" },
  });
  return { status: "finalized", finalized: true, signature: input.signature, amountInBaseUnits: quote.amount_in_base_units, walletNetDebitBaseUnits: actualInput.toString(), amountOutBaseUnits: actualOutput.toString(), slot: tx.slot, settlementEffect: "swap_verified_only; escrow_funding_is_a_separate_user-authorized_action" };
}
