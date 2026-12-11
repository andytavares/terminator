import type { EnvSpec, EgressMode } from '../../../../core-shared/src/schemas/environment.schema.js'

// The one seam between the Environment service and the tool that runs the VM.

export type RuntimeId = 'apple-container' | 'compose'

export type Availability = { ok: true } | { ok: false; reason: string }

/** How a VM reaches the gateway. */
export interface EgressBinding {
  /** The host's address on the VM network. The gateway listens there. */
  gatewayIp: string
  /** `http://<gatewayIp>:<port>`, set as HTTP_PROXY and HTTPS_PROXY. */
  proxyUrl: string
  proxyPort: number
  /** Variables with proxy tokens. Never real secrets. */
  env: Record<string, string>
}

export interface UpRequest {
  /** Stable per worktree, and safe as a container name. */
  name: string
  worktree: string
  spec: EnvSpec
  /** The gateway's CA file on the Mac. It is mounted read-only into the VM. */
  caCertPath: string
  cpus: number
  memoryGb: number
}

// Order matters. The host's VM address exists only once a VM runs.
// So `up` starts the VM idle, the gateway binds, and `secureEgress` closes the rest.
export interface EnvHandle {
  name: string
  ip: string | null
  /** The host's address on the VM network, read from the VM's default route. */
  gatewayIp: string | null
}

export interface ExecResult {
  exitCode: number
  stdout: string
  stderr: string
  timedOut: boolean
}

export interface ExecOptions {
  cwd?: string
  /** Added to the command's env. The proxy variables are always added. */
  env?: Record<string, string>
  timeoutMs: number
  onOutput?: (chunk: string) => void
  signal?: AbortSignal
}

export interface EnvRuntime {
  readonly id: RuntimeId
  available(): Promise<Availability>
  up(request: UpRequest): Promise<EnvHandle>
  /** Drops all egress but the proxy port. Proxy-only when the image has no nft. */
  secureEgress(handle: EnvHandle, binding: EgressBinding): Promise<EgressMode>
  exec(handle: EnvHandle, command: string, options: ExecOptions): Promise<ExecResult>
  logs(handle: EnvHandle, service: string | undefined, tailBytes: number): Promise<string>
  /** null when the VM is gone. */
  inspect(name: string): Promise<EnvHandle | null>
  down(name: string): Promise<void>
}
