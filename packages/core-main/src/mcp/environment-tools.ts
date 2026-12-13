import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import type { EnvironmentService } from '../environments/environment-service.js'
import {
  EnvAllowHostInputSchema,
  EnvEgressInputSchema,
  EnvLogsInputSchema,
  EnvOpenInputSchema,
  EnvRunInputSchema,
} from '../../../core-shared/src/schemas/environment.schema.js'
import { toolMarks, type McpCaller, type McpToolDef, type ToolProvider } from './tool-types.js'

// The agent's tools for its worktree's environment (ADR 167). The worktree is always the one that
// holds the calling session's project directory: an agent cannot name another one.

const NO_ARGUMENTS = z.object({})
const IN_VM = 'Commands run inside the Linux VM for this worktree, not on the Mac.'

interface ToolSpec<S extends z.ZodObject> {
  name: string
  description: string
  schema: S
  destructive?: boolean
  readOnly?: boolean
  run: (input: z.infer<S>, worktree: string) => Promise<unknown>
}

/** The worktree root above a folder: the nearest one with a .git entry, or the folder itself. */
function worktreeRootOf(folder: string): string {
  for (let current = folder; ; current = dirname(current)) {
    if (existsSync(join(current, '.git'))) return current
    if (dirname(current) === current) return folder
  }
}

function tool<S extends z.ZodObject>(spec: ToolSpec<S>): McpToolDef {
  return {
    name: spec.name,
    description: spec.description,
    inputSchema: z.toJSONSchema(spec.schema, { io: 'input' }) as Record<string, unknown>,
    ...toolMarks({ destructive: spec.destructive ?? false, readOnly: spec.readOnly ?? false }),
    call: async (args, caller: McpCaller) =>
      spec.run(spec.schema.parse(args), worktreeRootOf(caller.projectDir)),
  }
}

const withoutWorktree = <S extends z.ZodObject<{ worktree: z.ZodString }>>(schema: S) =>
  schema.omit({ worktree: true })

type Service = EnvironmentService

const envStatus = (service: Service) =>
  tool({
    name: 'env_status',
    description: `Says whether this worktree's environment is up, and its address, egress mode and blocked requests. ${IN_VM}`,
    schema: NO_ARGUMENTS,
    readOnly: true,
    run: async (_input, worktree) =>
      (await service.status(worktree)) ?? {
        state: 'down',
        reason: 'No environment has been started for this worktree.',
      },
  })

const envLogs = (service: Service) =>
  tool({
    name: 'env_logs',
    description: `Reads the end of this worktree's environment log. It holds the image build, the postCreateCommand and each env_run, with their output. It fills while the environment starts. ${IN_VM}`,
    schema: withoutWorktree(EnvLogsInputSchema),
    readOnly: true,
    run: async ({ tailBytes }, worktree) => ({
      text: await service.logs(worktree, tailBytes),
    }),
  })

const envEgress = (service: Service) =>
  tool({
    name: 'env_egress',
    description:
      'Lists the requests the egress gateway decided for this worktree, the blocked ones by default.',
    schema: withoutWorktree(EnvEgressInputSchema),
    readOnly: true,
    run: async ({ blockedOnly }, worktree) => service.egress(worktree, blockedOnly),
  })

const envOpen = (service: Service) =>
  tool({
    name: 'env_open',
    description:
      'Answers the address on the Mac of the app this environment serves. It does not open a browser.',
    schema: withoutWorktree(EnvOpenInputSchema),
    readOnly: true,
    run: async ({ path }, worktree) => ({ url: await service.open(worktree, path) }),
  })

const envRun = (service: Service) =>
  tool({
    name: 'env_run',
    description: `Runs a shell command in this worktree's environment and answers its exit code, the end of its output, and the hosts the gateway blocked meanwhile. ${IN_VM}`,
    schema: withoutWorktree(EnvRunInputSchema),
    run: ({ command, timeoutMs }, worktree) => service.run(worktree, command, timeoutMs),
  })

const envUp = (service: Service) =>
  tool({
    name: 'env_up',
    description: `Starts this worktree's environment from its .devcontainer, a Linux VM with an egress gateway. ${IN_VM}`,
    schema: NO_ARGUMENTS,
    run: (_input, worktree) => service.up(worktree),
  })

const envReset = (service: Service) =>
  tool({
    name: 'env_reset',
    description:
      "Stops this worktree's environment and starts it again. Anything inside the VM that is not in the worktree or a volume is lost.",
    schema: NO_ARGUMENTS,
    destructive: true,
    run: (_input, worktree) => service.reset(worktree),
  })

const envAllowHost = (service: Service) =>
  tool({
    name: 'env_allow_host',
    description:
      "Lets this workspace's environments reach one more host. It widens what the VM can send out, so it asks every time.",
    schema: withoutWorktree(EnvAllowHostInputSchema),
    destructive: true,
    run: async ({ host }, worktree) => {
      await service.allowHost(worktree, host)
      return { allowed: host }
    },
  })

export function environmentTools(service: EnvironmentService): ToolProvider {
  const builders = [envStatus, envLogs, envEgress, envOpen, envRun, envUp, envReset, envAllowHost]
  return { tools: () => builders.map((build) => build(service)) }
}
