import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentPermissionAsk } from '@terminator/extension-sdk'
import { createAgentLog } from '../../packages/core-main/src/agents/acp/agent-log'
import { createConnector } from '../../packages/core-main/src/agents/acp/agent-connection'
import {
  createAgentService,
  type AgentService,
} from '../../packages/core-main/src/agents/acp/agent-service'
import { currentTurns } from '../../packages/core-main/src/agents/agent-turns'
import { eventually } from '../../packages/test-support/src/eventually'
import { makeTempDir, removeTempDirs } from '../../packages/test-support/src/temp-dir'

// The real Claude Code adapter and the user's own `claude`, signed in. Run with `npm run test:live`.
// Costs a few cents: the model is haiku.

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' } }))
vi.mock('../../packages/core-main/src/logger', () => ({
  makeLogger: () => ({ error: console.error, warn: vi.fn(), info: vi.fn(), debug: vi.fn() }),
}))
vi.mock('../../packages/core-main/src/agents/ask-watcher', () => ({
  raiseAsk: vi.fn(),
  clearAsk: vi.fn(),
}))

function serviceFor(): AgentService {
  return createAgentService({
    connect: createConnector(() => ({ default: 'claude', custom: [] })),
    listAgents: () => [],
    defaultAgentId: () => 'claude',
    log: createAgentLog({ directory: makeTempDir('acp-live-log-'), now: Date.now }),
    scratchDirectory: makeTempDir('acp-live-scratch-'),
    scrollbackLimit: () => 1000,
    broadcast: () => undefined,
    recordTab: () => undefined,
    now: Date.now,
  })
}

function gitRepo(): string {
  const dir = makeTempDir('acp-live-repo-')
  execFileSync('git', ['init', '-q'], { cwd: dir })
  writeFileSync(join(dir, 'README.md'), 'live test\n')
  return dir
}

const services: AgentService[] = []
afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.disposeAll()))
  removeTempDirs()
})

function newService(): AgentService {
  const service = serviceFor()
  services.push(service)
  return service
}

async function startedIn(
  service: AgentService,
  input: { cwd: string; mode: string; resume?: string }
) {
  const started = await service.start(input)
  if (!started) throw new Error('Claude did not start; is `claude` installed and signed in?')
  // A model in the start's meta loses to the one in the user's own settings; this one holds.
  expect(await service.setConfig(started.sessionId, 'model', 'haiku')).toBe(true)
  return started
}

describe('Claude Code over ACP', () => {
  it('asks before an edit, and a rejected edit writes nothing', async () => {
    const service = newService()
    const cwd = gitRepo()
    const { sessionId } = await startedIn(service, { cwd, mode: 'default' })
    const asked = new Promise<AgentPermissionAsk>((resolve) =>
      service.onPermission(sessionId, resolve)
    )
    const turn = service.prompt(
      sessionId,
      'Create a file named note.txt containing "hi". Use the Write tool.'
    )
    const ask = await asked
    expect(ask.kind).toBe('edit')
    const reject = ask.options.find((option) => option.kind === 'reject_once')
    expect(await service.answer(sessionId, ask.requestId, reject!.optionId)).toBe(true)
    await turn
    expect(existsSync(join(cwd, 'note.txt'))).toBe(false)
  })
})

describe('Claude Code over ACP — cancel and resume', () => {
  it('cancels a running command', async () => {
    const service = newService()
    const { sessionId } = await startedIn(service, { cwd: gitRepo(), mode: 'auto' })
    const running = new Promise<void>((resolve) => {
      service.onUpdate(sessionId, (update) => update.sessionUpdate === 'tool_call' && resolve())
    })
    const turn = service.prompt(sessionId, 'Run `tail -f /dev/null` with the Bash tool, and wait.')
    await running
    service.cancel(sessionId)
    expect(await turn).toEqual({ stopReason: 'cancelled' })
  })

  it('resumes a closed session with its memory', async () => {
    const service = newService()
    const cwd = gitRepo()
    const first = await startedIn(service, { cwd, mode: 'auto' })
    await service.prompt(first.sessionId, 'Remember the codeword "pelican". Reply with OK only.')
    await service.close(first.sessionId)

    const second = await startedIn(service, { cwd, mode: 'auto', resume: first.sessionId })
    const text: string[] = []
    service.onUpdate(second.sessionId, (update) => {
      const content = update.content as { text?: string } | undefined
      if (update.sessionUpdate === 'agent_message_chunk') text.push(content?.text ?? '')
    })
    await service.prompt(second.sessionId, 'What was the codeword? Reply with the word only.')
    expect(text.join('').toLowerCase()).toContain('pelican')
  })
})

