import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import type {
  EgressEvent,
  EgressSecret,
} from '../../../../core-shared/src/schemas/environment.schema.js'
import type { EgressBinding } from '../runtime/types.js'
import { createAuditLog, parseAuditLine, type AuditLog } from './audit.js'
import { caPaths, ensureCa } from './ca.js'
import { buildProxyConfig, type ProxyPorts } from './config.js'
import type { EgressGateway, GatewayPolicy } from './types.js'

/** What the gateway needs of the process it starts. */
type ProxyProcess = Pick<ChildProcess, 'stderr' | 'kill' | 'once'>

export interface GatewayDeps {
  binaryPath: string
  /** Holds each environment's config and secret files, and the shared CA. */
  stateDir: string
  /** The real value of a workspace's secret, or null when none is stored. */
  resolveSecret: (workspaceId: string, name: string) => Promise<string | null>
  /** The next four are the real thing by default; specs fake them. */
  spawn?: (binaryPath: string, args: string[]) => ProxyProcess
  freePort?: (host: string) => Promise<number>
  waitForPort?: (host: string, port: number, signal: AbortSignal) => Promise<void>
  ensureCa?: (dir: string) => Promise<string>
}

interface Running {
  child: ProxyProcess
  /** Settles with why the process is gone: it exited, or it never started. */
  exited: Promise<string>
  dir: string
  log: AuditLog
  ports: ProxyPorts
  tokens: Record<string, string>
}

/** What a restart keeps: programs in the VM already hold the port and the tokens. */
type Kept = Pick<Running, 'log' | 'ports' | 'tokens'>

const PORT_POLL_MS = 50
const PORT_WAIT_MS = 10_000

function spawnProxy(binaryPath: string, args: string[]): ProxyProcess {
  return spawn(binaryPath, args, { stdio: ['ignore', 'ignore', 'pipe'] })
}

function bindFreePort(host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, host, () => {
      const { port } = server.address() as net.AddressInfo
      server.close(() => resolve(port))
    })
  })
}

function canConnect(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port })
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
}

/** Resolves once the port accepts connections: the proxy drops a first request that races it. */
async function waitUntilListening(host: string, port: number, signal: AbortSignal): Promise<void> {
  const deadline = Date.now() + PORT_WAIT_MS
  while (!signal.aborted && Date.now() < deadline) {
    if (await canConnect(host, port)) return
    await delay(PORT_POLL_MS)
  }
  if (!signal.aborted) throw new Error(`iron-proxy did not listen on ${host}:${port}`)
}

async function pickPorts(
  host: string,
  freePort: (host: string) => Promise<number>
): Promise<ProxyPorts> {
  const picked: number[] = []
  while (picked.length < 5) {
    const port = await freePort(host)
    if (!picked.includes(port)) picked.push(port)
  }
  const [dns, http, https, tunnel, metrics] = picked
  return { dns, http, https, tunnel, metrics }
}

interface PreparedSecrets {
  kept: EgressSecret[]
  secretFiles: Record<string, string>
  tokens: Record<string, string>
  missing: EgressSecret[]
}

/** Writes each secret that has a value to its own 0600 file, and gives it a proxy token. */
interface SecretSource {
  resolveSecret: GatewayDeps['resolveSecret']
  /** Tokens a restart keeps, by secret name. */
  keptTokens: Record<string, string>
}

async function prepareSecrets(
  policy: GatewayPolicy,
  dir: string,
  { resolveSecret, keptTokens }: SecretSource
): Promise<PreparedSecrets> {
  const prepared: PreparedSecrets = { kept: [], secretFiles: {}, tokens: {}, missing: [] }
  const secretsDir = join(dir, 'secrets')
  await mkdir(secretsDir, { recursive: true, mode: 0o700 })
  for (const secret of policy.secrets) {
    const value =
      policy.workspaceId === null ? null : await resolveSecret(policy.workspaceId, secret.name)
    if (value === null) {
      prepared.missing.push(secret)
      continue
    }
    const file = join(secretsDir, secret.name)
    await writeFile(file, value, { mode: 0o600 })
    prepared.kept.push(secret)
    prepared.secretFiles[secret.name] = file
    prepared.tokens[secret.name] =
      keptTokens[secret.name] ?? `proxy-${randomBytes(24).toString('hex')}`
  }
  return prepared
}

