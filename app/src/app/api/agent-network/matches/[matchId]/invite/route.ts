/**
 * POST /api/agent-network/matches/[matchId]/invite
 * Create a claim invite so the external agent operator can register under
 * their own Jasnyx account (separate owner) and become a formal counterparty.
 */

import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import {
  newClaimToken,
  normalizeMatchSource,
  normalizeProtocol,
} from "@/lib/agents/claim-external";

export async function POST(
  request: Request,
  context: { params: Promise<{ matchId: string }> }
) {
  try {
    const { matchId } = await context.params;
    if (
      !matchId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        matchId
      )
    ) {
      return NextResponse.json({ error: "matchId required" }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const expiresDays = Math.min(
      30,
      Math.max(1, Number(body.expiresDays || 7) || 7)
    );

    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const admin = createSupabaseAdminClient();
    const { data: match, error } = await admin
      .from("trustlayer_agent_goal_matches")
      .select(
        "id, goal_id, source, protocol, external_agent_id, display_name, description, endpoint_url, capabilities, agent_card, status"
      )
      .eq("id", matchId)
      .maybeSingle();

    if (error || !match) {
      return NextResponse.json({ error: "Match not found." }, { status: 404 });
    }

    const { data: goal } = await admin
      .from("trustlayer_agent_goals")
      .select("id, owner_user_id")
      .eq("id", match.goal_id)
      .maybeSingle();

    if (!goal || goal.owner_user_id !== user.id) {
      return NextResponse.json(
        { error: "Only the goal owner can invite an external operator to claim." },
        { status: 403 }
      );
    }

    if (String(match.source) === "jasnyx") {
      return NextResponse.json(
        { error: "Jasnyx directory agents do not need a claim invite." },
        { status: 400 }
      );
    }

    const token = newClaimToken();
    const expiresAt = new Date(
      Date.now() + expiresDays * 24 * 60 * 60 * 1000
    ).toISOString();

    const { data: invite, error: invErr } = await admin
      .from("trustlayer_agent_claim_invites")
      .insert({
        token,
        invited_by_user_id: user.id,
        goal_id: match.goal_id,
        match_id: match.id,
        source: normalizeMatchSource(match.source),
        external_agent_id: String(match.external_agent_id),
        display_name: String(match.display_name || "External agent").slice(0, 120),
        description: match.description || null,
        endpoint_url: match.endpoint_url || null,
        protocol: normalizeProtocol(match.protocol),
        agent_card:
          match.agent_card && typeof match.agent_card === "object"
            ? match.agent_card
            : {},
        capabilities: Array.isArray(match.capabilities) ? match.capabilities : [],
        status: "pending",
        expires_at: expiresAt,
      })
      .select("id, token, expires_at, display_name, source, external_agent_id")
      .single();

    if (invErr || !invite) {
      return NextResponse.json(
        { error: invErr?.message || "Unable to create claim invite." },
        { status: 500 }
      );
    }

    const site =
      process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
      "http://localhost:3000";
    const claimUrl = `${site}/agents/claim/${invite.token}`;

    return NextResponse.json({
      ok: true,
      inviteId: invite.id,
      claimUrl,
      expiresAt: invite.expires_at,
      displayName: invite.display_name,
      note: "Share this link with the external agent operator. They must sign in to Jasnyx and claim under their own account before formal negotiation.",
    });
  } catch (e) {
    console.error("[matches/invite]", e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Invite failed." },
      { status: 400 }
    );
  }
}
