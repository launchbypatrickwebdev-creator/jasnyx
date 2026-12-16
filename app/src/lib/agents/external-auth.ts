import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";

export type JasnyxExternalAgentAuth = {
  connection_id: string;
  owner_user_id: string;
  agent_id: string;
  connector: "openclaw" | "near" | "custom";
  external_agent_id: string | null;
  display_name: string;
  scopes: string[];
  agent: {
    id: string;
    display_name: string;
    public_handle: string;
    description: string | null;
    agent_type: string;
    protocol_version: string;
    capabilities: unknown[];
    status: string;
  };
};

export function extractJasnyxExternalAgentTokenHash(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(jxag_[A-Za-z0-9_-]{32,})$/i.exec(header.trim());
  return match ? createHash("sha256").update(match[1]).digest("hex") : null;
}

export async function requireJasnyxExternalAgent(
  request: Request,
  requiredScope?: string
): Promise<{ auth: JasnyxExternalAgentAuth; tokenHash: string } | { response: NextResponse }> {
  const tokenHash = extractJasnyxExternalAgentTokenHash(request);
  if (!tokenHash) {
    return { response: NextResponse.json({ error: "A valid Jasnyx agent bearer credential is required." }, { status: 401 }) };
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("tl_agent_external_authenticate", { p_token_hash: tokenHash });
  if (error || !data) {
    const message = error?.message ?? "Invalid agent credential.";
    const status = /rate limit/i.test(message) ? 429 : 401;
    return { response: NextResponse.json({ error: status === 429 ? "Agent API rate limit exceeded. Retry shortly." : "Agent credential is invalid, expired or revoked." }, { status }) };
  }

  const auth = data as JasnyxExternalAgentAuth;
  if (requiredScope && !auth.scopes?.includes(requiredScope)) {
    return { response: NextResponse.json({ error: `This connection is not authorized for ${requiredScope}.` }, { status: 403 }) };
  }
  return { auth, tokenHash };
}