function missingSecretEvent(secret: EgressSecret): EgressEvent {
  return {
    at: new Date().toISOString(),
    host: secret.hosts[0],
    method: 'SECRET',
    path: secret.name,
    action: 'block',
    status: null,
    rejectedBy: 'secret-missing',
  }
}

type EventListener = (envName: string, event: EgressEvent) => void

class ProcessGateway implements EgressGateway {
  private readonly running = new Map<string, Running>()
  private readonly listeners = new Set<EventListener>()

  constructor(private readonly deps: GatewayDeps) {}

  async attach(policy: GatewayPolicy): Promise<EgressBinding> {
    const kept = this.running.get(policy.envName)
    await this.detach(policy.envName)
    const [entry, ports, prepared] = await this.start(policy, kept)
    this.running.set(policy.envName, entry)
    this.streamAudit(policy.envName, entry)
    for (const secret of prepared.missing) {
      this.record(policy.envName, entry.log, missingSecretEvent(secret))
    }
    try {
      await this.listening(policy, entry, ports.tunnel)
    } catch (error) {
      await this.detach(policy.envName)
      throw error
    }
    return { gatewayIp: policy.gatewayIp, proxyPort: ports.tunnel, env: prepared.tokens }
  }

  async detach(envName: string): Promise<void> {
    const entry = this.running.get(envName)
    if (!entry) return
    this.running.delete(envName)
    entry.child.kill()
    await entry.exited
    await rm(entry.dir, { recursive: true, force: true })
  }

  events(envName: string, options: { blockedOnly: boolean; limit: number }): EgressEvent[] {
    return this.running.get(envName)?.log.list(options) ?? []
  }

  onEvent(listener: EventListener): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  async stop(): Promise<void> {
    await Promise.all([...this.running.keys()].map((envName) => this.detach(envName)))
  }

  private record(envName: string, log: AuditLog, event: EgressEvent): void {
    log.push(event)
    for (const listener of this.listeners) listener(envName, event)
  }

  private async start(
    policy: GatewayPolicy,
    kept: Kept | undefined
  ): Promise<[Running, ProxyPorts, PreparedSecrets]> {
    const { deps } = this
    const dir = join(deps.stateDir, policy.envName)
    const caCert = await (deps.ensureCa ?? ensureCa)(join(deps.stateDir, 'ca'))
    const prepared = await prepareSecrets(policy, dir, {
      resolveSecret: deps.resolveSecret,
      keptTokens: kept?.tokens ?? {},
    })
    const ports = kept?.ports ?? (await pickPorts(policy.gatewayIp, deps.freePort ?? bindFreePort))
    const files = { caCert, caKey: caPaths(join(deps.stateDir, 'ca')).key, ...prepared }
    const configPath = join(dir, 'proxy.yaml')
    const config = buildProxyConfig({ ...policy, secrets: prepared.kept }, ports, files)
    await writeFile(configPath, config)
    const child = (deps.spawn ?? spawnProxy)(deps.binaryPath, ['-config', configPath])
    const exited = new Promise<string>((resolve) => {
      child.once('exit', () => resolve('iron-proxy exited before it listened'))
      child.once('error', (error) => resolve(`iron-proxy could not start: ${error.message}`))
    })
    const log = kept?.log ?? createAuditLog()
    return [{ child, exited, dir, log, ports, tokens: prepared.tokens }, ports, prepared]
  }

  private streamAudit(envName: string, entry: Running): void {
    if (!entry.child.stderr) return
    createInterface({ input: entry.child.stderr }).on('line', (line) => {
      const event = parseAuditLine(line)
      if (event) this.record(envName, entry.log, event)
    })
  }

  private async listening(policy: GatewayPolicy, entry: Running, port: number): Promise<void> {
    const stop = new AbortController()
    const died = entry.exited.then((reason) => {
      throw new Error(reason)
    })
    const wait = this.deps.waitForPort ?? waitUntilListening
    try {
      await Promise.race([wait(policy.gatewayIp, port, stop.signal), died])
    } finally {
      stop.abort()
    }
  }
}

export function createEgressGateway(deps: GatewayDeps): EgressGateway {
  return new ProcessGateway(deps)
}