describe('Claude Code over ACP — a prompt right after a cancel', () => {
  /** Foundry's refusal: reject the ask, cancel the turn, say why at once. */
  async function refusedThenTold(afterTurnEnds: boolean) {
    const service = newService()
    const { sessionId } = await startedIn(service, { cwd: gitRepo(), mode: 'default' })
    const text: string[] = []
    service.onUpdate(sessionId, (update) => {
      const content = update.content as { text?: string } | undefined
      if (update.sessionUpdate === 'agent_message_chunk') text.push(content?.text ?? '')
    })
    const asked = new Promise<AgentPermissionAsk>((resolve) =>
      service.onPermission(sessionId, resolve)
    )
    const turn = service.prompt(sessionId, 'Use the Bash tool to run: touch made.txt')
    const ask = await asked
    const reject = ask.options.find((option) => option.kind === 'reject_once')
    await service.answer(sessionId, ask.requestId, reject!.optionId)
    if (afterTurnEnds) await turn
    service.cancel(sessionId)
    // The cancelled turn is awaited beside the next prompt, so it ends inside the test.
    const [, told] = await Promise.all([
      turn,
      service.prompt(sessionId, 'That was refused. Reply with the word PONG only.'),
    ])
    return { told, reply: text.join('') }
  }

  it.each([false, true])('is answered (cancel after the turn ended: %s)', async (afterTurnEnds) => {
    const { told, reply } = await refusedThenTold(afterTurnEnds)
    expect(told).toEqual({ stopReason: 'end_turn' })
    expect(reply).toContain('PONG')
  })
})

const inTurn = (sessionId: string) =>
  currentTurns().find((turn) => turn.sessionId === sessionId)?.inTurn

/** Ends its turn with a command in the background, then waits for the turn Claude starts. */
async function inItsOwnTurn() {
  const service = newService()
  const { sessionId } = await startedIn(service, { cwd: gitRepo(), mode: 'default' })
  service.onPermission(sessionId, ({ requestId, options }) => {
    const allow = options.find((option) => option.kind === 'allow_once')
    void service.answer(sessionId, requestId, allow!.optionId).catch(console.error)
  })
  await service.prompt(
    sessionId,
    'Use the Bash tool with run_in_background true to run `sleep 8`. Then end your turn at once. ' +
      'When you are told it finished, run `sleep 5; touch after.txt` with Bash in the foreground.'
  )
  await eventually(() => expect(inTurn(sessionId)).toBe(false))
  await eventually(() => expect(inTurn(sessionId)).toBe(true))
  return { service, sessionId }
}

describe('Claude Code over ACP — a turn it starts when a background command ends', () => {
  it('is marked from its start to its end', async () => {
    const { sessionId } = await inItsOwnTurn()
    await eventually(() => expect(inTurn(sessionId)).toBe(false))
  })

  it('stops on a cancel, and the next prompt is answered', async () => {
    const { service, sessionId } = await inItsOwnTurn()
    await new Promise<void>((resolve) => {
      service.onUpdate(sessionId, (update) => update.sessionUpdate === 'tool_call' && resolve())
    })
    service.cancel(sessionId)
    await eventually(() => expect(inTurn(sessionId)).toBe(false))
    expect(await service.prompt(sessionId, 'Reply with the word PONG only.')).toEqual({
      stopReason: 'end_turn',
    })
  })
})
