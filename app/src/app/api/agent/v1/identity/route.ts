import { NextResponse } from "next/server";
import { requireJasnyxExternalAgent } from "@/lib/agents/external-auth";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const result = await requireJasnyxExternalAgent(request, "identity:read");
  if ("response" in result) return result.response;
  return NextResponse.json({ protocol: "jasnyx-agent/1.0", connection: { id: result.auth.connection_id, connector: result.auth.connector, externalAgentId: result.auth.external_agent_id, displayName: result.auth.display_name, scopes: result.auth.scopes }, agent: result.auth.agent, authority: { ownerDelegated: true, walletSignatureRequired: true, settlementExecutionAllowed: false } });
}
