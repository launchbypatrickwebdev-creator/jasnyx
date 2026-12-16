/**
 * One-off: create partner + API key.
 * Usage (from project root, with env loaded):
 *   node scripts/bootstrap-partner.mjs "Demo Marketplace" test
 */
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "crypto";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const name = process.argv[2] || "Demo Partner";
const env = process.argv[3] === "live" ? "live" : "test";
const secret = randomBytes(24).toString("base64url");
const prefix = `tl_${env}_${randomBytes(8).toString("hex")}`;
const secretHash = createHash("sha256").update(secret, "utf8").digest("hex");
const fullKey = `${prefix}.${secret}`;

const sb = createClient(url, key, { auth: { persistSession: false } });

const { data: partner, error: e1 } = await sb
  .from("api_partners")
  .insert({ name })
  .select("id, name")
  .single();
if (e1) throw e1;

const { error: e2 } = await sb.from("api_credentials").insert({
  partner_id: partner.id,
  key_prefix: prefix,
  secret_hash: secretHash,
  environment: env,
  scopes: ["deals:read", "deals:create", "users:link", "events:read", "webhooks:manage"],
});
if (e2) throw e2;

console.log("Partner:", partner.id, partner.name);
console.log("API key (show once):", fullKey);
console.log("Store the key securely. Secret is not recoverable.");
