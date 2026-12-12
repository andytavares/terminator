import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Environment } from '../../../../core-shared/src/schemas/environment.schema'

type Handler = (event: unknown, payload?: unknown) => unknown
const handlers = vi.hoisted(() => new Map<string, Handler>())
const sendToWindow = vi.hoisted(() => vi.fn())

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
}))
vi.mock('../../../src/safe-send', () => ({ sendToWindow }))

const call = (channel: string, payload?: unknown) => handlers.get(channel)!({}, payload)
const WORKTREE = '/repo/web'
const RELAY_PATH = '/data/mcp/relay.cjs'
const SOCKET_PATH = '/data/mcp.sock'

const environment: Environment = {
  id: 'terminator-1a2b3c4d',
  worktree: WORKTREE,
  backend: 'apple-container',
  state: 'up',
  ip: '192.168.64.5',
  url: 'http://localhost:3000',
  ports: [3000],
  egress: 'firewall',
  blocked: 0,
  reason: null,
  startedAt: null,
}

let changed: (environments: Environment[]) => void
const service = {
  availability: vi.fn(),
  list: vi.fn(),
  status: vi.fn(),
  readiness: vi.fn(),
  up: vi.fn(),
  down: vi.fn(),
  remove: vi.fn(),
  reset: vi.fn(),
  stopAll: vi.fn(),
  run: vi.fn(),
  logs: vi.fn(),
  egress: vi.fn(),
  allowHost: vi.fn(),
  onChanged: vi.fn((listener: typeof changed) => void (changed = listener)),
}
const secrets = { set: vi.fn(), delete: vi.fn(), names: vi.fn() }

beforeEach(async () => {
  vi.resetModules()
  handlers.clear()
  sendToWindow.mockReset()
  for (const fn of [...Object.values(service), ...Object.values(secrets)]) fn.mockClear()
  const { registerEnvironmentHandlers } = await import('../../../src/ipc/environments.ipc')
  registerEnvironmentHandlers({
    service: service as never,
    secrets,
    getWindow: () => null,
    relay: Promise.resolve({ relayPath: RELAY_PATH, socketPath: SOCKET_PATH }),
  })
})

describe('environment channels', () => {
  it('registers the channels other units call, and no others', () => {
    expect([...handlers.keys()].sort()).toEqual(
      [
        'environments:allow-host',
        'environments:availability',
        'environments:down',
        'environments:egress',
        'environments:list',
        'environments:logs',
        'environments:mcp-relay',
        'environments:prepare',
        'environments:readiness',
        'environments:reset',
        'environments:run',
        'environments:delete-secret',
        'environments:secret-names',
        'environments:set-secret',
        'environments:status',
        'environments:stop-all',
        'environments:up',
      ].sort()
    )
  })

  it('answers up with the environment in a data envelope', async () => {
    service.up.mockResolvedValue(environment)
    expect(await call('environments:up', { worktree: WORKTREE })).toEqual({ data: environment })
    expect(service.up).toHaveBeenCalledWith(WORKTREE)
  })
})

describe('environments:stop-all', () => {
  it('stops every environment and answers true once they are stopped', async () => {
    let stopped = false
    service.stopAll.mockImplementation(async () => void (stopped = true))
    expect(await call('environments:stop-all')).toEqual({ data: true })
    expect(stopped).toBe(true)
  })
})

describe('environment channel payloads', () => {
  it('fills in run defaults from the schema', async () => {
    service.run.mockResolvedValue({ exitCode: 0, timedOut: false, output: '', blocked: [] })
    await call('environments:run', { worktree: WORKTREE, command: 'npm test' })
    expect(service.run).toHaveBeenCalledWith(WORKTREE, 'npm test', 600_000)
  })

  it('wraps log text and blocked-only defaults', async () => {
    service.logs.mockResolvedValue('line')
    service.egress.mockReturnValue([])
    expect(await call('environments:logs', { worktree: WORKTREE })).toEqual({
      data: { text: 'line' },
    })
    expect(service.logs).toHaveBeenCalledWith(WORKTREE, 4_000)
    await call('environments:egress', { worktree: WORKTREE })
    expect(service.egress).toHaveBeenCalledWith(WORKTREE, true)
  })
})

