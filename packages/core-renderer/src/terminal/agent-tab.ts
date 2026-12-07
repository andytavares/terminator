import type { AgentStarted } from '@terminator/extension-sdk'
import { recordUse } from '../usage/record'

export interface AgentTabRequest {
  cwd: string
  projectId: string
  title: string
  /** Absent: the default agent. */
  agentId?: string
  /** The folders the agent works in beside `cwd`. */
  additionalDirectories?: string[]
  /** The agent's session to continue. */
  resume?: string
  /** Sent as the `_meta` of `session/new`. */
  agentMeta?: Record<string, unknown>
  /** The permission mode to start in; skipped when the agent does not offer it. */
  mode?: string
  /** A scheduled run's tab, kept out of the lists until someone views it. */
  hidden?: boolean
  /** Told the agent's own reason when it did not start and gave one. */
  onStartFailed?: (reason: string) => void
}

/** Starts an agent as a tab of the project; null when the agent did not start. */
export async function startAgentTab(request: AgentTabRequest): Promise<AgentStarted | null> {
  const { projectId, title, hidden, onStartFailed, ...rest } = request
  const tab = { projectId, title, ...(hidden === true ? { hidden } : {}) }
  const reply = await window.electronAPI.agents.start({ ...rest, tab })
  if ('error' in reply && reply.message) onStartFailed?.(reply.message)
  const started = 'data' in reply ? reply.data : null
  recordAgentStart(rest.agentId, started === null)
  return started
}

/** One feature per agent. An agent id is the operator's own name for it, so only the characters a
 * feature id allows are kept. */
function recordAgentStart(agentId: string | undefined, failed: boolean): void {
  const name = (agentId ?? 'default')
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, '-')
    .slice(0, 40)
  const label = `Start ${agentId ?? 'the default agent'}`.slice(0, 120)
  recordUse(`core.agent.start.${name}`, 'click', {
    failed,
    declare: { label, kind: 'control', source: 'core' },
  })
}

/** Sends the first words to an agent tab without waiting for its turn to end. */
export function promptAgentTab(sessionId: string, text: string): void {
  void window.electronAPI.agents.prompt({ sessionId, text })
}
