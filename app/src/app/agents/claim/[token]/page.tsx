import AuthenticatedShell from "@/components/layout/AuthenticatedShell";
import AgentClaimClient from "@/components/agents/AgentClaimClient";

export default async function AgentClaimPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  return (
    <AuthenticatedShell>
      <AgentClaimClient token={token} />
    </AuthenticatedShell>
  );
}