import { randomUUID } from "node:crypto";
import { assertSafeRemoteUrl } from "./security";

export type McpToolSummary = { name: string; description?: string; inputSchema?: unknown; annotations?: Record<string, unknown> };
const CLIENT_INFO = { name: "Jasnyx", version: "1.0.0" };
const MODERN_VERSION = "2026-07-28";
const LEGACY_VERSION = "2025-11-25";

type McpResponse = { status: number; payload: Record<string, unknown> | null; sessionId: string | null; raw: string };

function parsePayload(text: string): Record<string, unknown> | null {
  if (!text.trim()) return null;
  let json = text.trim();
  if (json.startsWith("data:")) {
    json = json.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).filter(Boolean).at(-1) ?? "";
  } else if (json.includes("\ndata:")) {
    json = json.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).filter(Boolean).at(-1) ?? "";
  }
  if (!json) return null;
  try { const parsed = JSON.parse(json); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null; }
  catch { return null; }
}

async function postMcp(url: string, body: Record<string, unknown>, token?: string | null, protocolVersion = LEGACY_VERSION, sessionId?: string | null, method?: string): Promise<McpResponse> {
  await assertSafeRemoteUrl(url);
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": protocolVersion };
  if (method) headers["Mcp-Method"] = method;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;
  const response = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000) });
  const raw = await response.text();
  if (raw.length > 1_000_000) throw new Error("MCP response exceeded the 1 MB discovery limit.");
  const payload = parsePayload(raw);
  return { status: response.status, payload, sessionId: response.headers.get("Mcp-Session-Id") ?? sessionId ?? null, raw };
}

function extractTools(payload: Record<string, unknown> | null): McpToolSummary[] {
  const tools = Array.isArray((payload?.result as Record<string, unknown> | undefined)?.tools)
    ? (payload!.result as { tools: McpToolSummary[] }).tools : [];
  return tools.filter((tool) => tool && typeof tool.name === "string").slice(0, 500);
}

function isRecognizedModernError(response: McpResponse): boolean {
  const error = response.payload?.error as Record<string, unknown> | undefined;
  if (!error) return false;
  const code = Number(error.code);
  const message = String(error.message ?? "").toLowerCase();
  return (Number.isFinite(code) && code <= -32000 && code >= -32099)
    || message.includes("unsupported protocol version")
    || message.includes("header mismatch")
    || message.includes("missing required client capability");
}

async function listModernTools(url: string, token?: string | null): Promise<McpResponse> {
  const id = randomUUID();
  return postMcp(url, {
    jsonrpc: "2.0", id, method: "tools/list",
    params: { _meta: {
      "io.modelcontextprotocol/protocolVersion": MODERN_VERSION,
      "io.modelcontextprotocol/clientInfo": CLIENT_INFO,
      "io.modelcontextprotocol/clientCapabilities": {},
    } },
  }, token, MODERN_VERSION, null, "tools/list");
}

async function listLegacyTools(url: string, token?: string | null) {
  const init = await postMcp(url, {
    jsonrpc: "2.0", id: randomUUID(), method: "initialize",
    params: { protocolVersion: LEGACY_VERSION, capabilities: {}, clientInfo: CLIENT_INFO },
  }, token, LEGACY_VERSION, null, "initialize");
  if (init.status < 200 || init.status >= 300 || init.payload?.error) throw new Error(String((init.payload?.error as Record<string, unknown> | undefined)?.message ?? `MCP initialize failed (HTTP ${init.status}).`));
  const sessionId = init.sessionId;
  try {
    const initialized = await postMcp(url, { jsonrpc: "2.0", method: "notifications/initialized" }, token, LEGACY_VERSION, sessionId, "notifications/initialized");
    if (initialized.status < 200 || initialized.status >= 300) throw new Error(`MCP initialized notification failed (HTTP ${initialized.status}).`);
    const tools = await postMcp(url, { jsonrpc: "2.0", id: randomUUID(), method: "tools/list", params: {} }, token, LEGACY_VERSION, sessionId, "tools/list");
    if (tools.status < 200 || tools.status >= 300 || tools.payload?.error) throw new Error(String((tools.payload?.error as Record<string, unknown> | undefined)?.message ?? `MCP tools/list failed (HTTP ${tools.status}).`));
    return { serverInfo: (init.payload?.result as Record<string, unknown> | undefined)?.serverInfo ?? null, tools: extractTools(tools.payload), protocolVersion: LEGACY_VERSION };
  } finally {
    if (sessionId) {
      try { await fetch(url, { method: "DELETE", headers: { "Mcp-Session-Id": sessionId, "MCP-Protocol-Version": LEGACY_VERSION, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, redirect: "error", signal: AbortSignal.timeout(5_000) }); } catch { /* Session cleanup is best-effort. */ }
    }
  }
}

export async function listMcpTools(url: string, token?: string | null): Promise<{ serverInfo: unknown; tools: McpToolSummary[]; protocolVersion: string }> {
  const modern = await listModernTools(url, token);
  if (modern.status >= 200 && modern.status < 300 && modern.payload && !modern.payload.error) {
    return { serverInfo: null, tools: extractTools(modern.payload), protocolVersion: MODERN_VERSION };
  }
  if (modern.status >= 200 && modern.status < 300 && !modern.payload) throw new Error("MCP server returned an empty or unrecognized tools/list response.");
  if (isRecognizedModernError(modern)) {
    const error = modern.payload?.error as Record<string, unknown>;
    const data = error.data as Record<string, unknown> | undefined;
    const supported = Array.isArray(data?.supportedVersions) ? data!.supportedVersions as unknown[] : [];
    if (supported.some((v) => String(v) === LEGACY_VERSION)) return listLegacyTools(url, token);
    throw new Error(String(error.message ?? "MCP server rejected the supported modern protocol version."));
  }
  // Per the MCP compatibility guidance, only unrecognized/empty legacy-style
  // HTTP failures fall back to the initialize handshake.
  if ([400, 404, 405].includes(modern.status)) return listLegacyTools(url, token);
  throw new Error(String((modern.payload?.error as Record<string, unknown> | undefined)?.message ?? `MCP tools/list failed (HTTP ${modern.status}).`));
}
