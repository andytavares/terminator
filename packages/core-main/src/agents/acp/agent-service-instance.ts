import { app } from 'electron'
import { join } from 'node:path'
import { getGlobalSettings } from '../../storage/settings-store.js'
import { RETENTION_MS } from '../../../../core-shared/src/session-records/retention.js'
import { createAgentLog } from './agent-log.js'
import { createConnector } from './agent-connection.js'
import { isBuiltInClaude, listAgents } from './agent-registry.js'
import { recordAgentTab } from './record-agent-tab.js'
import {
  listRecords,
  onRecordChange,
  setAdditionalDirectories,
} from '../../sessions/session-record-store.js'
import { createAgentService, type AgentService } from './agent-service.js'
import { folderPlace } from './folder-place.js'
import { recordAgentOutputs } from '../agent-outputs.js'
import { mcpServerName } from '../../mcp/registration.js'
import { relayServerConfig, type RelayPaths } from '../../mcp/relay-config.js'
import type { AgentRelay } from './relay-server.js'

let service: AgentService | undefined

let giveRelay: (paths: Promise<RelayPaths>) => void = () => {}
// The MCP server starts after this service. With no server, an agent starts without its tools.
const relay = new Promise<RelayPaths | null>((resolve) => {
  giveRelay = (paths) =>
    void paths.then(resolve, () => {
      resolve(null)
    })
})

/** Called once the MCP relay is installed: agents other than Claude reach Terminator through it. */
export function provideAgentRelay(paths: Promise<RelayPaths>): void {
  giveRelay(paths)
}

/** Claude Code reads the relay from its own user settings, so it gets none here. */
async function relayFor(agentId: string): Promise<AgentRelay | null> {
  if (isBuiltInClaude(getGlobalSettings().agents, agentId)) return null
  const paths = await relay
  return paths && { name: mcpServerName(), ...relayServerConfig(paths) }
}

/** Creates the one agent service of the app; `broadcast` reaches every window. */
export function startAgentService(
  broadcast: (channel: string, payload: unknown) => void
): AgentService {
  const userData = app.getPath('userData')
  const log = createAgentLog({ directory: join(userData, 'agent-log'), now: Date.now })
  // As long as a session record outlives its session.
  log.prune(RETENTION_MS)
  // A chat's history goes when its record does, so the operator's "Delete closed sessions after" setting decides.
  onRecordChange((sessionId, record) => {
    if (record === null) log.remove(sessionId)
  })
  service = createAgentService({
    connect: createConnector(() => getGlobalSettings().agents),
    listAgents: () => listAgents(getGlobalSettings().agents),
    defaultAgentId: () => getGlobalSettings().agents.default,
    log,
    scratchDirectory: app.getPath('temp'),
    scrollbackLimit: () => getGlobalSettings().terminal.scrollbackLimit,
    broadcast,
    recordTab: (session) => recordAgentTab(session, () => new Date().toISOString()),
    now: Date.now,
    conversations: () => listRecords().flatMap((record) => (record.agent ? [record.agent] : [])),
    recordFolders: (sessionId, folders) => void setAdditionalDirectories(sessionId, folders),
    folderPlace,
    onTurnEnd: (sessionId) => void recordAgentOutputs(sessionId),
    relayFor,
  })
  return service
}

export function agentService(): AgentService {
  if (!service) throw new Error('The agent service has not started')
  return service
}

/** Ends every agent process, for the app's quit. */
export async function disposeAgentService(): Promise<void> {
  await service?.disposeAll()
}
