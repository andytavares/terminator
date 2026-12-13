import { z } from 'zod'

// An environment: a Linux VM that runs one worktree's project, its services and its checks,
// while the agent stays on the Mac (docs/research/dev-environments.html).

/** A normalized relative path that stays inside the worktree: no leading `..` or `/`. */
const InsideWorktreeSchema = z
  .string()
  .min(1)
  .refine((path) => !/^(\.\.(\/|$)|\/)/.test(path), 'must stay inside the worktree')

/** What `.devcontainer/devcontainer.json` says, reduced to what an environment uses. */
export const EnvSpecSchema = z.object({
  /** Where the spec was read from, relative to the worktree. */
  source: z.string().min(1),
  /** An image to pull, or null when `build` names a Dockerfile. */
  image: z.string().min(1).nullable(),
  build: z
    .object({
      /** Relative to the worktree. */
      dockerfile: InsideWorktreeSchema,
      context: InsideWorktreeSchema,
      args: z.record(z.string(), z.string()).default({}),
    })
    .nullable(),
  /** Ports the project listens on inside the VM. */
  forwardPorts: z.array(z.number().int().min(1).max(65535)).default([]),
  /** Runs once after the VM first starts, in the workspace folder. */
  postCreateCommand: z.string().nullable(),
  containerEnv: z.record(z.string(), z.string()).default({}),
  /** Where the worktree is mounted inside the VM. */
  workspaceFolder: z.string().min(1).default('/workspace'),
  /** Named volumes, kept per environment: like node_modules, so Linux builds never land on the Mac. */
  volumes: z
    .array(
      z.object({
        name: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/),
        // A comma would add options to the `--mount` it becomes.
        target: z.string().regex(/^\/[^,]*$/, 'must be an absolute path with no commas'),
      })
    )
    .default([]),
})
export type EnvSpec = z.infer<typeof EnvSpecSchema>

type EnvState = 'starting' | 'up' | 'stopping' | 'down' | 'failed'

/** How the environment's egress is held: firewalled, or proxy settings only (a warning). */
export type EgressMode = 'firewall' | 'proxy-only'

export type EnvBackend = 'apple-container'

export interface Environment {
  id: string
  /** The worktree folder on the Mac: the one key an environment is found by. */
  worktree: string
  backend: EnvBackend
  state: EnvState
  /** The VM's address on the vmnet network; null until it is up. */
  ip: string | null
  /** `http://localhost:<first forwarded port>`, or null. */
  url: string | null
  ports: number[]
  egress: EgressMode | null
  /** Requests the gateway refused since the environment started. */
  blocked: number
  /** Why it failed or is unavailable, in words for a person. */
  reason: string | null
  startedAt: string | null
  /** The main checkout folder of the worktree's git repository, null when the worktree is not in a
   * git repository. Filled by the service's list() and change events, not stored. */
  repoRoot?: string | null
}

/** One gateway decision, from iron-proxy's JSON audit line. */
export interface EgressEvent {
  at: string
  host: string
  method: string
  path: string
  action: 'allow' | 'block'
  status: number | null
  /** The transform that refused it, such as `allowlist`. */
  rejectedBy: string | null
}

export const WorktreeInputSchema = z.object({ worktree: z.string().min(1) })
export const EnvRunInputSchema = WorktreeInputSchema.extend({
  command: z.string().min(1),
  timeoutMs: z.number().int().min(1000).max(3_600_000).default(600_000),
})
export const EnvLogsInputSchema = WorktreeInputSchema.extend({
  tailBytes: z.number().int().min(256).max(64_000).default(4_000),
})
export const EnvEgressInputSchema = WorktreeInputSchema.extend({
  blockedOnly: z.boolean().default(true),
})
export const EnvOpenInputSchema = WorktreeInputSchema.extend({
  path: z.string().startsWith('/').default('/'),
})
export const EnvAllowHostInputSchema = WorktreeInputSchema.extend({
  host: z.string().min(1),
})

/** Secrets belong to a workspace: two workspaces can each keep their own GITHUB_TOKEN. */
export const EnvSecretScopeSchema = z.object({ workspaceId: z.string().min(1) })
export const EnvSecretNameInputSchema = EnvSecretScopeSchema.extend({
  name: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
})
export const EnvSetSecretInputSchema = EnvSecretNameInputSchema.extend({
  value: z.string().min(1),
})

/** A command's result, cut to a tail the model can read. */
/** Whether a worktree's environment could start now, and why not. */
export interface EnvironmentReadiness {
  state: 'off' | 'unavailable' | 'no-spec' | 'full' | 'ready'
  reason: string | null
}

export interface EnvRunResult {
  exitCode: number
  timedOut: boolean
  output: string
  /** Hosts the gateway refused while the command ran. */
  blocked: string[]
}

/** Global settings of environments. */
export const EnvironmentsSettingsSchema = z
  .object({
    enabled: z.boolean().default(false),
    /** Environments that may run at once; a start past it is refused. */
    maxRunning: z.number().int().min(1).max(16).default(3),
    cpus: z.number().int().min(1).max(16).default(2),
    memoryGb: z.number().int().min(1).max(64).default(4),
    /** Hosts every environment may reach. */
    allowlist: z
      .array(z.string().min(1))
      .default([
        'registry.npmjs.org',
        'github.com',
        '*.githubusercontent.com',
        'pypi.org',
        'files.pythonhosted.org',
      ]),
  })
  .prefault({})
export type EnvironmentsSettings = z.infer<typeof EnvironmentsSettingsSchema>

/** One secret the gateway swaps in: the VM sees only `proxyValue`. */
const EgressSecretSchema = z.object({
  name: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
  /** Hosts the secret may be sent to. */
  hosts: z.array(z.string().min(1)).min(1),
})
export type EgressSecret = z.infer<typeof EgressSecretSchema>

/** An MCP server the VM reaches through the gateway: only `tools` may be called, and the
 * credential named by `secret` is injected on the way out (iron-proxy `mcp` and `mcp_gateway`). */
const EgressMcpRouteSchema = z.object({
  name: z.string().regex(/^[a-z][a-z0-9-]*$/),
  /** The host the VM calls, such as `github.mcp.local`. */
  host: z.string().min(1),
  /** The real server, such as `https://api.githubcopilot.com/mcp`. */
  upstream: z.string().url(),
  tools: z.array(z.string().min(1)).min(1),
  /** The name of an `EgressSecret` sent as `Bearer <value>`; null sends none. */
  secret: z.string().nullable().default(null),
})
export type EgressMcpRoute = z.infer<typeof EgressMcpRouteSchema>

/** Per-workspace additions. */
export const WorkspaceEnvironmentsSchema = z
  .object({
    allowlist: z.array(z.string().min(1)).default([]),
    secrets: z.array(EgressSecretSchema).default([]),
    mcp: z.array(EgressMcpRouteSchema).default([]),
  })
  .strict()
export type WorkspaceEnvironments = z.infer<typeof WorkspaceEnvironmentsSchema>

/** Up or starting: what counts against Max running. A failed or stopping one does not. */
export const isRunningEnvironment = (environment: Pick<Environment, 'state'>): boolean =>
  environment.state === 'up' || environment.state === 'starting'
