import { createHash } from "node:crypto";
import { PublicKey, SystemProgram, Transaction, TransactionInstruction, VersionedTransaction } from "@solana/web3.js";
import { getAccount, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { TRUSTLAYER_PROGRAM_ID } from "@/lib/crypto/solana";
import { getSolanaConnection } from "@/lib/network/rpc-manager";

export type FirewallDecision = { allowed: boolean; decision: "allow" | "approval_required" | "block"; reasons: string[]; programIds: string[]; destinations: string[]; transactionHash: string };
type InspectableInstruction = { programId: PublicKey; keys: Array<{ pubkey: PublicKey; isSigner: boolean; isWritable: boolean }>; data: Buffer };

function parseTransaction(encoded: string) {
  const bytes = Buffer.from(encoded, "base64");
  if (!bytes.length || bytes.length > 1_000_000) throw new Error("Transaction must be base64-encoded and no larger than 1 MB.");
  try { return { tx: Transaction.from(bytes), bytes, versioned: false as const }; }
  catch {
    try { return { tx: VersionedTransaction.deserialize(bytes), bytes, versioned: true as const }; }
    catch { throw new Error("The supplied Solana transaction could not be decoded."); }
  }
}

async function collectInstructions(parsed: ReturnType<typeof parseTransaction>): Promise<InspectableInstruction[]> {
  if (!parsed.versioned) return (parsed.tx as Transaction).instructions.map((ix: TransactionInstruction) => ({ programId: ix.programId, keys: ix.keys, data: Buffer.from(ix.data) }));
  const tx = parsed.tx as VersionedTransaction;
  const message = tx.message as any;
  const lookupTables = [];
  for (const lookup of message.addressTableLookups ?? []) {
    const resolved = await getSolanaConnection().getAddressLookupTable(lookup.accountKey, { commitment: "confirmed" });
    if (!resolved.value) throw new Error(`Address Lookup Table ${lookup.accountKey.toBase58()} could not be resolved; signing is blocked.`);
    lookupTables.push(resolved.value);
  }
  let accountKeys: any;
  try {
    accountKeys = typeof message.getAccountKeys === "function"
      ? message.getAccountKeys({ addressLookupTableAccounts: lookupTables })
      : null;
  } catch {
    throw new Error("Address Lookup Table indexes could not be resolved; signing is blocked.");
  }
  const compiledInstructions = message.compiledInstructions ?? [];
  if (!accountKeys || !compiledInstructions.length) throw new Error("Versioned transaction instructions could not be resolved by the firewall.");
  const getKey = (index: number) => accountKeys.get(index) as PublicKey | undefined;
  return compiledInstructions.map((ix: any) => {
    const programId = getKey(ix.programIdIndex);
    if (!programId) throw new Error("Transaction contains an unresolved program ID; signing is blocked.");
    const accountKeysForInstruction = ix.accountKeyIndexes.map((index: number) => {
      const pubkey = getKey(index);
      if (!pubkey) throw new Error("Transaction contains an unresolved account key; signing is blocked.");
      return { pubkey, isSigner: false, isWritable: message.isAccountWritable?.(index) ?? false };
    });
    return { programId, keys: accountKeysForInstruction, data: Buffer.from(ix.data) };
  });
}

async function inspectDestinations(instructions: InspectableInstruction[]): Promise<string[]> {
  const destinations = new Set<string>();
  const associatedTokenOwners = new Map<string, string>();
  for (const ix of instructions) {
    if (ix.programId.equals(ASSOCIATED_TOKEN_PROGRAM_ID) && ix.keys[1]?.pubkey && ix.keys[2]?.pubkey) {
      associatedTokenOwners.set(ix.keys[1].pubkey.toBase58(), ix.keys[2].pubkey.toBase58());
    }
  }
  for (const ix of instructions) {
    try {
      if (ix.programId.equals(SystemProgram.programId)) {
        if (ix.data.length >= 12 && ix.data.readUInt32LE(0) === 2 && ix.keys[1]?.pubkey) destinations.add(ix.keys[1].pubkey.toBase58());
      } else if (ix.programId.equals(TOKEN_PROGRAM_ID) || ix.programId.equals(TOKEN_2022_PROGRAM_ID)) {
        const tag = ix.data[0];
        const destinationIndex = tag === 3 ? 1 : tag === 12 ? 2 : -1;
        const destinationAccount = destinationIndex >= 0 ? ix.keys[destinationIndex]?.pubkey?.toBase58() : null;
        if (destinationAccount) {
          let destinationOwner = associatedTokenOwners.get(destinationAccount);
          if (!destinationOwner) {
            try {
              const tokenAccount = await getAccount(getSolanaConnection(), new PublicKey(destinationAccount), "confirmed", ix.programId);
              destinationOwner = tokenAccount.owner.toBase58();
            } catch { /* If not a resolvable token account, the token-account address itself must be allowlisted. */ }
          }
          destinations.add(destinationOwner || destinationAccount);
        }
      }
    } catch { /* malformed or non-transfer instruction is still checked by program policy */ }
  }
  return [...destinations];
}

export async function evaluateAgentSolanaTransaction(input: {
  ownerUserId: string; agentId: string; transactionId: string; serializedTransaction: string;
}) : Promise<FirewallDecision> {
  const parsed = parseTransaction(input.serializedTransaction);
  const instructions = await collectInstructions(parsed);
  if (instructions.length === 0) throw new Error("An empty transaction cannot be authorized.");
  const programIds: string[] = [...new Set<string>(instructions.map((ix: InspectableInstruction) => ix.programId.toBase58()))];
  const destinations = await inspectDestinations(instructions);
  const transactionHash = createHash("sha256").update(parsed.bytes).digest("hex");
  const admin = createSupabaseAdminClient();
  const { data: policy, error } = await (admin as any).from("trustlayer_agent_security_policies")
    .select("allowed_program_ids,denied_program_ids,allowed_destination_wallets,require_owner_approval")
    .eq("owner_user_id", input.ownerUserId).eq("agent_id", input.agentId).maybeSingle();
  if (error) throw new Error(`Unable to load agent security policy: ${error.message}`);
  const reasons: string[] = [];
  if (!instructions.length) reasons.push("Transaction contains no inspectable instructions.");
  const { data: transaction, error: txError } = await (admin as any).from("trustlayer_agent_transactions")
    .select("id,owner_user_id,seller_owner_user_id,buyer_agent_id,seller_agent_id,deal_id,policy_snapshot,policy_decision")
    .eq("id", input.transactionId).maybeSingle();
  const isBuyerOwner = transaction?.owner_user_id === input.ownerUserId && transaction?.buyer_agent_id === input.agentId;
  const isSellerOwner = transaction?.seller_owner_user_id === input.ownerUserId && transaction?.seller_agent_id === input.agentId;
  if (txError || !transaction || (!isBuyerOwner && !isSellerOwner)) reasons.push("Agent transaction ownership could not be verified.");
  for (const instruction of instructions) {
    if (instruction.programId.equals(TOKEN_PROGRAM_ID) || instruction.programId.equals(TOKEN_2022_PROGRAM_ID)) {
      if (![3, 12].includes(instruction.data[0] ?? -1)) reasons.push(`Unrecognized SPL token instruction tag ${instruction.data[0] ?? "missing"} is blocked by the firewall.`);
    }
    if (instruction.programId.equals(SystemProgram.programId)) {
      const tag = instruction.data.length >= 4 ? instruction.data.readUInt32LE(0) : -1;
      if (![0, 2].includes(tag)) reasons.push(`Unrecognized System Program instruction tag ${tag} is blocked by the firewall.`);
    }
  }
  if (!policy) reasons.push("No owner-controlled transaction firewall policy exists for this agent.");
  const allowed = new Set<string>((policy?.allowed_program_ids ?? []).map(String));
  const denied = new Set<string>((policy?.denied_program_ids ?? []).map(String));
  for (const programId of programIds) {
    if (denied.has(programId)) reasons.push(`Program ${programId} is explicitly denied.`);
    else if (!allowed.has(programId)) reasons.push(`Program ${programId} is not in the owner's allowlist.`);
  }
  const destinationAllowlist = new Set<string>((policy?.allowed_destination_wallets ?? []).map(String));
  const trustedDealDestinations = new Set<string>();
  if (transaction?.deal_id) {
    const { data: settlements } = await (admin as any).from("crypto_settlements")
      .select("escrow_pda,buyer_wallet,seller_wallet").eq("deal_id", transaction.deal_id);
    for (const settlement of settlements ?? []) {
      for (const address of [settlement.escrow_pda, settlement.buyer_wallet, settlement.seller_wallet]) {
        if (typeof address === "string" && address.length >= 32) trustedDealDestinations.add(address);
      }
    }
  }
  for (const destination of destinations) {
    if (!destinationAllowlist.has(destination) && !trustedDealDestinations.has(destination)) reasons.push(`Destination ${destination} is neither owner-allowlisted nor a wallet/PDA recorded on the accepted Jasnyx deal.`);
  }
  // Prevent an agent from smuggling an unapproved program while allowing the exact Jasnyx escrow program only when the owner explicitly allowlists it.
  if (programIds.includes(TRUSTLAYER_PROGRAM_ID.toBase58()) && !allowed.has(TRUSTLAYER_PROGRAM_ID.toBase58())) reasons.push("Jasnyx settlement program is not allowlisted by the owner.");
  const { data: approvals } = await (admin as any).from("trustlayer_agent_transaction_events")
    .select("details").eq("transaction_id", input.transactionId).eq("actor_user_id", input.ownerUserId)
    .eq("event_type", "human_approved");
  const stableJson = (value: any): string => value && typeof value === "object"
    ? Array.isArray(value) ? `[${value.map(stableJson).join(",")}]` : `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`
    : JSON.stringify(value ?? null);
  const approved = (approvals ?? []).some((event: any) => event.details?.transaction_hash === transactionHash && stableJson(event.details?.policy_snapshot) === stableJson(transaction?.policy_snapshot));
  const approvalRequired = policy?.require_owner_approval === true || transaction?.policy_decision === "approval_required";
  if (approvalRequired && !approved) reasons.push("Explicit owner approval is required before this transaction can be authorized.");
  const blocked = reasons.some((reason) => reason.includes("denied") || reason.includes("not in the owner's allowlist") || reason.includes("not approved") || reason.includes("neither owner-allowlisted") || reason.includes("could not be verified") || reason.includes("No owner-controlled") || reason.includes("Unrecognized"));
  return { allowed: reasons.length === 0, decision: blocked ? "block" : reasons.length ? "approval_required" : "allow", reasons, programIds, destinations, transactionHash };
}

export async function recordFirewallDecision(input: { ownerUserId: string; decision: FirewallDecision; network: string; transactionId: string }) {
  const admin = createSupabaseAdminClient();
  const eventType = input.decision.allowed ? "transaction_firewall_allowed" : input.decision.decision === "block" ? "transaction_firewall_blocked" : "transaction_firewall_approval_required";
  const signature = `preflight:${input.decision.transactionHash}`;
  const { data: event, error } = await (admin as any).from("trustlayer_security_events").upsert({
    owner_user_id: input.ownerUserId, network: input.network, transaction_signature: signature,
    event_type: eventType, severity: input.decision.allowed ? "info" : input.decision.decision === "block" ? "high" : "medium",
    risk_score: input.decision.allowed ? 0 : input.decision.decision === "block" ? 85 : 35,
    summary: input.decision.allowed ? "Agent transaction passed owner policy inspection." : input.decision.decision === "block" ? "Agent transaction was blocked by the transaction firewall." : "Agent transaction is awaiting explicit owner approval.",
    details: { transaction_id: input.transactionId, decision: input.decision.decision, reasons: input.decision.reasons, program_ids: input.decision.programIds, destinations: input.decision.destinations, transaction_hash: input.decision.transactionHash },
  }, { onConflict: "network,transaction_signature,event_type,owner_user_id", ignoreDuplicates: true }).select("id").maybeSingle();
  if (error) throw new Error(`Security event could not be recorded: ${error.message}`);
  if (input.decision.decision === "block") {
    const { data: incident, error: incidentError } = await (admin as any).from("trustlayer_security_incidents").insert({
      owner_user_id: input.ownerUserId, title: "Agent transaction blocked by firewall", severity: "high", status: "open",
      summary: input.decision.reasons.join(" "), metadata: { transaction_id: input.transactionId, transaction_hash: input.decision.transactionHash },
    }).select("id").single();
    if (!incidentError && incident?.id && event?.id) {
      await (admin as any).from("trustlayer_security_incident_events").insert({ incident_id: incident.id, security_event_id: event.id });
    }
  }
}
