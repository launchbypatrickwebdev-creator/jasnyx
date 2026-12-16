import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { assertSafeRemoteUrl } from "./security";

type GatewayFrame = Record<string, unknown>;
export type OpenClawCredentials = {
  version: 1;
  gatewayToken: string;
  device: { deviceId: string; publicKey: string; privateKeyPem: string };
  deviceToken?: string;
  deviceScopes?: string[];
  requestedScopes: string[];
};

export function createOpenClawCredentials(gatewayToken: string, allowTaskDispatch = false): OpenClawCredentials {
  if (!gatewayToken.trim()) throw new Error("OpenClaw Gateway token is required.");
  const pair = generateKeyPairSync("ed25519");
  const publicDer = pair.publicKey.export({ type: "spki", format: "der" }) as Buffer;
  const publicRaw = publicDer.subarray(publicDer.length - 32);
  return {
    version: 1,
    gatewayToken,
    device: {
      deviceId: createHash("sha256").update(publicRaw).digest("hex"),
      publicKey: publicRaw.toString("base64url"),
      privateKeyPem: pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    },
    requestedScopes: allowTaskDispatch ? ["operator.read", "operator.write"] : ["operator.read"],
  };
}

export function parseOpenClawCredentials(raw: string): OpenClawCredentials {
  try {
    const parsed = JSON.parse(raw) as OpenClawCredentials;
    if (parsed?.version === 1 && parsed.gatewayToken && parsed.device?.deviceId && parsed.device?.publicKey && parsed.device?.privateKeyPem) return { ...parsed, requestedScopes: Array.isArray(parsed.requestedScopes) ? parsed.requestedScopes : ["operator.read"] };
  } catch { /* Existing ZIP 68 connections may contain only the shared token. */ }
  return createOpenClawCredentials(raw, false);
}

function buildDeviceAuthPayload(input: { deviceId: string; clientId: string; clientMode: string; role: string; scopes: string[]; signedAtMs: number; token: string; nonce: string; platform: string; deviceFamily: string }) {
  const normalize = (value: string) => value.trim().replace(/[A-Z]/g, (char) => String.fromCharCode(char.charCodeAt(0) + 32));
  return ["v3", input.deviceId, input.clientId, input.clientMode, input.role, input.scopes.join(","), String(input.signedAtMs), input.token, input.nonce, normalize(input.platform), normalize(input.deviceFamily)].join("|");
}

