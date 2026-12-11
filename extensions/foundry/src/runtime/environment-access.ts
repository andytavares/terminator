import * as fs from 'node:fs'
import * as path from 'node:path'
import type { ExtensionAPI } from '@terminator/extension-sdk'

// A lane's environment is a Linux VM the core runs for its worktree (`environments:*`
// channels). Foundry asks the core and never throws: no answer means no environment.

/** The key a lane agent knows the Terminator MCP server by; the agent loads no other. */
export const ENVIRONMENT_SERVER_NAME = 'terminator'

// `env_reset` and `env_allow_host` are left out: they destroy state or open the firewall, so they ask.
const ENVIRONMENT_TOOLS = ['env_status', 'env_run', 'env_logs', 'env_egress', 'env_open', 'env_up']

export const ENVIRONMENT_ALLOW_RULES = ENVIRONMENT_TOOLS.map(
  (tool) => `mcp__${ENVIRONMENT_SERVER_NAME}__${tool}`
)

/** How Claude Code starts the relay to the Terminator MCP server. */
export interface McpStdioServer {
  type: 'stdio'
  command: string
  args: string[]
  env: Record<string, string>
}

export interface EnvironmentTools {
  readonly relay: McpStdioServer
}

export type EnvironmentStart =
  { kind: 'none' } | { kind: 'up' } | { kind: 'failed'; reason: string }

interface EnvironmentView {
  state: string
  reason: string | null
}

interface RunResult {
  exitCode: number
  timedOut: boolean
  output: string
  blocked: string[]
}

type Answer<T> = { ok: true; data: T } | { ok: false; reason: string }

// The longest run the core accepts: a check has no shorter limit of its own.
const CHECK_TIMEOUT_MS = 3_600_000

const BLOCKED_PREFIX = 'Blocked by the egress firewall: '

async function ask<T>(api: ExtensionAPI, channel: string, payload?: unknown): Promise<Answer<T>> {
  try {
    const reply = (await api.ipc.invokeChannel(channel, payload)) as
      { data: T } | { error: string; message: string } | undefined
    if (reply === undefined) return { ok: false, reason: `the core has no ${channel}` }
    return 'data' in reply ? { ok: true, data: reply.data } : { ok: false, reason: reply.message }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

const hasSpec = (worktree: string): boolean =>
  fs.existsSync(path.join(worktree, '.devcontainer', 'devcontainer.json'))

/** Starts a new checkout's environment when it has a spec; says why when it cannot. */
export async function startEnvironment(
  api: ExtensionAPI,
  worktree: string
): Promise<EnvironmentStart> {
  if (!hasSpec(worktree)) return { kind: 'none' }
  const availability = await ask<{ ok: true } | { ok: false; reason: string }>(
    api,
    'environments:availability'
  )
  if (!availability.ok) return { kind: 'failed', reason: availability.reason }
  if (!availability.data.ok) return { kind: 'failed', reason: availability.data.reason }
  const up = await ask<EnvironmentView>(api, 'environments:up', { worktree })
  if (!up.ok) return { kind: 'failed', reason: up.reason }
  if (up.data.state === 'up') return { kind: 'up' }
  return { kind: 'failed', reason: up.data.reason ?? `the environment is ${up.data.state}` }
}

/** Whether the checkout has an environment that is running now. */
export async function environmentIsUp(api: ExtensionAPI, worktree: string): Promise<boolean> {
  const status = await ask<EnvironmentView | null>(api, 'environments:status', { worktree })
  return status.ok && status.data?.state === 'up'
}

/** What a lane's agent is given when the lane has a running environment. */
export async function environmentToolsFor(
  api: ExtensionAPI,
  worktree: string
): Promise<EnvironmentTools | null> {
  if (!(await environmentIsUp(api, worktree))) return null
  const relay = await ask<McpStdioServer>(api, 'environments:mcp-relay')
  return relay.ok ? { relay: relay.data } : null
}

function describeRun(result: RunResult): string {
  return [
    result.output,
    result.timedOut ? 'The command timed out.' : '',
    result.blocked.length > 0 ? `${BLOCKED_PREFIX}${result.blocked.join(', ')}` : '',
  ]
    .filter((part) => part !== '')
    .join('\n')
    .concat('\n')
}

/** The hosts a run's log says the firewall blocked. */
export function blockedHostsOf(log: string): string[] {
  const line = log.split('\n').find((candidate) => candidate.startsWith(BLOCKED_PREFIX))
  return line === undefined ? [] : line.slice(BLOCKED_PREFIX.length).split(', ')
}

/** Runs a check in the environment and logs its output, as no tab shows it. Null: not measured. */
export async function runInEnvironment(
  api: ExtensionAPI,
  run: { worktreePath: string; command: string; logPath?: string }
): Promise<number | null> {
  const result = await ask<RunResult>(api, 'environments:run', {
    worktree: run.worktreePath,
    command: run.command,
    timeoutMs: CHECK_TIMEOUT_MS,
  })
  if (run.logPath !== undefined) {
    const text = result.ok ? describeRun(result.data) : `not measured: ${result.reason}\n`
    await fs.promises.mkdir(path.dirname(run.logPath), { recursive: true })
    await fs.promises.writeFile(run.logPath, text)
  }
  return result.ok ? result.data.exitCode : null
}
