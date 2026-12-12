import type { BrowserWindow } from 'electron'
import type { ChannelSpec } from '@terminator/extension-sdk'
import { registerInvokeTable, noPayload, dataRow } from './invoke-table.js'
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

export interface EnvironmentHandlerDeps {
  service: EnvironmentService
  secrets: Pick<SecretStore, 'set' | 'delete' | 'names'>
  getWindow: () => BrowserWindow | null
  relay: Promise<RelayPaths>
}

function lifecycleChannels(service: EnvironmentService): ChannelSpec[] {
  return [
    dataRow('environments:availability', noPayload, () => service.availability()),
    dataRow('environments:list', noPayload, () => service.list()),
    dataRow('environments:status', WorktreeInputSchema, ({ worktree }) => service.status(worktree)),
    dataRow('environments:readiness', WorktreeInputSchema, ({ worktree }) =>
      service.readiness(worktree)
    ),
    dataRow('environments:up', WorktreeInputSchema, ({ worktree }) => service.up(worktree)),
    dataRow('environments:down', WorktreeInputSchema, ({ worktree }) => service.down(worktree)),
    dataRow('environments:reset', WorktreeInputSchema, ({ worktree }) => service.reset(worktree)),
    dataRow('environments:stop-all', noPayload, async () => {
      await service.stopAll()
      return true
    }),
    // For an unattended run: up when the worktree has a spec, and never a failure for the caller.
    dataRow('environments:prepare', WorktreeInputSchema, async ({ worktree }) => ({
      problem: await startEnvironmentFor(worktree, () => service),
    })),
  ]
}

function insideChannels(service: EnvironmentService): ChannelSpec[] {
  return [
    dataRow('environments:run', EnvRunInputSchema, ({ worktree, command, timeoutMs }) =>
      service.run(worktree, command, timeoutMs)
    ),
    dataRow('environments:logs', EnvLogsInputSchema, async ({ worktree, tailBytes }) => ({
      text: await service.logs(worktree, tailBytes),
    })),
    dataRow('environments:egress', EnvEgressInputSchema, ({ worktree, blockedOnly }) =>
      service.egress(worktree, blockedOnly)
    ),
    dataRow('environments:allow-host', EnvAllowHostInputSchema, async ({ worktree, host }) => {
      await service.allowHost(worktree, host)
      return true
    }),
  ]
}

function secretChannels(secrets: EnvironmentHandlerDeps['secrets']): ChannelSpec[] {
  return [
    dataRow(
      'environments:set-secret',
      EnvSetSecretInputSchema,
      async ({ workspaceId, name, value }) => {
        await secrets.set(workspaceId, name, value)
        return { saved: true }
      }
    ),
    dataRow(
      'environments:delete-secret',
      EnvSecretNameInputSchema,
      async ({ workspaceId, name }) => {
        await secrets.delete(workspaceId, name)
        return { deleted: true }
      }
    ),
    dataRow('environments:secret-names', EnvSecretScopeSchema, ({ workspaceId }) =>
      secrets.names(workspaceId)
    ),
  ]
}

function relayChannels(relay: Promise<RelayPaths>): ChannelSpec[] {
  return [dataRow('environments:mcp-relay', noPayload, async () => relayServerConfig(await relay))]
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
