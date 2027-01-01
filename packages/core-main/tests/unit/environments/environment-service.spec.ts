import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { realpathSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { makeTempDir } from '../../../../test-support/src/temp-dir'
import {
  createEnvironmentService,
  environmentName,
  type EnvironmentService,
  type EnvironmentNotice,
} from '../../../src/environments/environment-service'
import type { EnvironmentStore } from '../../../src/environments/environment-store'
import type {
  EgressBinding,
  EnvHandle,
  EnvRuntime,
  ExecOptions,
  ExecResult,
  UpRequest,
} from '../../../src/environments/runtime/types'
import type { EgressGateway, GatewayPolicy } from '../../../src/environments/egress/types'
import type {
  EgressEvent,
  EgressMode,
  EnvSpec,
  Environment,
  EnvironmentsSettings,
  WorkspaceEnvironments,
} from '../../../../core-shared/src/schemas/environment.schema'
import { EnvironmentsSettingsSchema } from '../../../../core-shared/src/schemas/environment.schema'

const WORKTREE = '/repo/.claude/worktrees/web'
const OTHER = '/repo/.claude/worktrees/api'

const spec: EnvSpec = {
  source: '.devcontainer/devcontainer.json',
  image: 'node:22',
  build: null,
  forwardPorts: [3000],
  postCreateCommand: 'npm ci',
  containerEnv: {},
  volumes: [],
  workspaceFolder: '/workspace',
}

const blockEvent = (host: string): EgressEvent => ({
  at: '2026-12-11T10:00:00.000Z',
  host,
  method: 'GET',
  path: '/',
  action: 'block',
  status: null,
  rejectedBy: 'allowlist',
})

class FakeRuntime implements EnvRuntime {
  readonly id = 'apple-container' as const
  calls: string[]
  vms = new Map<string, EnvHandle>()
  availability: { ok: true } | { ok: false; reason: string } = { ok: true }
  mode: EgressMode = 'firewall'
  execResult: ExecResult = { exitCode: 0, stdout: '', stderr: '', timedOut: false }
  secureError: Error | null = null
  onExec: () => void | Promise<void> = () => {}
  buildOutput = ''
  bindings: EgressBinding[] = []

  constructor(calls: string[]) {
    this.calls = calls
  }
  async available() {
    return this.availability
  }
  async up(request: UpRequest): Promise<EnvHandle> {
    this.calls.push(`runtime.up ${request.caCertPath}`)
    if (this.buildOutput) request.onOutput?.(this.buildOutput)
    const handle = { name: request.name, ip: '192.168.64.5', gatewayIp: '192.168.64.1' }
    this.vms.set(request.name, handle)
    return handle
  }
  async secureEgress(_handle: EnvHandle, binding: EgressBinding): Promise<EgressMode> {
    this.calls.push('runtime.secureEgress')
    this.bindings.push(binding)
    if (this.secureError) throw this.secureError
    return this.mode
  }
  async exec(_handle: EnvHandle, command: string, options: ExecOptions): Promise<ExecResult> {
    this.calls.push(`exec ${command}`)
    options.onOutput?.(`${this.execResult.stdout}${this.execResult.stderr}`)
    await this.onExec()
    return this.execResult
  }
  async purge(name: string) {
    this.calls.push(`runtime.purge ${name}`)
  }
  async inspect(name: string) {
    return this.vms.get(name) ?? null
  }
  downError: Error | null = null
  async down(name: string) {
    this.calls.push(`runtime.down ${name}`)
    if (this.downError) throw this.downError
    this.vms.delete(name)
  }
}

class FakeGateway implements EgressGateway {
  calls: string[]
  policies: GatewayPolicy[] = []
  listeners = new Set<(envName: string, event: EgressEvent) => void>()
  stored: EgressEvent[] = []
  constructor(calls: string[]) {
    this.calls = calls
  }
  async attach(policy: GatewayPolicy): Promise<EgressBinding> {
    this.calls.push('gateway.attach')
    this.policies.push(policy)
    return { gatewayIp: policy.gatewayIp, proxyPort: 8080, env: {} }
  }
  async detach(envName: string) {
    this.calls.push(`gateway.detach ${envName}`)
  }
  events(_envName: string, options: { blockedOnly: boolean; limit: number }) {
    return this.stored.filter((e) => !options.blockedOnly || e.action === 'block')
  }
  onEvent(listener: (envName: string, event: EgressEvent) => void) {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  async stop() {}
  emit(envName: string, event: EgressEvent) {
    for (const listener of this.listeners) listener(envName, event)
  }
}

function memoryStore(): EnvironmentStore {
  const rows = new Map<string, Environment>()
  return {
    init: async () => {},
    list: async () => [...rows.values()],
    get: async (worktree) => rows.get(worktree) ?? null,
    save: async (environment) => void rows.set(environment.worktree, environment),
  }
}

interface Rig {
  service: EnvironmentService
  runtime: FakeRuntime
  gateway: FakeGateway
  store: EnvironmentStore
  calls: string[]
  notices: EnvironmentNotice[]
  settings: EnvironmentsSettings
  workspace: WorkspaceEnvironments
  hostsAdded: string[]
  specs: Map<string, EnvSpec | null>
  repoRoots: Map<string, string | null>
  repoRootLookups: string[]
}

let rig: Rig

function serviceOver(next: Rig): EnvironmentService {
  return createEnvironmentService({
    runtime: next.runtime,
    gateway: next.gateway,
    store: next.store,
    readEnvSpec: async (worktree) => next.specs.get(worktree) ?? null,
    repoRootOf: async (worktree) => {
      next.repoRootLookups.push(worktree)
      return next.repoRoots.get(worktree) ?? null
    },
    ensureCa: async () => '/state/ca/ca.crt',
    settings: () => next.settings,
    workspace: {
      idOf: () => 'ws-1',
      read: () => next.workspace,
      addHost: (_worktree, host) => void next.hostsAdded.push(host),
    },
    notify: (notice) => void next.notices.push(notice),
    now: () => new Date('2026-12-11T10:00:00.000Z'),
  })
}

function buildRig(): Rig {
  const calls: string[] = []
  const runtime = new FakeRuntime(calls)
  const gateway = new FakeGateway(calls)
  const store = memoryStore()
  const specs = new Map<string, EnvSpec | null>([[WORKTREE, spec]])
  const next: Rig = {
    runtime,
    gateway,
    store,
    calls,
    specs,
    repoRoots: new Map([[WORKTREE, '/repo']]),
    repoRootLookups: [],
    notices: [],
    hostsAdded: [],
    settings: EnvironmentsSettingsSchema.parse({ enabled: true, allowlist: ['github.com'] }),
    workspace: { allowlist: ['api.example.com'], secrets: [], mcp: [] },
    service: undefined as unknown as EnvironmentService,
  }
  next.service = serviceOver(next)
  return next
}

beforeEach(() => {
  rig = buildRig()
})

describe('up', () => {
  it('starts the VM idle, then the gateway, then closes egress, then runs post-create', async () => {
    const environment = await rig.service.up(WORKTREE)
    expect(rig.calls).toEqual([
      'runtime.up /state/ca/ca.crt',
      'gateway.attach',
      'runtime.secureEgress',
      'exec npm ci',
    ])
    expect(environment).toMatchObject({
      worktree: WORKTREE,
      state: 'up',
      ip: '192.168.64.5',
      url: 'http://localhost:3000',
      egress: 'firewall',
      reason: null,
      startedAt: '2026-12-11T10:00:00.000Z',
    })
    expect(await rig.service.status(WORKTREE)).toEqual(environment)
  })

  it('gives the gateway the workspace, both allowlists and the VM address', async () => {
    await rig.service.up(WORKTREE)
    expect(rig.gateway.policies[0]).toMatchObject({
      envName: environmentName(WORKTREE),
      workspaceId: 'ws-1',
      allowlist: ['github.com', 'api.example.com'],
      gatewayIp: '192.168.64.1',
    })
  })
})

describe('up when running', () => {
  it('does nothing when the environment is already up', async () => {
    await rig.service.up(WORKTREE)
    rig.calls.length = 0
    expect((await rig.service.up(WORKTREE)).state).toBe('up')
    expect(rig.calls).toEqual([])
  })
})

describe('up refusals', () => {
  it('fails with a reason when the worktree has no devcontainer', async () => {
    const environment = await rig.service.up(OTHER)
    expect(environment).toMatchObject({
      state: 'failed',
      reason: 'No .devcontainer/devcontainer.json in this worktree',
    })
    expect(rig.calls).toEqual([])
  })

  it('fails with the runtime reason when the backend is unavailable', async () => {
    rig.runtime.availability = { ok: false, reason: 'The container service is not running.' }
    expect(await rig.service.up(WORKTREE)).toMatchObject({
      state: 'failed',
      reason: 'The container service is not running.',
    })
    expect(rig.calls).toEqual([])
  })
})

describe('up cap', () => {
  it('refuses a start past maxRunning and counts starting and up environments', async () => {
    rig.settings = EnvironmentsSettingsSchema.parse({ enabled: true, maxRunning: 1 })
    rig.specs.set(OTHER, spec)
    await rig.service.up(OTHER)
    rig.calls.length = 0
    expect(await rig.service.up(WORKTREE)).toMatchObject({
      state: 'failed',
      reason: '1 environments are running; stop one first',
    })
    expect(rig.calls).toEqual([])
  })

  it('does not count a failed or stopped environment against maxRunning', async () => {
    rig.settings = EnvironmentsSettingsSchema.parse({ enabled: true, maxRunning: 1 })
    rig.specs.set(OTHER, spec)
    await rig.service.up(OTHER)
    await rig.service.down(OTHER)
    expect((await rig.service.up(WORKTREE)).state).toBe('up')
  })
})

describe('up outcomes', () => {
  it('warns when the image has no nft and egress is proxy-only', async () => {
    rig.runtime.mode = 'proxy-only'
    expect(await rig.service.up(WORKTREE)).toMatchObject({
      state: 'up',
      egress: 'proxy-only',
      reason: 'Egress is proxy-only: the image has no nft, so a program can get around the proxy',
    })
  })
})

describe('up failures', () => {
  it('fails with the output tail when post-create fails, and removes the VM and the gateway', async () => {
    rig.runtime.execResult = { exitCode: 1, stdout: '', stderr: 'npm ERR! 404', timedOut: false }
    const environment = await rig.service.up(WORKTREE)
    expect(environment.state).toBe('failed')
    expect(environment.reason).toContain('npm ERR! 404')
    expect(rig.calls).toContain(`runtime.down ${environmentName(WORKTREE)}`)
    expect(rig.calls).toContain(`gateway.detach ${environmentName(WORKTREE)}`)
    expect(rig.notices).toEqual([
      expect.objectContaining({
        type: 'error',
        destination: { kind: 'environment', worktree: WORKTREE },
      }),
    ])
  })

  it('cleans up and records the failure when closing egress throws', async () => {
    rig.runtime.secureError = new Error('nft add rule failed')
    const environment = await rig.service.up(WORKTREE)
    expect(environment).toMatchObject({ state: 'failed', reason: 'nft add rule failed' })
    expect(rig.calls.slice(-2)).toEqual([
      `runtime.down ${environmentName(WORKTREE)}`,
      `gateway.detach ${environmentName(WORKTREE)}`,
    ])
  })
})

describe('up when off', () => {
  it('refuses every start when environments are turned off', async () => {
    rig.settings = EnvironmentsSettingsSchema.parse({ enabled: false })
    expect(await rig.service.up(WORKTREE)).toMatchObject({
      state: 'failed',
      reason: 'Environments are turned off in Settings',
    })
    expect(rig.calls).toEqual([])
  })
})

describe('readiness', () => {
  it('is ready for a worktree with a spec, and starts nothing', async () => {
    expect(await rig.service.readiness(WORKTREE)).toEqual({ state: 'ready', reason: null })
    expect(rig.calls).toEqual([])
    expect(await rig.service.status(WORKTREE)).toBeNull()
  })
})

describe('readiness refusals', () => {
  it('is off with the Settings reason when environments are turned off', async () => {
    rig.settings = EnvironmentsSettingsSchema.parse({ enabled: false })
    expect(await rig.service.readiness(WORKTREE)).toEqual({
      state: 'off',
      reason: 'Environments are turned off in Settings',
    })
  })

  it('is unavailable with the runtime reason when the backend is unavailable', async () => {
    rig.runtime.availability = { ok: false, reason: 'The container service is not running.' }
    expect(await rig.service.readiness(WORKTREE)).toEqual({
      state: 'unavailable',
      reason: 'The container service is not running.',
    })
  })

  it('is no-spec for a worktree with no devcontainer', async () => {
    expect(await rig.service.readiness(OTHER)).toEqual({
      state: 'no-spec',
      reason: 'No .devcontainer/devcontainer.json in this worktree',
    })
  })
})

describe('readiness when full', () => {
  it('is full when maxRunning environments are running, and starts nothing', async () => {
    rig.settings = EnvironmentsSettingsSchema.parse({ enabled: true, maxRunning: 1 })
    rig.specs.set(OTHER, spec)
    await rig.service.up(OTHER)
    rig.calls.length = 0
    expect(await rig.service.readiness(WORKTREE)).toEqual({
      state: 'full',
      reason: '1 environments are running; stop one first',
    })
    expect(rig.calls).toEqual([])
    expect(await rig.service.status(WORKTREE)).toBeNull()
  })
})

describe('down and reset', () => {
  it('stops the VM and the gateway and records state down', async () => {
    await rig.service.up(WORKTREE)
    const environment = await rig.service.down(WORKTREE)
    expect(environment).toMatchObject({ state: 'down', ip: null, url: null, egress: null })
    expect(rig.runtime.vms.size).toBe(0)
  })

  it('reset is down then up', async () => {
    await rig.service.up(WORKTREE)
    rig.calls.length = 0
    expect((await rig.service.reset(WORKTREE)).state).toBe('up')
    expect(rig.calls[0]).toBe(`runtime.down ${environmentName(WORKTREE)}`)
    expect(rig.calls).toContain('runtime.up /state/ca/ca.crt')
  })
})

describe('run', () => {
  it('returns the exit code and the last 10000 characters of the output', async () => {
    await rig.service.up(WORKTREE)
    rig.runtime.execResult = {
      exitCode: 2,
      stdout: `${'a'.repeat(9_000)}${'b'.repeat(9_000)}`,
      stderr: 'boom',
      timedOut: false,
    }
    const result = await rig.service.run(WORKTREE, 'npm test', 60_000)
    expect(result.exitCode).toBe(2)
    expect(result.output).toHaveLength(10_000)
    expect(result.output.endsWith('boom')).toBe(true)
  })

  it('lists the hosts blocked while the command ran, and not the earlier ones', async () => {
    await rig.service.up(WORKTREE)
    const name = environmentName(WORKTREE)
    rig.gateway.emit(name, blockEvent('before.example.com'))
    rig.runtime.onExec = () => {
      rig.gateway.emit(name, blockEvent('during.example.com'))
      rig.gateway.emit(name, blockEvent('during.example.com'))
      rig.gateway.emit('terminator-other', blockEvent('elsewhere.example.com'))
    }
    const result = await rig.service.run(WORKTREE, 'npm test', 60_000)
    expect(result.blocked).toEqual(['during.example.com'])
  })
})

describe('run after the command exits', () => {
  afterEach(() => vi.useRealTimers())

  it('still lists a block the gateway logs just after the command exits', async () => {
    await rig.service.up(WORKTREE)
    const name = environmentName(WORKTREE)
    vi.useFakeTimers()
    const running = rig.service.run(WORKTREE, 'npm test', 60_000)
    await vi.advanceTimersByTimeAsync(100)
    rig.gateway.emit(name, blockEvent('late.example.com'))
    await vi.advanceTimersByTimeAsync(100)
    expect((await running).blocked).toEqual(['late.example.com'])
  })
})

describe('run refusals', () => {
  it('says so when the environment is not running', async () => {
    await expect(rig.service.run(WORKTREE, 'npm test', 60_000)).rejects.toThrow(
      'This environment is not running'
    )
  })

  it('refuses when environments are turned off', async () => {
    rig.settings = EnvironmentsSettingsSchema.parse({ enabled: false })
    await expect(rig.service.run(WORKTREE, 'ls', 1_000)).rejects.toThrow(
      'Environments are turned off in Settings'
    )
  })
})

describe('blocked requests', () => {
  it('counts blocks on the environment and notifies once per host', async () => {
    await rig.service.up(WORKTREE)
    const name = environmentName(WORKTREE)
    rig.gateway.emit(name, blockEvent('evil.example.com'))
    rig.gateway.emit(name, blockEvent('evil.example.com'))
    rig.gateway.emit(name, blockEvent('other.example.com'))
    expect((await rig.service.status(WORKTREE))?.blocked).toBe(3)
    expect(rig.notices.filter((n) => n.type === 'warning').map((n) => n.key)).toEqual([
      `environments.blocked.${name}.evil.example.com`,
      `environments.blocked.${name}.other.example.com`,
    ])
    expect(rig.notices[0].destination).toEqual({ kind: 'environment', worktree: WORKTREE })
  })

  it('ignores events of an environment it does not know', async () => {
    rig.gateway.emit('terminator-unknown', blockEvent('evil.example.com'))
    expect(rig.notices).toEqual([])
  })
})

describe('allowHost', () => {
  it('adds the host to the workspace list and attaches the gateway again with it', async () => {
    await rig.service.up(WORKTREE)
    rig.workspace = { ...rig.workspace, allowlist: [...rig.workspace.allowlist, 'new.example.com'] }
    await rig.service.allowHost(WORKTREE, 'new.example.com')
    expect(rig.hostsAdded).toEqual(['new.example.com'])
    expect(rig.gateway.policies.at(-1)?.allowlist).toContain('new.example.com')
    expect(rig.runtime.bindings).toHaveLength(2)
  })

  it('refuses when the environment is not running', async () => {
    await expect(rig.service.allowHost(WORKTREE, 'x.example.com')).rejects.toThrow(
      'This environment is not running'
    )
    expect(rig.hostsAdded).toEqual([])
  })
})

describe('reconcile', () => {
  it('stops a recorded environment whose VM is gone', async () => {
    await rig.service.up(WORKTREE)
    rig.runtime.vms.clear()
    await rig.service.reconcile()
    expect(await rig.service.status(WORKTREE)).toMatchObject({ state: 'down', ip: null })
  })

  it('stops a VM that outlived the app, because its gateway died with the app', async () => {
    await rig.service.up(WORKTREE)
    await rig.service.reconcile()
    expect(await rig.service.status(WORKTREE)).toMatchObject({ state: 'down', ip: null })
    expect(rig.runtime.vms.size).toBe(0)
  })
})

describe('stopAll', () => {
  it('stops every running environment', async () => {
    rig.specs.set(OTHER, spec)
    await rig.service.up(WORKTREE)
    await rig.service.up(OTHER)
    await rig.service.stopAll()
    expect((await rig.service.list()).map((e) => e.state)).toEqual(['down', 'down'])
  })

  it('also clears a failed environment, so none is left listed', async () => {
    rig.specs.set(OTHER, null)
    await rig.service.up(WORKTREE)
    expect((await rig.service.up(OTHER)).state).toBe('failed')
    await rig.service.stopAll()
    expect((await rig.service.list()).map((e) => e.state)).toEqual(['down', 'down'])
  })
})

describe('a worktree reached through a symlink', () => {
  it('is one environment under its real path, whichever path the caller gives', async () => {
    const real = realpathSync(makeTempDir('env-real-'))
    const link = join(makeTempDir('env-link-'), 'wt')
    symlinkSync(real, link)
    rig.specs.set(real, rig.specs.get(WORKTREE) ?? null)
    await rig.service.up(link)
    expect((await rig.service.status(real))?.state).toBe('up')
    expect((await rig.service.status(link))?.worktree).toBe(real)
  })
})

describe('logs', () => {
  it('holds the post-create and each command with its output, newest last', async () => {
    rig.runtime.execResult = {
      exitCode: 0,
      stdout: 'added 12 packages\n',
      stderr: '',
      timedOut: false,
    }
    await rig.service.up(WORKTREE)
    rig.runtime.execResult = { exitCode: 1, stdout: '', stderr: '1 failing\n', timedOut: false }
    await rig.service.run(WORKTREE, 'npm test', 60_000)
    expect(await rig.service.logs(WORKTREE, 4_000)).toBe(
      '$ npm ci\nadded 12 packages\n$ npm test\n1 failing\n'
    )
    expect(await rig.service.logs(WORKTREE, 10)).toBe('1 failing\n')
  })
})

describe('logs while it starts', () => {
  it('shows the post-create output while the environment is still starting', async () => {
    rig.runtime.execResult = {
      exitCode: 0,
      stdout: 'added 12 packages\n',
      stderr: '',
      timedOut: false,
    }
    let finishPostCreate = (): void => {}
    let postCreateRuns = (): void => {}
    const running = new Promise<void>((resolve) => (postCreateRuns = resolve))
    rig.runtime.onExec = () => {
      postCreateRuns()
      return new Promise((resolve) => (finishPostCreate = resolve))
    }
    const starting = rig.service.up(WORKTREE)
    await running

    await expect(rig.service.logs(WORKTREE, 4_000)).resolves.toBe('$ npm ci\nadded 12 packages\n')

    finishPostCreate()
    await starting
  })
})

describe('logs of a start that ended', () => {
  it('keeps the post-create output after the start fails', async () => {
    rig.runtime.execResult = { exitCode: 1, stdout: '', stderr: 'npm ERR! 404', timedOut: false }
    expect((await rig.service.up(WORKTREE)).state).toBe('failed')

    await expect(rig.service.logs(WORKTREE, 4_000)).resolves.toBe('$ npm ci\nnpm ERR! 404\n')
  })

  it('holds the image build output ahead of the post-create', async () => {
    rig.runtime.buildOutput = '#1 [1/2] FROM docker.io/library/alpine:3.22\n'
    await rig.service.up(WORKTREE)

    await expect(rig.service.logs(WORKTREE, 4_000)).resolves.toBe(
      '#1 [1/2] FROM docker.io/library/alpine:3.22\n$ npm ci\n'
    )
  })
})

describe('up twice at once', () => {
  it('starts one VM and gives both callers the same environment', async () => {
    const [first, second] = await Promise.all([rig.service.up(WORKTREE), rig.service.up(WORKTREE)])
    expect(rig.calls.filter((call) => call.startsWith('runtime.up'))).toHaveLength(1)
    expect(second).toEqual(first)
  })
})

describe('reconcile when a VM will not stop', () => {
  it('marks every recorded environment failed and goes on to the next', async () => {
    rig.specs.set(OTHER, spec)
    await rig.service.up(WORKTREE)
    await rig.service.up(OTHER)
    rig.runtime.downError = new Error('container service is not running')
    await rig.service.reconcile()
    expect((await rig.service.list()).map((environment) => environment.state)).toEqual([
      'failed',
      'failed',
    ])
    expect((await rig.service.status(WORKTREE))?.reason).toMatch(/did not stop/)
  })
})

describe('remove', () => {
  it('stops the VM, then deletes its volumes and image', async () => {
    await rig.service.up(WORKTREE)
    rig.calls.length = 0
    await rig.service.remove(WORKTREE)
    const name = environmentName(WORKTREE)
    expect(rig.calls).toEqual([
      `runtime.down ${name}`,
      `gateway.detach ${name}`,
      `runtime.purge ${name}`,
    ])
  })
})

describe('repoRoot — the list', () => {
  it('lists each environment with the main checkout folder of its repository', async () => {
    rig.specs.set(OTHER, spec)
    rig.repoRoots.set(OTHER, '/other-repo')
    await rig.service.up(WORKTREE)
    await rig.service.up(OTHER)
    const listed = await rig.service.list()
    expect(listed.map(({ worktree, repoRoot }) => ({ worktree, repoRoot }))).toEqual([
      { worktree: WORKTREE, repoRoot: '/repo' },
      { worktree: OTHER, repoRoot: '/other-repo' },
    ])
  })

  it('lists null for a worktree that is not in a git repository', async () => {
    rig.specs.set(OTHER, spec)
    rig.repoRoots.set(OTHER, null)
    await rig.service.up(OTHER)
    expect((await rig.service.list())[0]?.repoRoot).toBeNull()
  })
})

describe('repoRoot — change events and lookups', () => {
  it('sends the main checkout folder with every change event', async () => {
    const changes: Environment[][] = []
    rig.service.onChanged((environments) => void changes.push(environments))
    await rig.service.up(WORKTREE)
    expect(changes.length).toBeGreaterThan(0)
    expect(new Set(changes.flat().map((environment) => environment.repoRoot))).toEqual(
      new Set(['/repo'])
    )
  })

  it('looks a worktree up once however often the list is read', async () => {
    await rig.service.up(WORKTREE)
    await rig.service.list()
    await rig.service.list()
    expect(rig.repoRootLookups).toEqual([WORKTREE])
  })
})
