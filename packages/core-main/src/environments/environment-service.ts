import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import type {
  EgressEvent,
  EnvRunResult,
  EnvSpec,
  Environment,
  EnvironmentsSettings,
  WorkspaceEnvironments,
} from '../../../core-shared/src/schemas/environment.schema.js'
import {
  isRunningEnvironment,
  type EnvironmentReadiness,
} from '../../../core-shared/src/schemas/environment.schema.js'
import type { AlertDestination } from '../../../core-shared/src/schemas/alert-destination.schema.js'
import type { EgressGateway } from './egress/types.js'
import type { EnvironmentStore } from './environment-store.js'
import { tailOf } from './runtime/support.js'
import type {
  Availability,
  EnvHandle,
  EnvRuntime,
  ExecOptions,
  ExecResult,
} from './runtime/types.js'

// The Environment service: one VM per worktree, its egress gateway, and the record of both.
// Everything it touches comes in through `deps`, so unit tests start no process.

const OFF = 'Environments are turned off in Settings'
const NOT_RUNNING = 'This environment is not running. Start it with env_up.'
const NO_SPEC = 'No .devcontainer/devcontainer.json in this worktree'
const PROXY_ONLY =
  'Egress is proxy-only: the image has no nft, so a program can get around the proxy'
/** The same ceiling as MAX_CONTEXT_CHARS in integrations/agent-context.ts, which imports electron. */
const OUTPUT_CHARS = 10_000
const FAILURE_TAIL_CHARS = 2_000
const POST_CREATE_TIMEOUT_MS = 30 * 60_000
const EVENT_LIMIT = 200
/** As much as `env_logs` can ask for. */
const LOG_CHARS = 64_000

export interface EnvironmentNotice {
  type: 'error' | 'warning'
  /** Unique per notification kind, so each can be configured on its own. */
  key: string
  title: string
  message: string
  /** Where a click on the notice leads. */
  destination: AlertDestination
}

/** What the service needs of a worktree's workspace: its extra egress rules. */
export interface EnvironmentWorkspace {
  /** The workspace the worktree belongs to, or null. */
  idOf(worktree: string): string | null
  read(worktree: string): WorkspaceEnvironments
  addHost(worktree: string, host: string): void
}

export interface EnvironmentServiceDeps {
  runtime: EnvRuntime
  gateway: EgressGateway
  store: EnvironmentStore
  readEnvSpec: (worktree: string) => Promise<EnvSpec | null>
  /** The main checkout folder of the worktree's repository, or null when it is not in one. */
  repoRootOf: (worktree: string) => Promise<string | null>
  /** Makes the gateway's certificate authority once; returns the certificate's path. */
  ensureCa: () => Promise<string>
  settings: () => EnvironmentsSettings
  workspace: EnvironmentWorkspace
  notify: (notice: EnvironmentNotice) => void
  now: () => Date
}

export interface EnvironmentService {
  availability(): Promise<Availability>
  /** Read-only: checks what `up` checks, and starts nothing. */
  readiness(worktree: string): Promise<EnvironmentReadiness>
  list(): Promise<Environment[]>
  status(worktree: string): Promise<Environment | null>
  up(worktree: string): Promise<Environment>
  down(worktree: string): Promise<Environment | null>
  /** Stops the environment for good: its VM, its volumes and its image. Throws when it won't stop. */
  remove(worktree: string): Promise<void>
  reset(worktree: string): Promise<Environment>
  run(worktree: string, command: string, timeoutMs: number): Promise<EnvRunResult>
  /** The end of what ran for the VM, while it starts too: its image build, its postCreateCommand
   * and each `run`, with their output. */
  logs(worktree: string, tailBytes: number): Promise<string>
  egress(worktree: string, blockedOnly: boolean): EgressEvent[]
  allowHost(worktree: string, host: string): Promise<void>
  /** The address of the forwarded app, with `path` on the end. */
  open(worktree: string, path: string): Promise<string>
  /** Stops every VM recorded as up whose VM is gone from the runtime. */
  reconcile(): Promise<void>
  stopAll(): Promise<void>
  onChanged(listener: (environments: Environment[]) => void): () => void
}

/** Stable per worktree, and safe as a container name. */
export function environmentName(worktree: string): string {
  return `terminator-${createHash('sha1').update(worktree).digest('hex').slice(0, 8)}`
}

const BLOCK_SETTLE_MS = 200

/** One key per worktree: `/var/x` and `/private/var/x` are the same folder on macOS. A path that
 * is gone, such as a removed worktree, stays as given. */
export function realWorktree(worktree: string): string {
  try {
    return realpathSync.native(worktree)
  } catch {
    return worktree
  }
}

const isRunning = isRunningEnvironment