async function withGateway<T>(url: string, credentials: OpenClawCredentials, work: (rpc: (method: string, params: Record<string, unknown>) => Promise<unknown>) => Promise<T>): Promise<{ value: T; credentials: OpenClawCredentials }> {
  const safe = await assertSafeRemoteUrl(url, ["wss:"]);
  if (typeof globalThis.WebSocket === "undefined") throw new Error("OpenClaw Gateway connections require the Node.js 22 WebSocket runtime.");
  const ws = new globalThis.WebSocket(safe.toString());
  const pending = new Map<string, (value: unknown) => void>();
  let challenge: { nonce: string; ts: number } | null = null;
  const waiters: Array<(frame: GatewayFrame) => void> = [];
  const send = (value: unknown) => ws.send(JSON.stringify(value));
  const framePromise = (predicate: (frame: GatewayFrame) => boolean, timeoutMs = 15_000) => new Promise<GatewayFrame>((resolve, reject) => {
    const waiter = (frame: GatewayFrame) => { if (predicate(frame)) { clearTimeout(timer); resolve(frame); } else waiters.push(waiter); };
    const timer = setTimeout(() => { const index = waiters.indexOf(waiter); if (index >= 0) waiters.splice(index, 1); reject(new Error("OpenClaw Gateway timed out waiting for its connection challenge.")); }, timeoutMs);
    waiters.push(waiter);
  });
  ws.addEventListener("message", (event) => {
    const raw = String(event.data);
    if (raw.length > 1_000_000) { try { ws.close(1009, "Gateway frame exceeded Jasnyx limit"); } catch { /* ignore */ } return; }
    let frame: GatewayFrame;
    try { frame = JSON.parse(raw) as GatewayFrame; } catch { return; }
    if (frame.type === "event" && frame.event === "connect.challenge") {
      const payload = frame.payload as Record<string, unknown> | undefined;
      if (typeof payload?.nonce === "string" && Number.isSafeInteger(payload.ts) && Number(payload.ts) >= 0) challenge = { nonce: payload.nonce, ts: Number(payload.ts) };
    }
    if (frame.type === "res" && typeof frame.id === "string") {
      const resolve = pending.get(frame.id); if (resolve) { pending.delete(frame.id); resolve(frame); }
    }
    for (let i = waiters.length - 1; i >= 0; i--) { const waiter = waiters.splice(i, 1)[0]; waiter(frame); }
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Could not connect to OpenClaw Gateway.")), 10_000);
      ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("OpenClaw Gateway WebSocket connection failed.")); }, { once: true });
    });
    if (!challenge) await framePromise((frame) => frame.type === "event" && frame.event === "connect.challenge");
    const signedChallenge = challenge as { nonce: string; ts: number } | null;
    if (!signedChallenge) throw new Error("OpenClaw Gateway did not provide a valid signed challenge.");

    const scopes = credentials.deviceToken && credentials.deviceScopes?.length
      ? credentials.deviceScopes : credentials.requestedScopes;
    if (!scopes.includes("operator.read")) throw new Error("The OpenClaw Gateway connection lacks operator.read. Reconnect with read access enabled.");
    // Keep the configured shared bootstrap secret explicit. The paired
    // device token is supplied separately so the Gateway can apply its
    // documented shared-token -> device-token auth precedence.
    const authToken = credentials.gatewayToken;
    const clientId = "cli";
    const clientMode = "operator";
    const role = "operator";
    const platform = process.platform;
    const deviceFamily = "server";
    const payload = buildDeviceAuthPayload({ deviceId: credentials.device.deviceId, clientId, clientMode, role, scopes, signedAtMs: signedChallenge.ts, token: authToken, nonce: signedChallenge.nonce, platform, deviceFamily });
    const signature = sign(null, Buffer.from(payload, "utf8"), credentials.device.privateKeyPem).toString("base64url");
    const connectId = randomUUID();
    const connected = new Promise<unknown>((resolve) => pending.set(connectId, resolve));
    send({ type: "req", id: connectId, method: "connect", params: {
      minProtocol: 4, maxProtocol: 4,
      client: { id: clientId, version: "1.0.0", platform, deviceFamily, mode: clientMode },
      role, scopes, caps: ["agent-kind"],
      auth: { token: credentials.gatewayToken, ...(credentials.deviceToken ? { deviceToken: credentials.deviceToken } : {}) },
      device: { id: credentials.device.deviceId, publicKey: credentials.device.publicKey, signature, signedAt: signedChallenge.ts, nonce: signedChallenge.nonce },
      locale: "en-US", userAgent: "jasnyx-agent-network/1.0",
    } });
    const handshake = await connected as GatewayFrame;
    if (handshake.ok === false || handshake.error) {
      const err = handshake.error as Record<string, unknown> | undefined;
      const details = err?.details as Record<string, unknown> | undefined;
      const code = String(details?.code ?? "");
      const requestId = String(details?.requestId ?? "");
      if (code === "PAIRING_REQUIRED" && requestId) throw new Error(`OpenClaw pairing approval required. On the Gateway host run: openclaw devices list, then approve this request with: openclaw devices approve ${requestId}. Retry discovery after approval.`);
      if (code === "PAIRING_REQUIRED") throw new Error("OpenClaw pairing approval required. On the Gateway host run `openclaw devices list`, approve the pending Jasnyx device, then retry.");
      throw new Error(String(err?.message ?? "OpenClaw Gateway rejected the signed device connection."));
    }
    const hello = handshake.payload as Record<string, unknown> | undefined;
    const auth = hello?.auth as Record<string, unknown> | undefined;
    const issuedToken = typeof auth?.deviceToken === "string" ? auth.deviceToken : null;
    const issuedScopes = Array.isArray(auth?.scopes) ? auth.scopes.filter((x): x is string => typeof x === "string") : null;
    const updatedCredentials: OpenClawCredentials = {
      ...credentials,
      ...(issuedToken ? { deviceToken: issuedToken } : {}),
      ...(issuedScopes?.length ? { deviceScopes: issuedScopes } : {}),
    };
    const rpc = async (method: string, params: Record<string, unknown>) => {
      const id = randomUUID();
      const response = new Promise<unknown>((resolve) => pending.set(id, resolve));
      send({ type: "req", id, method, params });
      const frame = await Promise.race([response, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`OpenClaw Gateway RPC ${method} timed out.`)), method === "agent" ? 30_000 : 15_000))]) as GatewayFrame;
      if (frame.ok === false || frame.error) throw new Error(String((frame.error as Record<string, unknown> | undefined)?.message ?? `OpenClaw Gateway RPC ${method} failed.`));
      return frame.payload ?? frame;
    };
    const value = await work(rpc);
    return { value, credentials: updatedCredentials };
  } finally {
    try { ws.close(1000, "Jasnyx request complete"); } catch { /* ignore */ }
  }
}

export async function listOpenClawAgents(url: string, credentials: OpenClawCredentials) {
  return withGateway(url, credentials, async (rpc) => {
    const result = await rpc("agents.list", {}) as Record<string, unknown>;
    const agents = Array.isArray(result.agents) ? result.agents.filter((item) => item && typeof item === "object") as Array<Record<string, unknown>> : [];
    return agents.filter((agent) => agent.kind !== "system" && typeof agent.id === "string" && agent.id.length > 0).map((agent) => ({
      externalAgentId: String(agent.id), displayName: String(agent.name ?? agent.id),
      description: typeof agent.description === "string" ? agent.description : null,
      endpointUrl: url, capabilities: ["openclaw.gateway.agent"], protocol: "openclaw-gateway" as const,
      card: agent,
    }));
  });
}

export async function sendOpenClawTask(input: { url: string; credentials: OpenClawCredentials; agentId: string; message: string; idempotencyKey: string }) {
  const grantedScopes = input.credentials.deviceToken && input.credentials.deviceScopes?.length ? input.credentials.deviceScopes : input.credentials.requestedScopes;
  if (!grantedScopes.includes("operator.write")) throw new Error("This OpenClaw connection is read-only. To dispatch tasks, create a new connection and explicitly enable OpenClaw operator.write. That Gateway scope is broad and is not limited to Jasnyx agent tasks.");
  return withGateway(input.url, input.credentials, async (rpc) => rpc("agent", {
    message: input.message,
    agentId: input.agentId,
    sessionKey: `agent:${input.agentId}:jasnyx:${input.idempotencyKey.slice(0, 40)}`,
    idempotencyKey: input.idempotencyKey,
    deliver: false,
    timeout: 900,
  }));
}

export async function getOpenClawRun(url: string, credentials: OpenClawCredentials, runId: string) {
  return withGateway(url, credentials, async (rpc) => rpc("agent.wait", { runId, timeoutMs: 10_000 }));
}
