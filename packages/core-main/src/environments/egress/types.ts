import type {
  EgressEvent,
  EgressMcpRoute,
  EgressSecret,
} from '../../../../core-shared/src/schemas/environment.schema.js'
import type { EgressBinding } from '../runtime/types.js'

// The egress gateway: one iron-proxy process per environment (ADR 167).
// Each binds to the host's VM address, so each has its own policy and audit stream.

export interface GatewayPolicy {
  /** The environment the policy belongs to. */
  envName: string
  /** The workspace whose secret values it swaps in; null when the worktree is in none. */
  workspaceId: string | null
  /** The global list plus the workspace list. */
  allowlist: string[]
  secrets: EgressSecret[]
  mcp: EgressMcpRoute[]
  /** The host's VM address the proxy binds to. */
  gatewayIp: string
}

export interface EgressGateway {
  /** Starts this environment's proxy and says how the VM reaches it. */
  attach(policy: GatewayPolicy): Promise<EgressBinding>
  detach(envName: string): Promise<void>
  /** The newest decisions for one environment, newest last. */
  events(envName: string, options: { blockedOnly: boolean; limit: number }): EgressEvent[]
  /** Called once per audit line, after it is kept. */
  onEvent(listener: (envName: string, event: EgressEvent) => void): () => void
  stop(): Promise<void>
}
