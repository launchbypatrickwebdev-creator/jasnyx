import { PublicKey } from "@solana/web3.js";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { getSolanaConnection, getSolanaNetwork } from "@/lib/network/rpc-manager";

export async function scanSecurityWallet(input: { ownerUserId: string; monitorId: string }) {
  const admin = createSupabaseAdminClient();
  const { data: monitor, error } = await (admin as any).from("trustlayer_security_wallet_monitors")
    .select("*").eq("id", input.monitorId).eq("owner_user_id", input.ownerUserId).eq("status", "active").maybeSingle();
  if (error || !monitor) throw new Error("Active wallet monitor not found.");
  if (String(monitor.network) !== `solana-${getSolanaNetwork()}`) throw new Error("Wallet monitor belongs to a different Solana cluster.");
  const wallet = new PublicKey(String(monitor.wallet_address));
  const connection = getSolanaConnection();
  const signatures = await connection.getSignaturesForAddress(wallet, { limit: 100, ...(monitor.last_scanned_signature ? { until: monitor.last_scanned_signature } : {}) }, "confirmed");
  const transactions = signatures.length
    ? await connection.getParsedTransactions(signatures.map((entry) => entry.signature), { commitment: "confirmed", maxSupportedTransactionVersion: 0 })
    : [];
  let recorded = 0;
  for (let index = 0; index < signatures.length; index += 1) {
    const entry = signatures[index];
    if (entry.signature === monitor.last_scanned_signature) continue;
    const tx = transactions[index];
    if (!tx) continue;
    const accountKeys = tx.transaction.message.accountKeys.map((key) => key.pubkey.toBase58());
    const involved = accountKeys.includes(wallet.toBase58());
    if (!involved) continue;
    const parsedInstructions = tx.transaction.message.instructions.map((instruction: any) => ({ program: instruction.program || "unknown", parsed: instruction.parsed ?? null, programId: instruction.programId?.toBase58?.() ?? null }));
    const outgoing = parsedInstructions.filter((instruction) => String(instruction.parsed?.type || "").toLowerCase().startsWith("transfer") && (instruction.parsed?.info?.source === wallet.toBase58() || instruction.parsed?.info?.authority === wallet.toBase58()));
    const failed = Boolean(tx.meta?.err);
    if (!failed && outgoing.length === 0) continue;
    const severity = failed ? "medium" : "high";
    const eventType = failed ? "monitored_transaction_failed" : "wallet_outflow_observed";
    const { data: event, error: eventError } = await (admin as any).from("trustlayer_security_events").upsert({
      owner_user_id: input.ownerUserId, monitor_id: monitor.id, network: `solana-${getSolanaNetwork()}`,
      transaction_signature: entry.signature, event_type: eventType, severity, risk_score: failed ? 45 : 75,
      summary: failed ? "A failed transaction involving a monitored wallet was observed." : "An outgoing transfer from a monitored wallet was observed.",
      details: { wallet: wallet.toBase58(), slot: entry.slot, err: tx.meta?.err ?? null, outgoingTransfers: outgoing.map((instruction) => instruction.parsed?.info ?? {}), programs: parsedInstructions.map((instruction) => instruction.programId) },
    }, { onConflict: "network,transaction_signature,event_type,owner_user_id", ignoreDuplicates: true }).select("id").maybeSingle();
    if (eventError) throw new Error(`Security event persistence failed: ${eventError.message}`);
    if (event?.id) {
      recorded += 1;
      const { data: incident } = await (admin as any).from("trustlayer_security_incidents").insert({
        owner_user_id: input.ownerUserId, title: failed ? "Monitored wallet transaction failed" : "Monitored wallet outgoing transfer",
        severity, status: "open", summary: failed ? "A failed transaction was observed on a monitored wallet." : "An outgoing transfer was observed; review the destination and authorization context.",
        metadata: { monitorId: monitor.id, signature: entry.signature, wallet: wallet.toBase58() },
      }).select("id").single();
      if (incident?.id) await (admin as any).from("trustlayer_security_incident_events").insert({ incident_id: incident.id, security_event_id: event.id });
    }
  }
  const newest = signatures[0];
  const unresolvedTransactions = signatures.some((entry, index) => !transactions[index] && entry.signature !== monitor.last_scanned_signature);
  await (admin as any).from("trustlayer_security_wallet_monitors").update({
    last_scanned_signature: unresolvedTransactions ? monitor.last_scanned_signature : newest?.signature ?? monitor.last_scanned_signature,
    last_scanned_slot: unresolvedTransactions ? monitor.last_scanned_slot : newest?.slot ?? monitor.last_scanned_slot,
    last_scanned_at: new Date().toISOString(),
  }).eq("id", monitor.id);
  return { monitorId: monitor.id, scanned: signatures.length, eventsRecorded: recorded, complete: !unresolvedTransactions, latestSignature: unresolvedTransactions ? monitor.last_scanned_signature ?? null : newest?.signature ?? monitor.last_scanned_signature ?? null };
}
