import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function isPrivateIPv4(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return true;
  return p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224
    || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31)
    || (p[0] === 192 && (p[1] === 168 || (p[1] === 0 && p[2] <= 2) || (p[1] === 88 && p[2] === 99)))
    || (p[0] === 198 && (p[1] === 18 || p[1] === 19 || (p[1] === 51 && p[2] === 100)))
    || (p[0] === 203 && p[1] === 0 && p[2] === 113)
    || (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
}

function isPrivateIPv6(ip: string): boolean {
  const value = ip.toLowerCase().split("%")[0];
  const firstHextet = Number.parseInt(value.split(":")[0] || "0", 16);
  return value === "::" || value === "::1" || firstHextet < 0x2000 || firstHextet >= 0x4000
    || value.startsWith("2001:db8:") || value.startsWith("2001:10:");
}

export async function assertSafeRemoteUrl(raw: string, allowedProtocols: string[] = ["https:"]): Promise<URL> {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("Enter a valid external endpoint URL."); }
  if (!allowedProtocols.includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error("External endpoints must use an allowed secure protocol and cannot contain embedded credentials or fragments.");
  }
  const host = url.hostname.toLowerCase();
  if (["localhost", "localhost.localdomain", "metadata.google.internal"].includes(host) || host.endsWith(".localhost") || host.endsWith(".local")) {
    throw new Error("Local and metadata-service endpoints are not permitted.");
  }
  const family = isIP(host);
  if (family === 4 && isPrivateIPv4(host)) throw new Error("Private or reserved IP addresses are not permitted.");
  if (family === 6 && isPrivateIPv6(host)) throw new Error("Private or reserved IP addresses are not permitted.");
  if (!family) {
    let addresses: Array<{ address: string; family: number }>;
    try { addresses = await lookup(host, { all: true, verbatim: true }); }
    catch { throw new Error("The external endpoint hostname could not be resolved."); }
    if (!Array.isArray(addresses) || addresses.length === 0) throw new Error("The external endpoint hostname could not be resolved.");
    for (const address of addresses) {
      if ((address.family === 4 && isPrivateIPv4(address.address)) || (address.family === 6 && isPrivateIPv6(address.address))) {
        throw new Error("External endpoint resolves to a private or reserved network address.");
      }
    }
  }
  return url;
}

function encryptionKey(): Buffer {
  const raw = process.env.JASNYX_AGENT_CONNECTOR_ENCRYPTION_KEY;
  if (!raw) throw new Error("JASNYX_AGENT_CONNECTOR_ENCRYPTION_KEY is not configured.");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("JASNYX_AGENT_CONNECTOR_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  return key;
}

export function encryptConnectorSecret(secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptConnectorSecret(value: string | null): string | null {
  if (!value) return null;
  const [version, ivText, tagText, dataText] = value.split(".");
  if (version !== "v1" || !ivText || !tagText || !dataText) throw new Error("Stored connector credential format is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataText, "base64url")), decipher.final()]).toString("utf8");
}

export async function fetchExternalJson(url: string, headers: HeadersInit = {}): Promise<Record<string, unknown>> {
  await assertSafeRemoteUrl(url);
  const response = await fetch(url, { headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`External endpoint returned HTTP ${response.status}.`);
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("json")) throw new Error("External endpoint did not return JSON.");
  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (contentLength > 2_000_000) throw new Error("External endpoint response exceeded the 2 MB discovery limit.");
  const text = await response.text();
  if (text.length > 2_000_000) throw new Error("External endpoint response exceeded the 2 MB discovery limit.");
  let body: unknown;
  try { body = JSON.parse(text); } catch { throw new Error("External endpoint returned invalid JSON."); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("External endpoint returned an invalid JSON object.");
  return body as Record<string, unknown>;
}
