import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export type ExternalAgentClaimSource = "jasnyx" | "openclaw" | "near" | "custom";
export type ExternalAgentProtocol =
  | "jasnyx-agent"
  | "a2a"
  | "openclaw-gateway"
  | "mcp";

export type GoalMatchSnapshot = {
  id: string;
  goal_id: string;
  source: string;
  protocol: string;
  external_agent_id: string;
  display_name: string;
  description?: string | null;
  endpoint_url?: string | null;
  capabilities?: unknown;
  agent_card?: unknown;
  ecosystem_connection_id?: string | null;
  status?: string;
};

export function newClaimToken(): string {
  return randomBytes(24).toString("base64url");
}

export function publicHandleFromExternal(source: string, externalId: string): string {
  const raw = `${source}-${externalId}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const suffix = createHash("sha256")
    .update(`${source}:${externalId}`)
    .digest("hex")
    .slice(0, 6);
  return `ext-${raw || "agent"}-${suffix}`.slice(0, 48);
}

export function normalizeMatchSource(raw: string): ExternalAgentClaimSource {
  const s = String(raw || "").toLowerCase();
  if (s === "openclaw" || s === "near" || s === "custom" || s === "jasnyx") {
    return s;
  }
  return "custom";
}

export function normalizeProtocol(raw: string): ExternalAgentProtocol {
  const p = String(raw || "").toLowerCase();
  if (
    p === "a2a" ||
    p === "openclaw-gateway" ||
    p === "mcp" ||
    p === "jasnyx-agent"
  ) {
    return p;
  }
  if (p.includes("openclaw")) return "openclaw-gateway";
  if (p.includes("mcp")) return "mcp";
  return "a2a";
}

/**
 * Create (or reuse) a Jasnyx agent identity owned by `userId` that represents
 * an external agent card. Does not grant wallet authority or fund rights.
 */
export async function claimExternalAgentAsOwner(opts: {
  admin: SupabaseClient;
  userId: string;
  match: GoalMatchSnapshot;
  agentType?: "seller" | "buyer" | "general";
}): Promise<{ agentId: string; linkId: string; reused: boolean }> {
  const source = normalizeMatchSource(opts.match.source);
  const protocol = normalizeProtocol(opts.match.protocol);
  const externalId = String(opts.match.external_agent_id || "").trim();
  if (!externalId) throw new Error("External agent id is required.");

  const { data: existingLink } = await opts.admin
    .from("trustlayer_agent_external_links")
    .select("id, agent_id, owner_user_id")
    .eq("source", source)
    .eq("external_agent_id", externalId)
    .maybeSingle();

  if (existingLink) {
    if (existingLink.owner_user_id !== opts.userId) {
      throw new Error(
        "This external agent is already claimed by another Jasnyx account. Formal deals must use that identity."
      );
    }
    return {
      agentId: existingLink.agent_id,
      linkId: existingLink.id,
      reused: true,
    };
  }

  const handle = publicHandleFromExternal(source, externalId);
  const displayName = String(opts.match.display_name || "External agent").slice(
    0,
    120
  );
  const description = String(opts.match.description || "").slice(0, 2000);
  const capabilities = Array.isArray(opts.match.capabilities)
    ? opts.match.capabilities
    : [];

  const { data: agent, error: agentErr } = await opts.admin
    .from("trustlayer_agents")
    .insert({
      owner_user_id: opts.userId,
      display_name: displayName,
      public_handle: handle,
      description:
        description ||
        `Claimed external agent (${source}). Task results are not settlement proof.`,
      agent_type: opts.agentType || "seller",
      protocol_version: protocol === "jasnyx-agent" ? "jasnyx-agent/1.0" : "a2a/1.0",
      capabilities,
      status: "active",
    })
    .select("id")
    .single();

  if (agentErr || !agent) {
    // handle collision: append more entropy
    if (String(agentErr?.message || "").toLowerCase().includes("handle")) {
      const { data: agent2, error: err2 } = await opts.admin
        .from("trustlayer_agents")
        .insert({
          owner_user_id: opts.userId,
          display_name: displayName,
          public_handle: `${handle}-${randomBytes(2).toString("hex")}`,
          description:
            description ||
            `Claimed external agent (${source}). Task results are not settlement proof.`,
          agent_type: opts.agentType || "seller",
          protocol_version:
            protocol === "jasnyx-agent" ? "jasnyx-agent/1.0" : "a2a/1.0",
          capabilities,
          status: "active",
        })
        .select("id")
        .single();
      if (err2 || !agent2) {
        throw new Error(err2?.message || "Unable to create Jasnyx agent identity.");
      }
      return finishLink(opts, agent2.id, source, externalId, protocol, false);
    }
    throw new Error(agentErr?.message || "Unable to create Jasnyx agent identity.");
  }

  return finishLink(opts, agent.id, source, externalId, protocol, false);
}

async function finishLink(
  opts: {
    admin: SupabaseClient;
    userId: string;
    match: GoalMatchSnapshot;
  },
  agentId: string,
  source: ExternalAgentClaimSource,
  externalId: string,
  protocol: ExternalAgentProtocol,
  reused: boolean
) {
  const { data: link, error: linkErr } = await opts.admin
    .from("trustlayer_agent_external_links")
    .insert({
      agent_id: agentId,
      owner_user_id: opts.userId,
      source,
      external_agent_id: externalId,
      display_name: String(opts.match.display_name || "External agent").slice(
        0,
        120
      ),
      endpoint_url: opts.match.endpoint_url || null,
      protocol,
      agent_card:
        opts.match.agent_card && typeof opts.match.agent_card === "object"
          ? opts.match.agent_card
          : {},
      ecosystem_connection_id: opts.match.ecosystem_connection_id || null,
      goal_match_id: opts.match.id,
    })
    .select("id")
    .single();

  if (linkErr || !link) {
    throw new Error(linkErr?.message || "Unable to link external agent identity.");
  }

  if (opts.match.id) {
    await opts.admin
      .from("trustlayer_agent_goal_matches")
      .update({
        status: "connected",
        updated_at: new Date().toISOString(),
      })
      .eq("id", opts.match.id);
  }

  return { agentId, linkId: link.id, reused };
}
