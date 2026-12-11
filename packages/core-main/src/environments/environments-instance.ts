import { join } from 'node:path'
import { app, safeStorage, type BrowserWindow } from 'electron'
import { logger } from '../logger.js'
import { getAppDb } from '../db/index.js'
import { registerEnvironmentHandlers } from '../ipc/environments.ipc.js'
import { notificationManager } from '../notifications/notification-manager.js'
import { createWorkspacePolicy } from './workspace-policy.js'
import {
  getGlobalSettings,
  getWorkspaceSettings,
  updateWorkspaceSettings,
} from '../storage/settings-store.js'
import { listProjects, listWorkspaces } from '../storage/workspace-store.js'
import { ensureCa } from './egress/ca.js'
import { createEgressGateway } from './egress/gateway.js'
import { ironProxyPath } from './egress/iron-proxy-path.js'
import {
  createEnvironmentService,
  realWorktree,
  type EnvironmentService,
} from './environment-service.js'
import { createEnvironmentStore } from './environment-store.js'
import { createAppleContainerRuntime } from './runtime/apple-container.js'
import { createSecretStore, type SecretCrypto } from './secret-store.js'
import { readEnvSpec } from './spec.js'
import type { EgressGateway } from './egress/types.js'
import { changedWorktrees, resyncContexts } from '../integrations/context-sync.js'
import { getIssueService } from '../integrations/index.js'
import type { RelayPaths } from '../mcp/relay-config.js'

// The one Environment service of the app, built from the real runtimes, gateway and stores.

const keychain: SecretCrypto = {
  // Refusing is the only safe answer: the alternative is writing a secret to disk in the clear.
  encrypt(value) {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('OS credential storage is unavailable, so a secret cannot be stored safely')
    }
    return safeStorage.encryptString(value).toString('base64')
  },
  decrypt(encoded) {
    try {
      return safeStorage.decryptString(Buffer.from(encoded, 'base64'))
    } catch {
      // Encrypted under a keychain we can no longer open: the secret is gone, not a crash.
      return null
    }
  },
}

/** The workspace a worktree belongs to: the one that lists it as a project, else the one holding its folder. */
function workspaceIdOf(worktree: string): string | null {
  const workspaces = listWorkspaces()
  const listing = workspaces.find((workspace) =>
    listProjects(workspace.id).some(
      (project) =>
        project.worktreePath !== undefined && realWorktree(project.worktreePath) === worktree
    )
  )
  const holding = workspaces.find(({ folderPath }) => {
    const folder = realWorktree(folderPath)
    return worktree === folder || worktree.startsWith(`${folder}/`)
  })
  return (listing ?? holding)?.id ?? null
}

let service: EnvironmentService | null = null
let gateway: EgressGateway | null = null

export function environmentService(): EnvironmentService {
  if (service === null) throw new Error('Environments have not started.')
  return service
}

function buildService(stateDir: string, egressGateway: EgressGateway): EnvironmentService {
  return createEnvironmentService({
    runtime: createAppleContainerRuntime(),
    gateway: egressGateway,
    store: createEnvironmentStore(getAppDb()),
    readEnvSpec,
    ensureCa: () => ensureCa(join(stateDir, 'ca')),
    settings: () => getGlobalSettings().environments,
    workspace: createWorkspacePolicy({
      workspaceIdOf,
      read: (id) => getWorkspaceSettings(id).environments,
      save: (id, environments) => void updateWorkspaceSettings(id, { environments }),
    }),
    notify: (notice) => void notificationManager.create(notice),
    now: () => new Date(),
  })
}

let giveRelay: (paths: Promise<RelayPaths>) => void = () => {}
// The MCP server starts after the environments, so the relay paths arrive later.
const relay = new Promise<RelayPaths>((resolve) => {
  giveRelay = (paths) => void paths.then(resolve)
})

/** Called once the MCP relay is registered: lane agents reach the env tools through it. */
export function provideEnvironmentRelay(paths: Promise<RelayPaths>): void {
  giveRelay(paths)
}

/** Builds the service, serves its channels, and stops what a closed app left behind. */
export function startEnvironments(getWindow: () => BrowserWindow | null): void {
  const stateDir = join(app.getPath('userData'), 'environments')
  const secrets = createSecretStore(join(stateDir, 'secrets.json'), keychain)
  gateway = createEgressGateway({
    binaryPath: ironProxyPath(),
    stateDir,
    resolveSecret: secrets.resolve,
  })
  service = buildService(stateDir, gateway)
  registerEnvironmentHandlers({ service, secrets, getWindow, relay })
  service.onChanged((environments) => {
    void resyncContexts(changedWorktrees(environments), getIssueService())
  })
  service
    .reconcile()
    .catch((error) =>
      logger.error('environments could not be reconciled', { error: String(error) })
    )
}

/** Stops every environment, then the gateway. Runs once, when the app quits. */
export async function stopEnvironments(): Promise<void> {
  await service?.stopAll()
  await gateway?.stop()
}
