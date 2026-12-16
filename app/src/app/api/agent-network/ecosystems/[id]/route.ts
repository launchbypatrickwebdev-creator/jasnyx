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
  const { data, error } = await admin.from("trustlayer_agent_ecosystem_connections")
    .update({ status: "revoked", auth_ciphertext: null, updated_at: new Date().toISOString() })
    .eq("id", id).eq("owner_user_id", user.id).select("id").maybeSingle();
  if (error || !data) return NextResponse.json({ error: "Ecosystem connection not found." }, { status: 404 });
  return NextResponse.json({ revoked: true, id });
}