type Preflight =
  | { ok: true; spec: EnvSpec }
  | { ok: false; state: 'no-spec' | 'unavailable' | 'full'; reason: string }

/** A command in flight: the hosts the gateway refused while it ran. */
interface BlockWatcher {
  envName: string
  hosts: Set<string>
}

class Environments implements EnvironmentService {
  /** Store writes started by gateway events; reads wait for them. */
  private pending: Promise<void> = Promise.resolve()
  private readonly worktrees = new Map<string, string>()
  private readonly watchers = new Set<BlockWatcher>()
  private readonly notifiedHosts = new Map<string, Set<string>>()
  private readonly listeners = new Set<(environments: Environment[]) => void>()
  /** One start per worktree: a second `up` while one runs waits for it. */
  private readonly starts = new Map<string, Promise<Environment>>()
  private readonly ranLogs = new Map<string, string>()
  /** One repoRoot lookup per worktree per run. */
  private readonly repoRoots = new Map<string, Promise<string | null>>()

  constructor(private readonly deps: EnvironmentServiceDeps) {
    deps.gateway.onEvent((envName, event) => this.onEgressEvent(envName, event))
  }

  async availability(): Promise<Availability> {
    const settings = this.deps.settings()
    if (!settings.enabled) return { ok: false, reason: OFF }
    return this.deps.runtime.available()
  }

  async readiness(given: string): Promise<EnvironmentReadiness> {
    const settings = this.deps.settings()
    if (!settings.enabled) return { state: 'off', reason: OFF }
    const preflight = await this.preflight(realWorktree(given), settings)
    if (!preflight.ok) return { state: preflight.state, reason: preflight.reason }
    return { state: 'ready', reason: null }
  }

  async list(): Promise<Environment[]> {
    await this.pending
    return this.withRepoRoots(await this.deps.store.list())
  }

  private withRepoRoots(environments: Environment[]): Promise<Environment[]> {
    return Promise.all(
      environments.map(async (environment) => ({
        ...environment,
        repoRoot: await this.cachedRepoRoot(environment.worktree),
      }))
    )
  }

  private cachedRepoRoot(worktree: string): Promise<string | null> {
    const known = this.repoRoots.get(worktree)
    if (known) return known
    const lookup = this.deps.repoRootOf(worktree)
    this.repoRoots.set(worktree, lookup)
    return lookup
  }

  async status(given: string): Promise<Environment | null> {
    const worktree = realWorktree(given)
    await this.pending
    return this.deps.store.get(worktree)
  }

  async up(given: string): Promise<Environment> {
    const worktree = realWorktree(given)
    const started = this.starts.get(worktree)
    if (started) return started
    const start = this.start(worktree).finally(() => this.starts.delete(worktree))
    this.starts.set(worktree, start)
    return start
  }

  private async start(worktree: string): Promise<Environment> {
    const current = await this.status(worktree)
    if (current !== null && isRunning(current)) return current
    const settings = this.deps.settings()
    if (!settings.enabled) return this.fail(this.blank(worktree), OFF)
    const preflight = await this.preflight(worktree, settings)
    const blank = this.blank(worktree)
    if (!preflight.ok) return this.fail(blank, preflight.reason)
    this.worktrees.set(blank.id, worktree)
    this.notifiedHosts.delete(blank.id)
    this.ranLogs.delete(blank.id)
    const starting = await this.write({ ...blank, state: 'starting' })
    try {
      return await this.bringUp(starting, preflight.spec)
    } catch (error) {
      await this.cleanUp(starting)
      return this.fail(starting, error instanceof Error ? error.message : String(error))
    }
  }

  async down(given: string): Promise<Environment | null> {
    const worktree = realWorktree(given)
    const environment = await this.status(worktree)
    if (environment === null) return null
    await this.write({ ...environment, state: 'stopping' })
    try {
      await this.deps.runtime.down(environment.id)
      await this.deps.gateway.detach(environment.id)
    } catch (error) {
      return this.fail(environment, error instanceof Error ? error.message : String(error))
    }
    return this.write({ ...this.blank(worktree), state: 'down' })
  }

  async remove(given: string): Promise<void> {
    const worktree = realWorktree(given)
    const environment = await this.status(worktree)
    if (environment === null) return
    const stopped = await this.down(worktree)
    if (stopped?.state === 'failed') throw new Error(stopped.reason ?? 'The VM did not stop')
    await this.deps.runtime.purge(environment.id)
  }

  async reset(worktree: string): Promise<Environment> {
    await this.down(worktree)
    return this.up(worktree)
  }

