import { basename, dirname, join } from 'node:path'
import { z } from 'zod'
import type { EgressMode } from '../../../../core-shared/src/schemas/environment.schema.js'
import { checkAppleContainerAvailability } from './availability.js'
import {
  envArguments,
  proxyEnvironment,
  runHostCommand,
  whyItFailed,
  type RunCommand,
} from './support.js'
import type {
  Availability,
  EgressBinding,
  EnvHandle,
  EnvRuntime,
  ExecOptions,
  ExecResult,
  UpRequest,
} from './types.js'

// Runs Environments as VMs of Apple's `container` (1.7.1): one lightweight VM per container.

const BUILD_TIMEOUT_MS = 1_200_000
const COMMAND_TIMEOUT_MS = 120_000
const CA_DIRECTORY = '/etc/terminator-egress'
const CA_FILE = 'ca.crt'
const CA_PATH = `${CA_DIRECTORY}/${CA_FILE}`
const CA_ENV = { NODE_EXTRA_CA_CERTS: CA_PATH, SSL_CERT_FILE: CA_PATH, REQUESTS_CA_BUNDLE: CA_PATH }

// Debian-style images take the CA through update-ca-certificates; the rest get it appended to the bundle.
const INSTALL_CA = `cp ${CA_PATH} /usr/local/share/ca-certificates/terminator-egress.crt && update-ca-certificates || cat ${CA_PATH} >> /etc/ssl/certs/ca-certificates.crt`

const InspectSchema = z.array(
  z.object({
    status: z.object({
      networks: z.array(z.object({ ipv4Address: z.string(), ipv4Gateway: z.string() })).default([]),
    }),
  })
)

/** The rules that drop all egress but the gateway's proxy port, as one shell command. */
function firewallScript(binding: EgressBinding): string {
  const table = 'nft add rule inet terminator output'
  return [
    'nft delete table inet terminator 2>/dev/null; nft add table inet terminator',
    "nft add chain inet terminator output '{ type filter hook output priority 0; policy drop; }'",
    `${table} oif lo accept`,
    `${table} ct state established,related accept`,
    `${table} ip daddr ${binding.gatewayIp} tcp dport ${binding.proxyPort} accept`,
  ].join(' && ')
}

/** A volume is named per environment, so two worktrees never share one node_modules. */
function volumeName(request: UpRequest, name: string): string {
  return `${request.name}-${name}`
}

function volumeArguments(request: UpRequest): string[] {
  return request.spec.volumes.flatMap((volume) => [
    '--mount',
    `type=volume,source=${volumeName(request, volume.name)},target=${volume.target}`,
  ])
}

function runArguments(request: UpRequest, image: string): string[] {
  const { spec } = request
  return [
    'run',
    '-d',
    '--name',
    request.name,
    '--cpus',
    String(request.cpus),
    '-m',
    `${request.memoryGb}G`,
    '--cap-add',
    'CAP_NET_ADMIN',
    '-w',
    spec.workspaceFolder,
    '-v',
    `${request.worktree}:${spec.workspaceFolder}`,
    '--mount',
    `type=bind,source=${dirname(request.caCertPath)},target=${CA_DIRECTORY},readonly`,
    ...volumeArguments(request),
    ...spec.forwardPorts.flatMap((port) => ['-p', `${port}:${port}`]),
    ...envArguments(spec.containerEnv),
    image,
    'sleep',
    'infinity',
  ]
}

class AppleContainerRuntime implements EnvRuntime {
  readonly id = 'apple-container'

  // The binding each VM was secured with, so every `exec` sends its traffic through the gateway.
  private readonly bindings = new Map<string, EgressBinding>()

  constructor(private readonly run: RunCommand) {}

  available(): Promise<Availability> {
    return checkAppleContainerAvailability(this.run)
  }

  private container(
    args: string[],
    timeoutMs = COMMAND_TIMEOUT_MS,
    onOutput?: (chunk: string) => void
  ) {
    return this.run({ command: 'container', args, timeoutMs, onOutput })
  }

  private async checked(
    args: string[],
    timeoutMs?: number,
    onOutput?: (chunk: string) => void
  ): Promise<string> {
    const result = await this.container(args, timeoutMs, onOutput)
    if (result.exitCode !== 0) {
      throw new Error(`container ${args[0]} failed: ${whyItFailed(result)}`)
    }
    return result.stdout
  }

