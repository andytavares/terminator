import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { makeTempDir } from '../../../../packages/test-support/src/temp-dir'
import { partialFake } from '../../../../packages/test-support/src/fakes'
import type { ExtensionAPI } from '@terminator/extension-sdk'
import {
  blockedHostsOf,
  environmentToolsFor,
  runInEnvironment,
  startEnvironment,
} from '../../src/runtime/environment-access.js'

// The core answers `{ data }` or `{ error, message }`; Foundry reads both and never throws.

let worktree: string
let answers: Record<string, unknown>
let calls: Array<{ channel: string; payload: unknown }>

const api = (): ExtensionAPI =>
  partialFake<ExtensionAPI>({
    ipc: partialFake<ExtensionAPI['ipc']>({
      invokeChannel: async (channel: string, payload?: unknown) => {
        calls.push({ channel, payload })
        const answer = answers[channel]
        if (answer instanceof Error) throw answer
        return answer
      },
    }),
  })

const environment = (over: Record<string, unknown> = {}) => ({
  state: 'up',
  reason: null,
  ...over,
})

function writeSpec(): void {
  fs.mkdirSync(path.join(worktree, '.devcontainer'))
  fs.writeFileSync(path.join(worktree, '.devcontainer', 'devcontainer.json'), '{}')
}

beforeEach(() => {
  worktree = makeTempDir('environment-access-')
  answers = {}
  calls = []
})

afterEach(() => fs.rmSync(worktree, { recursive: true, force: true }))

/** A checkout with a spec, whose environment the core answers `up` with. */
async function startAnswering(up: unknown) {
  writeSpec()
  answers['environments:availability'] = { data: { ok: true } }
  answers['environments:up'] = up
  return startEnvironment(api(), worktree)
}

describe('starting the environment of a new checkout', () => {
  it('does nothing, and asks the core nothing, for a checkout with no spec', async () => {
    expect(await startEnvironment(api(), worktree)).toEqual({ kind: 'none' })
    expect(calls).toEqual([])
  })

  it('gives the reason when the host cannot run environments', async () => {
    writeSpec()
    answers['environments:availability'] = { data: { ok: false, reason: 'macOS 26 is needed' } }
    expect(await startEnvironment(api(), worktree)).toEqual({
      kind: 'failed',
      reason: 'macOS 26 is needed',
    })
    expect(calls.map((call) => call.channel)).toEqual(['environments:availability'])
  })

  it('is up when the environment comes up', async () => {
    expect(await startAnswering({ data: environment() })).toEqual({ kind: 'up' })
    expect(calls[1]).toEqual({ channel: 'environments:up', payload: { worktree } })
  })

  it('fails with the environment’s own reason when it ends up failed', async () => {
    const up = { data: environment({ state: 'failed', reason: 'image pull' }) }
    expect(await startAnswering(up)).toEqual({ kind: 'failed', reason: 'image pull' })
  })

  it('fails with the core’s message when up is refused', async () => {
    const refused = { error: 'failed', message: 'no disk space' }
    expect(await startAnswering(refused)).toEqual({ kind: 'failed', reason: 'no disk space' })
  })
})

const finished = (blocked: string[], output = 'ok') => ({
  data: { exitCode: blocked.length > 0 ? 1 : 0, timedOut: false, output, blocked },
})

/** Runs `npm test`-style check in the environment; returns what the log says. */
async function runLogged(answer: unknown) {
  const logPath = path.join(worktree, 'logs', 'check.log')
  answers['environments:run'] = answer
  const exitCode = await runInEnvironment(api(), {
    worktreePath: worktree,
    command: 'npm test',
    logPath,
  })
  return { exitCode, log: fs.readFileSync(logPath, 'utf8') }
}

describe('running a check in the environment', () => {
  it('returns its exit code and logs its output and the hosts the firewall blocked', async () => {
    const { exitCode, log } = await runLogged(finished(['registry.example.org'], 'ECONNREFUSED'))
    expect(exitCode).toBe(1)
    expect(log).toContain('ECONNREFUSED')
    expect(blockedHostsOf(log)).toEqual(['registry.example.org'])
  })

  it('asks the core for the longest run it accepts', async () => {
    await runLogged(finished([]))
    expect(calls[0].payload).toMatchObject({ worktree, command: 'npm test', timeoutMs: 3_600_000 })
  })

  it('logs no blocked line when nothing was blocked', async () => {
    expect(blockedHostsOf((await runLogged(finished([]))).log)).toEqual([])
  })

  it('is not measured, never a pass, when the core refuses the run', async () => {
    const { exitCode, log } = await runLogged({ error: 'failed', message: 'the VM is gone' })
    expect(exitCode).toBeNull()
    expect(log).toContain('the VM is gone')
  })
})

describe('the environment tools of a lane', () => {
  const relay = { type: 'stdio', command: '/app', args: ['/relay.cjs', '/mcp.sock'], env: {} }

  it('are the relay, when the lane’s environment is up', async () => {
    answers['environments:status'] = { data: environment() }
    answers['environments:mcp-relay'] = { data: relay }
    expect(await environmentToolsFor(api(), worktree)).toEqual({ relay })
  })

  it.each([
    ['has no environment', { data: null }],
    ['is down', { data: environment({ state: 'down' }) }],
  ])('are absent when the lane %s', async (_case, status) => {
    answers['environments:status'] = status
    expect(await environmentToolsFor(api(), worktree)).toBeNull()
  })

  it('are absent when the core cannot be asked', async () => {
    answers['environments:status'] = new Error('no such channel')
    expect(await environmentToolsFor(api(), worktree)).toBeNull()
  })
})
