import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ipcMain } from 'electron'
import { makeTempDir } from '../../../../test-support/src/temp-dir'

let userData: string
let temp: string

vi.mock('electron', () => ({
  app: { getPath: (name: string) => (name === 'temp' ? temp : userData) },
  ipcMain: { handle: vi.fn() },
}))
vi.mock('../../../src/agents/acp/agent-service-instance', () => ({ agentService: vi.fn() }))
vi.mock('../../../src/agents/acp/agent-registry', () => ({ knownAgentStatuses: vi.fn() }))

import { registerAgentsHandlers } from '../../../src/ipc/agents.ipc'
import { agentService } from '../../../src/agents/acp/agent-service-instance'

function registeredHandler(channel: string): (event: unknown, payload?: unknown) => unknown {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(([name]) => name === channel)
  if (!call) throw new Error(`no handler registered for ${channel}`)
  return call[1] as (event: unknown, payload?: unknown) => unknown
}

beforeEach(() => {
  vi.clearAllMocks()
  userData = makeTempDir('agents-ipc-')
  temp = makeTempDir('agents-ipc-temp-')
  registerAgentsHandlers()
})

afterEach(() => {
  rmSync(userData, { recursive: true, force: true })
  rmSync(temp, { recursive: true, force: true })
})

describe('agents:chat-folder', () => {
  it('gives each chat its own new empty folder in the system temp folder', async () => {
    const chatFolder = registeredHandler('agents:chat-folder')
    const first = ((await chatFolder({})) as { data: string }).data
    const second = ((await chatFolder({})) as { data: string }).data
    expect(first).not.toBe(second)
    expect([dirname(first), dirname(second)]).toEqual([
      join(temp, 'terminator-chats'),
      join(temp, 'terminator-chats'),
    ])
    expect([statSync(first).isDirectory(), statSync(second).isDirectory()]).toEqual([true, true])
    expect([readdirSync(first), readdirSync(second)]).toEqual([[], []])
  })
})

/** Starts a chat in `cwd`; true when the folder existed as the agent started. */
async function startIn(cwd: string): Promise<boolean> {
  let existed = false
  vi.mocked(agentService).mockReturnValue({
    start: async () => {
      existed = existsSync(cwd)
      return null
    },
  } as never)
  await registeredHandler('agents:start')({}, { agentId: 'claude', cwd })
  return existed
}

describe('agents:start', () => {
  it('makes a chat folder again when the system emptied the temp folder', async () => {
    const chat = join(temp, 'terminator-chats', 'e2c1a9f4-chat')
    expect(await startIn(chat)).toBe(true)
  })

  it('leaves a missing folder outside the chat folders missing', async () => {
    const project = join(temp, 'moved-project')
    expect(await startIn(project)).toBe(false)
  })
})