  async run(given: string, command: string, timeoutMs: number): Promise<EnvRunResult> {
    const worktree = realWorktree(given)
    const environment = await this.running(worktree)
    const handle = await this.handleOf(environment)
    const watcher: BlockWatcher = { envName: environment.id, hosts: new Set() }
    this.watchers.add(watcher)
    try {
      const result = await this.execLogged(handle, command, { timeoutMs })
      // iron-proxy logs a refusal about 10 ms after the connection ends, so wait a little for it.
      await new Promise((resolve) => setTimeout(resolve, BLOCK_SETTLE_MS))
      return {
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        output: `${result.stdout}${result.stderr}`.slice(-OUTPUT_CHARS),
        blocked: [...watcher.hosts],
      }
    } finally {
      this.watchers.delete(watcher)
    }
  }

  async logs(given: string, tailBytes: number): Promise<string> {
    this.requireEnabled()
    const envName = environmentName(realWorktree(given))
    return tailOf(this.ranLogs.get(envName) ?? '', tailBytes)
  }

  egress(given: string, blockedOnly: boolean): EgressEvent[] {
    const worktree = realWorktree(given)
    this.requireEnabled()
    return this.deps.gateway.events(environmentName(worktree), { blockedOnly, limit: EVENT_LIMIT })
  }

  async allowHost(given: string, host: string): Promise<void> {
    const worktree = realWorktree(given)
    const environment = await this.running(worktree)
    this.deps.workspace.addHost(worktree, host)
    await this.secure(environment, await this.handleOf(environment))
  }

  async open(given: string, path: string): Promise<string> {
    const worktree = realWorktree(given)
    const { url } = await this.running(worktree)
    if (url === null) throw new Error('This environment forwards no ports.')
    return `${url}${path}`
  }

  // Runs at app start. Each gateway died with the last app, so a VM that outlived it cannot reach
  // anything: stop it, and the next `up` builds a fresh one.
  async reconcile(): Promise<void> {
    for (const environment of await this.list()) {
      this.worktrees.set(environment.id, environment.worktree)
      if (!isRunning(environment) && environment.state !== 'stopping') continue
      try {
        await this.deps.runtime.down(environment.id)
        await this.write({ ...this.blank(environment.worktree), state: 'down' })
      } catch (error) {
        // Marked failed, not up: with its gateway gone it can reach nothing.
        await this.fail(environment, `The VM left from the last run did not stop: ${String(error)}`)
      }
    }
  }

  async stopAll(): Promise<void> {
    const listed = (await this.list()).filter((environment) => environment.state !== 'down')
    await Promise.all(listed.map((environment) => this.down(environment.worktree)))
  }

