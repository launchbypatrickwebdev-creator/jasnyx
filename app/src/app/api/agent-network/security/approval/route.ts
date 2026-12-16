import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { getSolanaNetwork } from "@/lib/network/rpc-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const body = await request.json();
    const transactionId = String(body.transactionId || "");
    const transactionHash = String(body.transactionHash || "");
    if (!transactionId || !/^[a-f0-9]{64}$/.test(transactionHash)) return NextResponse.json({ error: "transactionId and a valid inspected transactionHash are required." }, { status: 400 });
    const admin = createSupabaseAdminClient();
    const { data: tx, error } = await (admin as any).from("trustlayer_agent_transactions")
      .select("id,owner_user_id,seller_owner_user_id,buyer_agent_id,seller_agent_id,status,policy_snapshot,policy_decision")
      .eq("id", transactionId).maybeSingle();
    if (error || !tx) return NextResponse.json({ error: "Agent transaction not found." }, { status: 404 });
    const isBuyerOwner = tx.owner_user_id === user.id;
    const isSellerOwner = tx.seller_owner_user_id === user.id;
    if (!isBuyerOwner && !isSellerOwner) return NextResponse.json({ error: "Only a transaction party owner may approve execution." }, { status: 403 });
    if (!["agreed", "accepted", "funding_pending", "funded", "in_progress", "evidence_submitted"].includes(String(tx.status))) return NextResponse.json({ error: "Owner approval is available only for an active agreed transaction." }, { status: 409 });
    const agentId = isBuyerOwner ? tx.buyer_agent_id : tx.seller_agent_id;
    const { data: policy } = await (admin as any).from("trustlayer_agent_security_policies")
      .select("id,require_owner_approval").eq("owner_user_id", user.id).eq("agent_id", agentId).maybeSingle();
    if (!policy) return NextResponse.json({ error: "Create a security policy for this agent before approving execution." }, { status: 409 });
    const { data: existing } = await (admin as any).from("trustlayer_agent_transaction_events")
      .select("id").eq("transaction_id", transactionId).eq("actor_user_id", user.id).eq("event_type", "human_approved").limit(1).maybeSingle();
    if (existing) {
      const { data: prior } = await (admin as any).from("trustlayer_agent_transaction_events").select("id").eq("transaction_id", transactionId).eq("actor_user_id", user.id).eq("event_type", "human_approved").contains("details", { transaction_hash: transactionHash }).limit(1).maybeSingle();
      if (prior) return NextResponse.json({ approved: true, alreadyApproved: true });
    }
    const { data: inspectedEvent } = await (admin as any).from("trustlayer_security_events")
      .select("id,details").eq("owner_user_id", user.id).eq("network", `solana-${getSolanaNetwork()}`)
      .eq("transaction_signature", `preflight:${transactionHash}`).eq("event_type", "transaction_firewall_approval_required").maybeSingle();
    if (!inspectedEvent || inspectedEvent.details?.transaction_id !== transactionId) return NextResponse.json({ error: "This exact transaction has not passed firewall inspection." }, { status: 409 });
    const { error: insertError } = await (admin as any).from("trustlayer_agent_transaction_events").insert({
      transaction_id: transactionId, actor_user_id: user.id, event_type: "human_approved",
      details: { policy_snapshot: tx.policy_snapshot ?? null, transaction_hash: transactionHash, security_policy_id: policy.id, approved_at: new Date().toISOString(), approval_source: "jasnyx_security_approval_api" },
    });
    if (insertError) return NextResponse.json({ error: "Unable to record owner approval." }, { status: 500 });
    return NextResponse.json({ approved: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Approval could not be recorded." }, { status: 400 });
  }
}
