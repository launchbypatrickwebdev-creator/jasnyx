# Agent security

## What it does
The Agent Transaction Firewall provides policy and approval controls around supported agent-initiated execution paths. It aims to limit delegated authority and make decisions inspectable.

## How it works
Owner-configured policies and execution grants constrain supported actions. The firewall inspects supported instructions and destinations, evaluates allow/deny rules and approval requirements, and records decisions/security events. Monitoring and incident workflows expose supported pause, resume and revoke controls.

## Components
`src/lib/agents/transaction-firewall.ts`; firewall client; execution permissions; security monitor; policy, approval and incident APIs; security UI.

## Implemented
Policy evaluation, instruction inspection, destination/program controls, transaction hashing, owner approval paths, security events and monitoring/incident workflows are present.

## Under development / limitations
This is not comprehensive protection against a compromised wallet key or every malicious token delegate/authority modification. Monitoring does not detect every harmful on-chain action. The firewall governs supported Jasnyx paths, not arbitrary transactions signed through unrelated wallet applications. Independent review and broader instruction coverage remain necessary.
