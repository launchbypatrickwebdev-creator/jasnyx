/**
 * node scripts/create-partner-invite.mjs <partner_uuid> [email] [role]
 * Requires NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SITE_URL
 */
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "crypto";

const partnerId = process.argv[2];
const email = process.argv[3] || null;
const role = process.argv[4] || "developer";
if (!partnerId) {
  console.error("Usage: node scripts/create-partner-invite.mjs <partner_id> [email] [role]");
  process.exit(1);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const site = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
if (!url || !key) {
  console.error("Need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const raw = randomBytes(32).toString("base64url");
const token_hash = createHash("sha256").update(raw, "utf8").digest("hex");
const expires_at = new Date(Date.now() + 14 * 864e5).toISOString();

const admin = createClient(url, key, { auth: { persistSession: false } });
const { data, error } = await admin
  .from("partner_invites")
  .insert({
    partner_id: partnerId,
    token_hash,
    email: email ? email.toLowerCase() : null,
    role,
    partner_only: true,
    expires_at,
  })
  .select("id")
  .single();

if (error) {
  console.error(error);
  process.exit(1);
}

const invite_url = `${site}/login?partner_invite=${encodeURIComponent(raw)}&next=${encodeURIComponent("/partner")}`;
console.log("Invite id:", data.id);
console.log("Invite URL (show once):\n", invite_url);