const BAD_INPUTS: [string, string, unknown][] = [
  ['up with no worktree', 'environments:up', {}],
  ['run with an empty command', 'environments:run', { worktree: WORKTREE, command: '' }],
  [
    'run with a timeout under a second',
    'environments:run',
    { worktree: WORKTREE, command: 'ls', timeoutMs: 5 },
  ],
  ['logs with a huge tail', 'environments:logs', { worktree: WORKTREE, tailBytes: 10_000_000 }],
  ['allow-host with no host', 'environments:allow-host', { worktree: WORKTREE }],
  [
    'a secret with a lowercase name',
    'environments:set-secret',
    { workspaceId: 'ws-1', name: 'github', value: 'x' },
  ],
  [
    'a secret with no value',
    'environments:set-secret',
    { workspaceId: 'ws-1', name: 'GITHUB_TOKEN', value: '' },
  ],
  ['a secret with no workspace', 'environments:set-secret', { name: 'GITHUB_TOKEN', value: 'x' }],
]

describe('environment channel validation', () => {
  it.each(BAD_INPUTS)(
    'refuses %s and does not reach the service',
    async (_name, channel, payload) => {
      const reply = (await call(channel, payload)) as { error?: string }
      expect(reply.error).toBeDefined()
      const { onChanged: _registered, ...operations } = service
      for (const fn of Object.values(operations)) expect(fn).not.toHaveBeenCalled()
      expect(secrets.set).not.toHaveBeenCalled()
    }
  )

  it('reports a service failure as an error envelope', async () => {
    service.run.mockRejectedValue(
      new Error('This environment is not running. Start it with env_up.')
    )
    expect(await call('environments:run', { worktree: WORKTREE, command: 'ls' })).toEqual({
      error: 'failed',
      message: 'This environment is not running. Start it with env_up.',
    })
  })
})

describe('secrets', () => {
  it('stores a value and answers only that it was saved', async () => {
    const input = { workspaceId: 'ws-1', name: 'GITHUB_TOKEN', value: 'ghp_real' }
    expect(await call('environments:set-secret', input)).toEqual({ data: { saved: true } })
    expect(secrets.set).toHaveBeenCalledWith('ws-1', 'GITHUB_TOKEN', 'ghp_real')
  })

  it('deletes a value of one workspace', async () => {
    const input = { workspaceId: 'ws-1', name: 'GITHUB_TOKEN' }
    expect(await call('environments:delete-secret', input)).toEqual({ data: { deleted: true } })
    expect(secrets.delete).toHaveBeenCalledWith('ws-1', 'GITHUB_TOKEN')
  })

  it('lists the names of one workspace', async () => {
    secrets.names.mockResolvedValue(['GITHUB_TOKEN'])
    expect(await call('environments:secret-names', { workspaceId: 'ws-1' })).toEqual({
      data: ['GITHUB_TOKEN'],
    })
    expect(secrets.names).toHaveBeenCalledWith('ws-1')
  })
})

describe('environments:changed', () => {
  it('sends the new list to the window', () => {
    changed([environment])
    expect(sendToWindow).toHaveBeenCalledWith(null, 'environments:changed', [environment])
  })
})

describe('environments:mcp-relay', () => {
  it('answers with the stdio config of the Terminator MCP relay', async () => {
    expect(await call('environments:mcp-relay')).toEqual({
      data: {
        type: 'stdio',
        command: process.execPath,
        args: [RELAY_PATH, SOCKET_PATH],
        env: { ELECTRON_RUN_AS_NODE: '1' },
      },
    })
  })
})

describe('environments:prepare', () => {
  it('does nothing for a folder with no devcontainer.json, and says so as no problem', async () => {
    expect(await call('environments:prepare', { worktree: '/no/such/folder' })).toEqual({
      data: { problem: null },
    })
    expect(service.up).not.toHaveBeenCalled()
  })
})

describe('environments:readiness', () => {
  it('answers the readiness of the worktree in a data envelope, and starts nothing', async () => {
    service.readiness.mockResolvedValue({ state: 'no-spec', reason: 'No devcontainer' })
    expect(await call('environments:readiness', { worktree: WORKTREE })).toEqual({
      data: { state: 'no-spec', reason: 'No devcontainer' },
    })
    expect(service.readiness).toHaveBeenCalledWith(WORKTREE)
    expect(service.up).not.toHaveBeenCalled()
  })
})
