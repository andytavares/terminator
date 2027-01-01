import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeTempDir } from '../../../../../test-support/src/temp-dir'

let userData: string
let temp: string
let recordChanged: (sessionId: string, record: unknown) => void

vi.mock('electron', () => ({
  app: { isPackaged: true, getPath: (name: string) => (name === 'temp' ? temp : userData) },
}))
vi.mock('../../../../src/storage/settings-store', () => ({ getGlobalSettings: vi.fn() }))
vi.mock('../../../../src/agents/acp/agent-connection', () => ({ createConnector: vi.fn() }))
vi.mock('../../../../src/agents/acp/record-agent-tab', () => ({ recordAgentTab: vi.fn() }))
vi.mock('../../../../src/agents/acp/agent-service', () => ({ createAgentService: vi.fn() }))
vi.mock('../../../../src/agents/acp/folder-place', () => ({ folderPlace: vi.fn() }))
vi.mock('../../../../src/agents/agent-outputs', () => ({ recordAgentOutputs: vi.fn() }))
vi.mock('../../../../src/sessions/session-record-store', () => ({
  listRecords: () => [],
  setAdditionalDirectories: vi.fn(),
  onRecordChange: (handler: typeof recordChanged) => {
    recordChanged = handler
    return () => {}
  },
}))

import {
  provideAgentRelay,
  startAgentService,
} from '../../../../src/agents/acp/agent-service-instance'
import { createAgentService } from '../../../../src/agents/acp/agent-service'
import { createAgentLog } from '../../../../src/agents/acp/agent-log'
import { recordAgentOutputs } from '../../../../src/agents/agent-outputs'
import { getGlobalSettings } from '../../../../src/storage/settings-store'
import { setAdditionalDirectories } from '../../../../src/sessions/session-record-store'

const logDirectory = (): string => join(userData, 'agent-log')

beforeEach(() => {
  vi.clearAllMocks()
  userData = makeTempDir('agent-instance-data-')
  temp = makeTempDir('agent-instance-temp-')
})

describe('the agent service of the app', () => {
  it('deletes the chat history of a session when its record is deleted', () => {
    startAgentService(() => {})
    const log = createAgentLog({ directory: logDirectory(), now: Date.now })
    log.append('purged', { sessionUpdate: 'plan' }, 1)
    log.append('changed', { sessionUpdate: 'plan' }, 1)
    recordChanged('purged', null)
    recordChanged('changed', { sessionId: 'changed' })
    expect(existsSync(join(logDirectory(), 'purged.jsonl'))).toBe(false)
    expect(log.readHistory('changed')).toEqual([{ sessionUpdate: 'plan' }])
  })

  it('reads the model list in the system temp folder, not the app data', () => {
    startAgentService(() => {})
    expect(vi.mocked(createAgentService).mock.calls[0][0].scratchDirectory).toBe(temp)
  })

  it('reads what the agent made onto its record when a turn ends', () => {
    startAgentService(() => {})
    vi.mocked(createAgentService).mock.calls[0][0].onTurnEnd?.('s1')
    expect(recordAgentOutputs).toHaveBeenCalledWith('s1')
  })

  it('saves the folders of a session on its record when they change', () => {
    startAgentService(() => {})
    vi.mocked(createAgentService).mock.calls[0][0].recordFolders?.('s1', ['/docs'])
    expect(setAdditionalDirectories).toHaveBeenCalledWith('s1', ['/docs'])
  })
})

describe('the Terminator tools of an agent', () => {
  const agents = (custom: unknown[]) =>
    vi.mocked(getGlobalSettings).mockReturnValue({ agents: { default: 'claude', custom } } as never)

  const relayFor = (agentId: string) => {
    startAgentService(() => {})
    return vi.mocked(createAgentService).mock.calls[0][0].relayFor!(agentId)
  }

  beforeEach(() => {
    provideAgentRelay(
      Promise.resolve({ relayPath: '/data/mcp-relay.cjs', socketPath: '/data/mcp.sock' })
    )
  })

  it('go to every agent but the built-in Claude, which has them in its own settings', async () => {
    agents([{ id: 'codex', label: 'Codex', command: 'npx', args: [] }])
    expect(await relayFor('claude')).toBeNull()
    expect(await relayFor('codex')).toMatchObject({
      name: 'terminator',
      command: process.execPath,
      args: ['/data/mcp-relay.cjs', '/data/mcp.sock'],
      env: { ELECTRON_RUN_AS_NODE: '1' },
    })
  })

  it('go to a custom agent that replaces the built-in Claude', async () => {
    agents([{ id: 'claude', label: 'Mine', command: 'my-agent', args: [] }])
    expect(await relayFor('claude')).toMatchObject({ name: 'terminator' })
  })
})
