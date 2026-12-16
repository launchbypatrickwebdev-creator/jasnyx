export type JasnyxEcosystem = "openclaw" | "near" | "custom";
export type JasnyxProtocol = "a2a" | "mcp" | "openclaw_gateway";

export type ExternalAgentSummary = {
  externalAgentId: string;
  displayName: string;
  description: string | null;
  endpointUrl: string | null;
  capabilities: string[];
  protocol: "a2a" | "openclaw-gateway";
  protocolVersion?: string;
  card: Record<string, unknown>;
};

export type A2AAgentCard = {
  name?: string;
  description?: string;
  url?: string;
  version?: string;
  skills?: Array<{ id?: string; name?: string; description?: string; tags?: string[] }>;
  supportedInterfaces?: Array<{ url?: string; protocolBinding?: string; protocolVersion?: string }>;
  capabilities?: Record<string, unknown>;
  [key: string]: unknown;
};
