import { describe, it, expect, beforeEach } from 'vitest'
import { runNodeSession } from '../../src/line/node-session.js'
import { runtime } from '../../src/runtime/runtime-state.js'
import { fakeRunner } from '../helpers/foundry-host.js'

// A node whose agent never starts must say why, so the run is not told only that it
// "exited without a status".

const runner = fakeRunner()

const context = {
  api: { workspace: { list: () => [] }, settings: { get: () => undefined } },
  order: {
    id: 'WO-1',
    source: { tracker: null, key: null },
    context: { toolchain: {} },
    provenance: {},
  },
  checkouts: new Map([[1, { path: '/work', branch: 'wo-1', origin: '/repo' }]]),
  featureDir: '/orders/WO-1',
} as never

const input = {
  node: { id: 'build:U-1', lane: 1, stepId: 'build' },
  role: 'builder',
  prompt: 'go',
  readOnly: false,
  mayUseTool: () => true,
} as never

beforeEach(() => {
  runtime.supervisedRunner = runner as never
  runner.start.mockReset()
})

describe('runNodeSession when the agent does not start', () => {
  it('keeps the reason the runner was given', async () => {
    runner.start.mockImplementation((async (options: { onStartFailed: (r: string) => void }) => {
      options.onStartFailed('Mode dontAsk is not available in this session')
      return null
    }) as never)
    expect(await runNodeSession(context, input)).toMatchObject({
      exitCode: null,
      notStarted: 'Mode dontAsk is not available in this session',
    })
  })

  // A throw is Foundry's own failure (a host call, a tab), not Claude refusing to start,
  // so it takes the ordinary failure path rather than blaming Claude.
  it('ends with no exit status and no not-started reason when the start threw', async () => {
    runner.start.mockRejectedValue(new Error('no terminal could be opened'))
    const ran = await runNodeSession(context, input)
    expect(ran.exitCode).toBeNull()
    expect(ran).not.toHaveProperty('notStarted')
  })

  it('says Claude gave no reason when nothing came with the null', async () => {
    runner.start.mockResolvedValue(null)
    expect(await runNodeSession(context, input)).toMatchObject({
      notStarted: 'Claude did not say why.',
    })
  })
})

const relay = { type: 'stdio', command: '/app', args: ['/relay.cjs', '/mcp.sock'], env: {} }

const withIpc = (status: unknown) =>
  ({
    ...(context as object),
    api: {
      workspace: { list: () => [] },
      settings: { get: () => undefined },
      ipc: {
        invokeChannel: async (channel: string) =>
          channel === 'environments:status' ? status : { data: relay },
      },
    },
  }) as never

async function startedWith(lane: never) {
  runner.start.mockResolvedValue(null)
  await runNodeSession(lane, input)
  return runner.start.mock.calls[0][0] as {
    mcpServers?: Record<string, unknown>
    settings: { permissions: { allow: string[] } }
  }
}

describe('runNodeSession in a lane that has an environment', () => {
  it('hands the agent the relay and allows its environment tools', async () => {
    const options = await startedWith(withIpc({ data: { state: 'up', reason: null } }))
    expect(options.mcpServers).toEqual({ terminator: relay })
    expect(options.settings.permissions.allow).toContain('mcp__terminator__env_run')
  })

  it('hands the agent neither when the lane has no environment', async () => {
    const options = await startedWith(withIpc({ data: null }))
    expect(options).not.toHaveProperty('mcpServers')
    expect(options.settings.permissions.allow.join('\n')).not.toContain('env_')
  })
})
