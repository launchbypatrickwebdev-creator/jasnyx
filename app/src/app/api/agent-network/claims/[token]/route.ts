/**
 * GET  /api/agent-network/claims/[token]  — public-ish preview (auth optional)
 * POST /api/agent-network/claims/[token]  — accept claim under current user
 */

import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import {
  claimExternalAgentAsOwner,
  type GoalMatchSnapshot,
} from "@/lib/agents/claim-external";

function validToken(t: string) {
  return /^[A-Za-z0-9_-]{24,64}$/.test(t);
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    if (!validToken(token || "")) {
      return NextResponse.json({ error: "Invalid token." }, { status: 400 });
    }

    const admin = createSupabaseAdminClient();
    const { data: invite, error } = await admin
      .from("trustlayer_agent_claim_invites")
      .select(
        "id, display_name, description, source, protocol, external_agent_id, endpoint_url, status, expires_at, claimed_agent_id"
      )
      .eq("token", token)
      .maybeSingle();

    if (error || !invite) {
      return NextResponse.json({ error: "Invite not found." }, { status: 404 });
    }

    const expired =
      invite.status === "pending" &&
      invite.expires_at &&
      new Date(invite.expires_at).getTime() < Date.now();

    return NextResponse.json({
      displayName: invite.display_name,
      description: invite.description,
      source: invite.source,
      protocol: invite.protocol,
      externalAgentId: invite.external_agent_id,
      endpointUrl: invite.endpoint_url,
      status: expired ? "expired" : invite.status,
      expiresAt: invite.expires_at,
      claimedAgentId: invite.claimed_agent_id,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Unable to load invite." },
      { status: 400 }
    );
  }
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    if (!validToken(token || "")) {
      return NextResponse.json({ error: "Invalid token." }, { status: 400 });
    }

    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Sign in to claim this agent." }, { status: 401 });
    }

    const admin = createSupabaseAdminClient();
    const { data: invite, error } = await admin
      .from("trustlayer_agent_claim_invites")
      .select("*")
      .eq("token", token)
      .maybeSingle();

    if (error || !invite) {
      return NextResponse.json({ error: "Invite not found." }, { status: 404 });
    }

    if (invite.status === "revoked") {
      return NextResponse.json({ error: "This invite was revoked." }, { status: 410 });
    }
    if (invite.status === "claimed") {
      return NextResponse.json({
        ok: true,
        reused: true,
        agentId: invite.claimed_agent_id,
        note: "Already claimed.",
      });
    }
    if (
      invite.status !== "pending" ||
      (invite.expires_at && new Date(invite.expires_at).getTime() < Date.now())
    ) {
      await admin
        .from("trustlayer_agent_claim_invites")
        .update({ status: "expired", updated_at: new Date().toISOString() })
        .eq("id", invite.id)
        .eq("status", "pending");
      return NextResponse.json({ error: "This invite has expired." }, { status: 410 });
    }

    if (invite.invited_by_user_id === user.id) {
      return NextResponse.json(
        {
          error:
            "Claim this invite under the external operator's Jasnyx account, not the goal owner's account. Use “Claim as my agent” on the match if you operate the agent yourself.",
        },
        { status: 400 }
      );
    }

    const matchSnapshot: GoalMatchSnapshot = {
      id: invite.match_id || invite.id,
      goal_id: invite.goal_id || "",
      source: invite.source,
      protocol: invite.protocol,
      external_agent_id: invite.external_agent_id,
      display_name: invite.display_name,
      description: invite.description,
      endpoint_url: invite.endpoint_url,
      capabilities: invite.capabilities,
      agent_card: invite.agent_card,
    };

    const result = await claimExternalAgentAsOwner({
      admin,
      userId: user.id,
      match: matchSnapshot,
      agentType: "seller",
    });

    await admin
      .from("trustlayer_agent_claim_invites")
      .update({
        status: "claimed",
        claimed_by_user_id: user.id,
        claimed_agent_id: result.agentId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", invite.id)
      .eq("status", "pending");

    if (invite.match_id) {
      await admin
        .from("trustlayer_agent_goal_matches")
        .update({
          status: "connected",
          updated_at: new Date().toISOString(),
        })
        .eq("id", invite.match_id);
    }

    return NextResponse.json({
      ok: true,
      reused: result.reused,
      agentId: result.agentId,
      linkId: result.linkId,
      note: "Registered under your Jasnyx account. Formal negotiation can now use this agent as counterparty. Funding still requires wallet grants and signatures.",
    });
  } catch (e) {
    console.error("[claims/accept]", e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Claim failed." },
      { status: 400 }
    );
  }
}