  private async buildImage(request: UpRequest): Promise<string> {
    const { build, image } = request.spec
    if (!build) return image ?? ''
    const buildArgs = Object.entries(build.args).flatMap(([key, value]) => [
      '--build-arg',
      `${key}=${value}`,
    ])
    const dockerfile = join(request.worktree, build.dockerfile)
    const context = join(request.worktree, build.context)
    const args = ['build', '-t', request.name, '-f', dockerfile, ...buildArgs, context]
    await this.checked(args, BUILD_TIMEOUT_MS, request.onOutput)
    return request.name
  }

  private async createVolumes(request: UpRequest): Promise<void> {
    for (const volume of request.spec.volumes) {
      const name = volumeName(request, volume.name)
      if ((await this.container(['volume', 'inspect', name])).exitCode === 0) continue
      await this.checked(['volume', 'create', name])
    }
  }

  async up(request: UpRequest): Promise<EnvHandle> {
    // The VM mounts folders only, so the CA's whole folder is mounted and the file keeps its name.
    if (basename(request.caCertPath) !== CA_FILE) {
      throw new Error(`The CA file must be named ${CA_FILE}: ${request.caCertPath}`)
    }
    const image = await this.buildImage(request)
    await this.createVolumes(request)
    await this.checked(runArguments(request, image), undefined, request.onOutput)
    const handle = await this.inspect(request.name)
    if (!handle) throw new Error(`The environment ${request.name} stopped right after it started.`)
    return handle
  }

  private inVm(name: string, script: string) {
    return this.container(['exec', name, 'sh', '-c', script])
  }

  async secureEgress(handle: EnvHandle, binding: EgressBinding): Promise<EgressMode> {
    this.bindings.set(handle.name, binding)
    // Best effort: a VM that cannot trust the CA still reaches the gateway, and fails there.
    await this.inVm(handle.name, INSTALL_CA)
    if ((await this.inVm(handle.name, 'command -v nft')).exitCode !== 0) return 'proxy-only'
    const rules = await this.inVm(handle.name, firewallScript(binding))
    if (rules.exitCode !== 0) throw new Error(`Could not close egress: ${whyItFailed(rules)}`)
    return 'firewall'
  }

  async exec(handle: EnvHandle, command: string, options: ExecOptions): Promise<ExecResult> {
    const binding = this.bindings.get(handle.name)
    const env = { ...(binding ? { ...proxyEnvironment(binding), ...CA_ENV } : {}), ...options.env }
    const cwd = options.cwd ? ['-w', options.cwd] : []
    const { exitCode, stdout, stderr, timedOut } = await this.run({
      command: 'container',
      args: ['exec', ...cwd, ...envArguments(env), handle.name, 'sh', '-lc', command],
      timeoutMs: options.timeoutMs,
      onOutput: options.onOutput,
      signal: options.signal,
    })
    return { exitCode, stdout, stderr, timedOut }
  }

  // Best effort: a volume or image that is already gone is nothing to clean.
  async purge(name: string): Promise<void> {
    const listed = await this.container(['volume', 'ls', '-q'])
    const volumes = listed.stdout.split('\n').filter((volume) => volume.startsWith(`${name}-`))
    if (volumes.length > 0) await this.container(['volume', 'rm', ...volumes])
    await this.container(['image', 'rm', name])
  }

  async inspect(name: string): Promise<EnvHandle | null> {
    const result = await this.container(['inspect', name])
    if (result.exitCode !== 0) return null
    const network = InspectSchema.parse(JSON.parse(result.stdout))[0]?.status.networks[0]
    return {
      name,
      ip: network?.ipv4Address.split('/')[0] ?? null,
      gatewayIp: network?.ipv4Gateway ?? null,
    }
  }

  async down(name: string): Promise<void> {
    this.bindings.delete(name)
    await this.container(['stop', name])
    const removal = await this.container(['rm', name])
    if (removal.exitCode !== 0 && !/not found/i.test(removal.stderr)) {
      throw new Error(`container rm failed: ${whyItFailed(removal)}`)
    }
  }
}

export function createAppleContainerRuntime(run: RunCommand = runHostCommand): EnvRuntime {
  return new AppleContainerRuntime(run)
}
