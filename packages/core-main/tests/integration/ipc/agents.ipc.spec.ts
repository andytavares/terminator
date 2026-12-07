import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ipcMain } from 'electron'
import { makeTempDir } from '../../../../test-support/src/temp-dir'

let userData: string

vi.mock('electron', () => ({
  app: { getPath: () => userData },
  ipcMain: { handle: vi.fn() },
}))
vi.mock('../../../src/agents/acp/agent-service-instance', () => ({ agentService: vi.fn() }))
vi.mock('../../../src/agents/acp/agent-registry', () => ({ knownAgentStatuses: vi.fn() }))

import { registerAgentsHandlers } from '../../../src/ipc/agents.ipc'

function registeredHandler(channel: string): (event: unknown, payload?: unknown) => unknown {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(([name]) => name === channel)
  if (!call) throw new Error(`no handler registered for ${channel}`)
  return call[1] as (event: unknown, payload?: unknown) => unknown
}

beforeEach(() => {
  vi.clearAllMocks()
  userData = makeTempDir('agents-ipc-')
  registerAgentsHandlers()
})

afterEach(() => {
  rmSync(userData, { recursive: true, force: true })
})

describe('agents:chat-folder', () => {
  it('gives each chat its own new empty folder under the app data', async () => {
    const chatFolder = registeredHandler('agents:chat-folder')
    const first = ((await chatFolder({})) as { data: string }).data
    const second = ((await chatFolder({})) as { data: string }).data
    expect(first).not.toBe(second)
    expect([dirname(first), dirname(second)]).toEqual([
      join(userData, 'agent-chats'),
      join(userData, 'agent-chats'),
    ])
    expect([statSync(first).isDirectory(), statSync(second).isDirectory()]).toEqual([true, true])
    expect([readdirSync(first), readdirSync(second)]).toEqual([[], []])
  })
})
