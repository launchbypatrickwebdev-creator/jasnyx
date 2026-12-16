import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";

export const dynamic = "force-dynamic";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await createSupabaseServerClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("tl_agent_revoke_external_connection", { p_owner_user_id: user.id, p_connection_id: id });
  if (error || data !== true) {
    const message = error?.message ?? "Unable to revoke connection.";
    const missingMigration = /does not exist|schema cache|could not find the function/i.test(message);
    return NextResponse.json({ error: missingMigration ? "Agent connector migration is not applied. Apply 202611170001_jasnyx_agent_connectors.sql, then retry." : message }, { status: missingMigration ? 503 : 404 });
  }
  return NextResponse.json({ revoked: true, connectionId: id });
}
