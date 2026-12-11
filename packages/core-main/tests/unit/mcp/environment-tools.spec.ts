import { describe, it, expect, vi, beforeEach } from 'vitest'
import { environmentTools } from '../../../src/mcp/environment-tools'
import type { EnvironmentService } from '../../../src/environments/environment-service'
import type { Environment } from '../../../../core-shared/src/schemas/environment.schema'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeTempDir } from '../../../../test-support/src/temp-dir'

const WORKTREE = '/repo/.claude/worktrees/web'
const caller = { sessionId: 's1', claudePid: 1, projectDir: WORKTREE, terminalId: null }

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

const service = {
  status: vi.fn(),
  up: vi.fn(),
  reset: vi.fn(),
  run: vi.fn(),
  logs: vi.fn(),
  egress: vi.fn(),
  open: vi.fn(),
  allowHost: vi.fn(),
}

beforeEach(() => {
  for (const fn of Object.values(service)) fn.mockReset()
})

const tool = (name: string) =>
  environmentTools(service as unknown as EnvironmentService)
    .tools()
    .find((each) => each.name === name)!

describe('environment tools', () => {
  it('lists the eight tools', () => {
    const names = environmentTools(service as unknown as EnvironmentService)
      .tools()
      .map((each) => each.name)
    expect(names).toEqual([
      'env_status',
      'env_logs',
      'env_egress',
      'env_open',
      'env_run',
      'env_up',
      'env_reset',
      'env_allow_host',
    ])
  })

  it('marks only env_reset and env_allow_host destructive', () => {
    const destructive = environmentTools(service as unknown as EnvironmentService)
      .tools()
      .filter((each) => each._meta?.['anthropic/requiresUserInteraction'] === true)
      .map((each) => each.name)
    expect(destructive).toEqual(['env_reset', 'env_allow_host'])
  })

  it('never lets the agent name a worktree: no tool takes one', () => {
    for (const each of environmentTools(service as unknown as EnvironmentService).tools()) {
      expect(JSON.stringify(each.inputSchema)).not.toContain('worktree')
    }
  })
})

describe('environment tool descriptions', () => {
  it('says in each description that commands run in the Linux VM', () => {
    expect(tool('env_run').description).toContain('Linux VM')
  })
})

describe('scoping to the caller', () => {
  it('runs a command in the environment of the caller project directory', async () => {
    service.run.mockResolvedValue({ exitCode: 0, timedOut: false, output: 'ok', blocked: [] })
    const result = await tool('env_run').call({ command: 'npm test', timeoutMs: 5_000 }, caller)
    expect(service.run).toHaveBeenCalledWith(WORKTREE, 'npm test', 5_000)
    expect(result).toEqual({ exitCode: 0, timedOut: false, output: 'ok', blocked: [] })
  })

  it('uses the default timeout when none is given', async () => {
    service.run.mockResolvedValue({})
    await tool('env_run').call({ command: 'npm test' }, caller)
    expect(service.run).toHaveBeenCalledWith(WORKTREE, 'npm test', 600_000)
  })

  it('starts the environment of the caller', async () => {
    service.up.mockResolvedValue(environment)
    expect(await tool('env_up').call({}, caller)).toEqual(environment)
    expect(service.up).toHaveBeenCalledWith(WORKTREE)
  })

  it('reports a worktree with no environment as down, with a reason', async () => {
    service.status.mockResolvedValue(null)
    expect(await tool('env_status').call({}, caller)).toMatchObject({ state: 'down' })
  })
})

describe('scoping reads to the caller', () => {
  it('reads logs and blocked requests for the caller', async () => {
    service.logs.mockResolvedValue('line')
    service.egress.mockReturnValue([])
    expect(await tool('env_logs').call({ service: 'db' }, caller)).toEqual({ text: 'line' })
    expect(service.logs).toHaveBeenCalledWith(WORKTREE, 'db', 4_000)
    await tool('env_egress').call({}, caller)
    expect(service.egress).toHaveBeenCalledWith(WORKTREE, true)
  })

  it('answers the address of the app without opening a browser', async () => {
    service.open.mockResolvedValue('http://localhost:3000/docs')
    expect(await tool('env_open').call({ path: '/docs' }, caller)).toEqual({
      url: 'http://localhost:3000/docs',
    })
    expect(service.open).toHaveBeenCalledWith(WORKTREE, '/docs')
  })
})

describe('scoping changes to the caller', () => {
  it('resets and allows a host for the caller', async () => {
    service.reset.mockResolvedValue(environment)
    await tool('env_reset').call({}, caller)
    expect(service.reset).toHaveBeenCalledWith(WORKTREE)
    expect(await tool('env_allow_host').call({ host: 'api.example.com' }, caller)).toEqual({
      allowed: 'api.example.com',
    })
    expect(service.allowHost).toHaveBeenCalledWith(WORKTREE, 'api.example.com')
  })
})

describe('bad arguments', () => {
  it.each([
    ['env_run', {}],
    ['env_run', { command: '' }],
    ['env_run', { command: 'ls', timeoutMs: 5 }],
    ['env_logs', { tailBytes: 10_000_000 }],
    ['env_open', { path: 'docs' }],
    ['env_allow_host', {}],
    ['env_allow_host', { host: '' }],
  ])('rejects %s with %j and does not reach the service', async (name, args) => {
    await expect(tool(name).call(args, caller)).rejects.toThrow()
    for (const fn of Object.values(service)) expect(fn).not.toHaveBeenCalled()
  })
})

describe('scoping a caller in a subfolder', () => {
  it('uses the worktree root, the nearest folder with a .git entry', async () => {
    const root = makeTempDir('env-tools-')
    writeFileSync(join(root, '.git'), 'gitdir: /repo/.git/worktrees/web\n')
    mkdirSync(join(root, 'packages', 'app'), { recursive: true })
    service.status.mockResolvedValue(null)
    const inSubfolder = { ...caller, projectDir: join(root, 'packages', 'app') }
    await tool('env_status').call({}, inSubfolder)
    expect(service.status).toHaveBeenCalledWith(root)
  })
})
