import type { McpServer } from '@agentclientprotocol/sdk/unstable'

/** The command that connects an agent to Terminator's MCP server, and the server's name. */
export interface AgentRelay {
  name: string
  command: string
  args: string[]
  env: Record<string, string>
}

/** The relay as an ACP stdio server (https://agentclientprotocol.com/protocol/session-setup).
 * The relay reports TERMINATOR_SESSION_ID as the caller's `terminalId`. */
export function relayServerFor(
  { name, command, args, env }: AgentRelay,
  callerId: string
): McpServer {
  const variables = Object.entries({ ...env, TERMINATOR_SESSION_ID: callerId })
  return { name, command, args, env: variables.map(([key, value]) => ({ name: key, value })) }
}
