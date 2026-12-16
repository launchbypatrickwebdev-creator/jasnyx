import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const { id } = await params;
  try {
    const body = await request.json();
    const status = String(body.status || "");
    if (!["investigating", "contained", "resolved", "false_positive"].includes(status)) return NextResponse.json({ error: "Invalid incident status." }, { status: 400 });
    const admin = createSupabaseAdminClient();
    const { data, error } = await (admin as any).from("trustlayer_security_incidents").update({
      status, resolved_at: ["resolved", "false_positive"].includes(status) ? new Date().toISOString() : null,
    }).eq("id", id).eq("owner_user_id", user.id).select("*").maybeSingle();
    if (error || !data) return NextResponse.json({ error: "Security incident not found or could not be updated." }, { status: 404 });
    return NextResponse.json({ incident: data });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Incident update failed." }, { status: 400 });
  }
}