  onChanged(listener: (environments: Environment[]) => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  private requireEnabled(): void {
    if (!this.deps.settings().enabled) throw new Error(OFF)
  }

  private blank(worktree: string): Environment {
    return {
      id: environmentName(worktree),
      worktree,
      backend: this.deps.runtime.id,
      state: 'down',
      ip: null,
      url: null,
      ports: [],
      egress: null,
      blocked: 0,
      reason: null,
      startedAt: null,
    }
  }

  private async running(worktree: string): Promise<Environment> {
    this.requireEnabled()
    const environment = await this.status(worktree)
    if (environment === null || environment.state !== 'up') throw new Error(NOT_RUNNING)
    return environment
  }

  private async handleOf(environment: Environment): Promise<EnvHandle> {
    const handle = await this.deps.runtime.inspect(environment.id)
    if (handle === null) throw new Error('The VM is gone. Reset the environment to start it again.')
    return handle
  }

  private async preflight(worktree: string, settings: EnvironmentsSettings): Promise<Preflight> {
    const spec = await this.deps.readEnvSpec(worktree)
    if (spec === null) return { ok: false, state: 'no-spec', reason: NO_SPEC }
    const availability = await this.deps.runtime.available()
    if (!availability.ok) return { ok: false, state: 'unavailable', reason: availability.reason }
    const running = (await this.list()).filter(isRunning).length
    if (running >= settings.maxRunning) {
      return {
        ok: false,
        state: 'full',
        reason: `${running} environments are running; stop one first`,
      }
    }
    return { ok: true, spec }
  }

  // The order is fixed: the host's VM address exists only once the VM runs, the gateway binds
  // to it, and only then can the VM's egress be closed.
  private async bringUp(starting: Environment, spec: EnvSpec): Promise<Environment> {
    const { settings, ensureCa, now } = this.deps
    const { cpus, memoryGb } = settings()
    const runtime = this.deps.runtime
    const handle = await runtime.up({
      name: starting.id,
      worktree: starting.worktree,
      spec,
      caCertPath: await ensureCa(),
      cpus,
      memoryGb,
      onOutput: (chunk) => this.appendLog(starting.id, chunk),
    })
    const mode = await this.secure(starting, handle)
    await this.postCreate(handle, spec)
    const [port] = spec.forwardPorts
    return this.write({
      ...starting,
      state: 'up',
      ip: handle.ip,
      url: port === undefined ? null : `http://localhost:${port}`,
      ports: spec.forwardPorts,
      egress: mode,
      reason: mode === 'proxy-only' ? PROXY_ONLY : null,
      startedAt: now().toISOString(),
    })
  }

  private async secure(environment: Environment, handle: EnvHandle) {
    if (handle.gatewayIp === null) {
      throw new Error('The VM has no network address, so the egress gateway cannot start.')
    }
    const workspace = this.deps.workspace.read(environment.worktree)
    const binding = await this.deps.gateway.attach({
      envName: environment.id,
      workspaceId: this.deps.workspace.idOf(environment.worktree),
      allowlist: [...new Set([...this.deps.settings().allowlist, ...workspace.allowlist])],
      secrets: workspace.secrets,
      mcp: workspace.mcp,
      gatewayIp: handle.gatewayIp,
    })
    return this.deps.runtime.secureEgress(handle, binding)
  }

  private async postCreate(handle: EnvHandle, spec: EnvSpec): Promise<void> {
    if (spec.postCreateCommand === null) return
    const result = await this.execLogged(handle, spec.postCreateCommand, {
      cwd: spec.workspaceFolder,
      timeoutMs: POST_CREATE_TIMEOUT_MS,
    })
    if (result.exitCode === 0 && !result.timedOut) return
    const tail = `${result.stdout}${result.stderr}`.slice(-FAILURE_TAIL_CHARS)
    throw new Error(`postCreateCommand failed (exit ${result.exitCode}): ${tail}`)
  }

  /** Best effort: the VM or the gateway may never have started. */
  private async cleanUp(environment: Environment): Promise<void> {
    await Promise.allSettled([
      this.deps.runtime.down(environment.id),
      this.deps.gateway.detach(environment.id),
    ])
  }

  private async fail(environment: Environment, reason: string): Promise<Environment> {
    const failed = { ...environment, state: 'failed' as const, reason, ip: null, url: null }
    this.deps.notify({
      type: 'error',
      key: 'environments.failed',
      title: 'Environment failed',
      message: reason,
      destination: { kind: 'environment', worktree: environment.worktree },
    })
    if (reason === OFF) return failed
    return this.write({ ...failed, egress: null, startedAt: null })
  }

  /** Runs a command in the VM and writes it and its output to the log as the output comes. */
  private async execLogged(
    handle: EnvHandle,
    command: string,
    options: ExecOptions
  ): Promise<ExecResult> {
    this.appendLog(handle.name, `$ ${command}\n`)
    const onOutput = (chunk: string): void => this.appendLog(handle.name, chunk)
    const result = await this.deps.runtime.exec(handle, command, { ...options, onOutput })
    if (!this.ranLogs.get(handle.name)?.endsWith('\n')) this.appendLog(handle.name, '\n')
    return result
  }

  private appendLog(envName: string, text: string): void {
    this.ranLogs.set(envName, `${this.ranLogs.get(envName) ?? ''}${text}`.slice(-LOG_CHARS))
  }

  private async write(environment: Environment): Promise<Environment> {
    await this.deps.store.save(environment)
    const all = await this.withRepoRoots(await this.deps.store.list())
    for (const listener of this.listeners) listener(all)
    return environment
  }

  private onEgressEvent(envName: string, event: EgressEvent): void {
    const worktree = this.worktrees.get(envName)
    if (worktree === undefined || event.action !== 'block') return
    const label = event.host || event.path
    for (const watcher of this.watchers) if (watcher.envName === envName) watcher.hosts.add(label)
    this.notifyOnce(envName, worktree, label)
    // A failed count must not stop the counts after it.
    this.pending = this.pending.then(() => this.countBlock(worktree)).catch(() => undefined)
  }

  private async countBlock(worktree: string): Promise<void> {
    const environment = await this.deps.store.get(worktree)
    if (environment !== null) await this.write({ ...environment, blocked: environment.blocked + 1 })
  }

  private notifyOnce(envName: string, worktree: string, label: string): void {
    const seen = this.notifiedHosts.get(envName) ?? new Set<string>()
    this.notifiedHosts.set(envName, seen)
    if (seen.has(label)) return
    seen.add(label)
    this.deps.notify({
      type: 'warning',
      key: `environments.blocked.${envName}.${label}`,
      title: 'Environment blocked a request',
      message: `${label} is not on the allowlist. Allow it from the environment, or leave it blocked.`,
      destination: { kind: 'environment', worktree },
    })
  }
}

export function createEnvironmentService(deps: EnvironmentServiceDeps): EnvironmentService {
  return new Environments(deps)
}
