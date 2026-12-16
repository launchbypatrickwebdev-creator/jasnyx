/**
 * POST /api/agent-network/matches/[matchId]/claim
 * Claim this external discovery match as a Jasnyx agent identity under the
 * current user. Required before the match can be a formal commercial
 * counterparty in negotiations / deal bridge.
 */

import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import {
  claimExternalAgentAsOwner,
  type GoalMatchSnapshot,
} from "@/lib/agents/claim-external";

export async function POST(
  _request: Request,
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
        "id, goal_id, source, protocol, external_agent_id, display_name, description, endpoint_url, capabilities, agent_card, ecosystem_connection_id, status"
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
        {
          error:
            "Only the goal owner can claim a match as their own agent, or use Invite for the external operator to claim under a different account.",
        },
        { status: 403 }
      );
    }

    if (String(match.source) === "jasnyx") {
      return NextResponse.json(
        {
          error:
            "This match is already a Jasnyx directory agent. Start a formal negotiation instead of claiming.",
        },
        { status: 400 }
      );
    }

    const result = await claimExternalAgentAsOwner({
      admin,
      userId: user.id,
      match: match as GoalMatchSnapshot,
      agentType: "seller",
    });

    return NextResponse.json({
      ok: true,
      reused: result.reused,
      agentId: result.agentId,
      linkId: result.linkId,
      note: "Identity claimed. Wallet authority and funding still require separate grants and signatures. Task results are not settlement proof.",
    });
  } catch (e) {
    console.error("[matches/claim]", e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Claim failed." },
      { status: 400 }
    );
  }
}
