import type { BrowserWindow } from 'electron'
import type { z } from 'zod'
import { defineChannel, validationError, type ChannelSpec } from '@terminator/extension-sdk'
import { registerInvokeTable, noPayload } from './invoke-table.js'
import { sendToWindow } from '../safe-send.js'
import type { EnvironmentService } from '../environments/environment-service.js'
import { relayServerConfig, type RelayPaths } from '../mcp/relay-config.js'
import type { SecretStore } from '../environments/secret-store.js'
import { startEnvironmentFor } from '../home/unattended-run.js'
import {
  EnvAllowHostInputSchema,
  EnvEgressInputSchema,
  EnvLogsInputSchema,
  EnvRunInputSchema,
  EnvSecretNameInputSchema,
  EnvSecretScopeSchema,
  EnvSetSecretInputSchema,
  WorktreeInputSchema,
} from '../../../core-shared/src/schemas/environment.schema.js'

// Core-only. A worktree's environment: its VM, its egress gateway, and the secrets the gateway swaps in.

const failed = (error: unknown) => ({
  error: 'failed',
  message: error instanceof Error ? error.message : String(error),
})

/** One row: the payload schema, and what to send back inside `{ data }`. */
function row<S extends z.ZodType>(
  channel: string,
  schema: S,
  answer: (input: z.infer<S>) => unknown
): ChannelSpec {
  return defineChannel({
    channel,
    schema,
    invalid: validationError,
    run: async (input) => ({ data: await answer(input) }),
    onError: failed,
  })
}

export interface EnvironmentHandlerDeps {
  service: EnvironmentService
  secrets: Pick<SecretStore, 'set' | 'delete' | 'names'>
  getWindow: () => BrowserWindow | null
  relay: Promise<RelayPaths>
}

function lifecycleChannels(service: EnvironmentService): ChannelSpec[] {
  return [
    row('environments:availability', noPayload, () => service.availability()),
    row('environments:list', noPayload, () => service.list()),
    row('environments:status', WorktreeInputSchema, ({ worktree }) => service.status(worktree)),
    row('environments:up', WorktreeInputSchema, ({ worktree }) => service.up(worktree)),
    row('environments:down', WorktreeInputSchema, ({ worktree }) => service.down(worktree)),
    row('environments:reset', WorktreeInputSchema, ({ worktree }) => service.reset(worktree)),
    row('environments:stop-all', noPayload, async () => {
      await service.stopAll()
      return true
    }),
    // For an unattended run: up when the worktree has a spec, and never a failure for the caller.
    row('environments:prepare', WorktreeInputSchema, async ({ worktree }) => ({
      problem: await startEnvironmentFor(worktree, () => service),
    })),
  ]
}

function insideChannels(service: EnvironmentService): ChannelSpec[] {
  return [
    row('environments:run', EnvRunInputSchema, ({ worktree, command, timeoutMs }) =>
      service.run(worktree, command, timeoutMs)
    ),
    row('environments:logs', EnvLogsInputSchema, async ({ worktree, tailBytes }) => ({
      text: await service.logs(worktree, tailBytes),
    })),
    row('environments:egress', EnvEgressInputSchema, ({ worktree, blockedOnly }) =>
      service.egress(worktree, blockedOnly)
    ),
    row('environments:allow-host', EnvAllowHostInputSchema, async ({ worktree, host }) => {
      await service.allowHost(worktree, host)
      return true
    }),
  ]
}

function secretChannels(secrets: EnvironmentHandlerDeps['secrets']): ChannelSpec[] {
  return [
    row(
      'environments:set-secret',
      EnvSetSecretInputSchema,
      async ({ workspaceId, name, value }) => {
        await secrets.set(workspaceId, name, value)
        return { saved: true }
      }
    ),
    row('environments:delete-secret', EnvSecretNameInputSchema, async ({ workspaceId, name }) => {
      await secrets.delete(workspaceId, name)
      return { deleted: true }
    }),
    row('environments:secret-names', EnvSecretScopeSchema, ({ workspaceId }) =>
      secrets.names(workspaceId)
    ),
  ]
}

function relayChannels(relay: Promise<RelayPaths>): ChannelSpec[] {
  return [row('environments:mcp-relay', noPayload, async () => relayServerConfig(await relay))]
}

export function registerEnvironmentHandlers({
  service,
  secrets,
  getWindow,
  relay,
}: EnvironmentHandlerDeps): void {
  registerInvokeTable([
    ...lifecycleChannels(service),
    ...insideChannels(service),
    ...secretChannels(secrets),
    ...relayChannels(relay),
  ])
  service.onChanged((environments) =>
    sendToWindow(getWindow(), 'environments:changed', environments)
  )
}
