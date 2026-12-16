import { randomUUID } from "node:crypto";
import { assertSafeRemoteUrl, fetchExternalJson } from "./security";
import type { A2AAgentCard, ExternalAgentSummary } from "./types";

function cardUrl(input: string): string {
  const url = new URL(input);
  if (/\.json$/i.test(url.pathname)) return url.toString();
  return new URL("/.well-known/agent-card.json", url.origin).toString();
}

export async function discoverA2AAgent(input: string, bearerToken?: string | null): Promise<ExternalAgentSummary> {
  const cardEndpoint = cardUrl(input);
  await assertSafeRemoteUrl(cardEndpoint);
  const headers: HeadersInit = bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {};
  const card = await fetchExternalJson(cardEndpoint, headers) as A2AAgentCard;
  const interfaces = Array.isArray(card.supportedInterfaces) ? card.supportedInterfaces : [];
  const selected = interfaces.find((item) => String(item.protocolBinding ?? "").toLowerCase().includes("jsonrpc"));
  if (interfaces.length > 0 && !selected) throw new Error("This A2A agent does not advertise the JSON-RPC transport supported by this Jasnyx adapter.");
  const endpoint = String(selected?.url ?? card.url ?? "");
  if (!endpoint) throw new Error("A2A Agent Card does not declare a service endpoint URL.");
  await assertSafeRemoteUrl(endpoint);
  const protocolVersion = String(selected?.protocolVersion ?? card.protocolVersion ?? "0.3");
  if (!/^(0\.3|1\.0)(\.\d+)?$/.test(protocolVersion)) throw new Error(`A2A protocol version ${protocolVersion} is not supported by this adapter. Supported versions are 0.3 and 1.0.`);
  const skills = Array.isArray(card.skills) ? card.skills : [];
  const capabilities = skills.flatMap((skill) => [skill.name, ...(Array.isArray(skill.tags) ? skill.tags : [])])
    .filter((value): value is string => typeof value === "string").map((value) => value.trim()).filter(Boolean).slice(0, 40);
  return {
    externalAgentId: String(card.name ?? cardEndpoint).slice(0, 240),
    displayName: String(card.name ?? "External A2A agent").slice(0, 160),
    description: typeof card.description === "string" ? card.description.slice(0, 3000) : null,
    endpointUrl: endpoint,
    capabilities,
    protocol: "a2a",
    protocolVersion,
    card: { ...(card as Record<string, unknown>), jasnyxA2AProtocolVersion: protocolVersion },
  };
}

async function a2aRpc(endpoint: string, method: string, params: Record<string, unknown>, token?: string | null, protocolVersion = "1.0") {
  await assertSafeRemoteUrl(endpoint);
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json", "A2A-Version": protocolVersion };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(endpoint, {
    method: "POST", headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({ jsonrpc: "2.0", id: randomUUID(), method, params }),
  });
  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (contentLength > 1_000_000) throw new Error("A2A response exceeded the 1 MB task-response limit.");
  const raw = await response.text();
  if (raw.length > 1_000_000) throw new Error("A2A response exceeded the 1 MB task-response limit.");
  let body: Record<string, unknown> | null = null;
  try { const parsed = JSON.parse(raw); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>; } catch { /* handled as invalid response below */ }
  if (!response.ok || !body || body.error) {
    const detail = body?.error && typeof body.error === "object" ? String((body.error as Record<string, unknown>).message ?? "") : "";
    throw new Error(detail || `A2A request failed (HTTP ${response.status}).`);
  }
  return (body.result && typeof body.result === "object" ? body.result : body) as Record<string, unknown>;
}

export async function sendA2ATask(input: {
  endpointUrl: string; token?: string | null; message: string; contextId?: string; idempotencyKey?: string; protocolVersion?: string;
}) {
  const version = input.protocolVersion ?? "1.0";
  const metadata = { ...(input.contextId ? { jasnyxContextId: input.contextId } : {}), ...(input.idempotencyKey ? { jasnyxRequestId: input.idempotencyKey } : {}) };
  if (version.startsWith("1.")) {
    return a2aRpc(input.endpointUrl, "SendMessage", {
      message: { messageId: randomUUID(), role: "ROLE_USER", parts: [{ text: input.message }] },
      configuration: { acceptedOutputModes: ["text/plain", "application/json"] },
      ...(Object.keys(metadata).length ? { metadata } : {}),
    }, input.token, version);
  }
  return a2aRpc(input.endpointUrl, "message/send", {
    message: { messageId: randomUUID(), kind: "message", role: "user", parts: [{ kind: "text", text: input.message }] },
    configuration: { acceptedOutputModes: ["text/plain", "application/json"], blocking: false },
    ...(Object.keys(metadata).length ? { metadata } : {}),
  }, input.token, version);
}

export async function getA2ATask(input: { endpointUrl: string; token?: string | null; taskId: string; protocolVersion?: string }) {
  const version = input.protocolVersion ?? "1.0";
  return version.startsWith("1.")
    ? a2aRpc(input.endpointUrl, "GetTask", { id: input.taskId, historyLength: 10 }, input.token, version)
    : a2aRpc(input.endpointUrl, "tasks/get", { id: input.taskId, historyLength: 10 }, input.token, version);
}
