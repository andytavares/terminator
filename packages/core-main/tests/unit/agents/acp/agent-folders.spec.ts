import { describe, it, expect, vi, beforeEach } from 'vitest'
import { RequestError } from '@agentclientprotocol/sdk/unstable'
import type { AgentUpdate } from '@terminator/extension-sdk'
import {
  createAgentService,
  type AgentServiceDeps,
  type AgentStartInput,
} from '../../../../src/agents/acp/agent-service'
import { createAgentLog } from '../../../../src/agents/acp/agent-log'
import { makeTempDir } from '../../../../../test-support/src/temp-dir'
import { eventually } from '../../../../../test-support/src/eventually'
import { fakeConnector, SESSION_ID, type FakeAgent } from './fake-agent'

const log = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }))
vi.mock('../../../../src/logger', () => ({ makeLogger: () => log }))
vi.mock('../../../../src/agents/agent-turns', () => ({ setTurn: vi.fn(), clearTurn: vi.fn() }))
vi.mock('../../../../src/agents/ask-watcher', () => ({ raiseAsk: vi.fn(), clearAsk: vi.fn() }))

const DOCS = '/work/docs'
const API = '/work/api'
const SHOP = '/ws/shop'

/** `/ws/...` folders are workspaces, named by the workspace; any other folder is a plain one. */
const folderPlace: NonNullable<AgentServiceDeps['folderPlace']> = (folder) =>
  folder === SHOP
    ? { name: 'Shop', workspace: true }
    : { name: folder.split('/').pop() ?? folder, workspace: false }

interface RunningOptions {
  input?: AgentStartInput
  prompted?: boolean
  advertised?: { additionalDirectories: boolean }
}

/** A session on an agent that takes folders, after its first message unless `prompted` is false. */
async function running({ input, prompted = true, advertised }: RunningOptions = {}) {
  const fakes = fakeConnector(
    {},
    {
      image: true,
      steering: true,
      additionalDirectories: advertised?.additionalDirectories ?? true,
    }
  )
  const broadcast = vi.fn()
  const recordFolders = vi.fn()
  const service = createAgentService({
    connect: fakes.connect,
    listAgents: () => [{ id: 'claude', label: 'Claude Code' }],
    defaultAgentId: () => 'claude',
    log: createAgentLog({ directory: makeTempDir('agent-folders-'), now: () => 1 }),
    scratchDirectory: makeTempDir('agent-folders-scratch-'),
    scrollbackLimit: () => 5000,
    broadcast,
    recordTab: vi.fn(),
    recordFolders,
    folderPlace,
    now: () => 0,
  })
  const result = await service.start({ cwd: '/work', ...input })
  if (!result) throw new Error('the fake agent did not start')
  const { sessionId } = result
  if (prompted) await service.prompt(sessionId, 'first')
  // The fakes object itself, so a test can set its `onConnect` for the agents started later.
  return Object.assign(fakes, { service, broadcast, recordFolders, sessionId })
}

const promptTexts = (agent: FakeAgent): string[] =>
  agent.calls.flatMap((call) =>
    call.method === 'prompt'
      ? [(call.params as { prompt: Array<{ text: string }> }).prompt[0].text]
      : []
  )

const paramsOf = (agent: FakeAgent, method: string) =>
  agent.calls.find((call) => call.method === method)?.params

/** Makes the agent's next turn wait until the returned function is called. */
function holdTurn(agent: FakeAgent): () => void {
  let release = (): void => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  const answer = agent.onPrompt
  agent.onPrompt = async (params) => {
    await gate
    return answer(params)
  }
  return release
}

/** A session whose first turn is running and held until `release`. */
async function holdingFirstTurn() {
  const context = await running({ prompted: false })
  const release = holdTurn(context.agents[0])
  const turn = context.service.prompt(context.sessionId, 'first')
  await eventually(() => expect(promptTexts(context.agents[0])).toEqual(['first']))
  return { ...context, release, turn }
}

/** Makes every agent started from now on wait before it answers `session/load`. */
function holdLoad(fakes: { onConnect: (fake: FakeAgent) => void }): () => void {
  let release = (): void => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  fakes.onConnect = (fake) => void (fake.onLoad = () => gate)
  return release
}

const chunk = (agent: FakeAgent, text: string) =>
  agent.toClient.sessionUpdate({
    sessionId: SESSION_ID,
    update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
  })

const channelsOf = (broadcast: ReturnType<typeof vi.fn>) => broadcast.mock.calls.map(([c]) => c)

const textsPublished = (broadcast: ReturnType<typeof vi.fn>): string[] =>
  broadcast.mock.calls.flatMap(([channel, payload]) =>
    channel === 'agents:update'
      ? [((payload as { update: AgentUpdate }).update.content as { text: string }).text]
      : []
  )

beforeEach(() => vi.clearAllMocks())

describe('changing the folders of a running session', () => {
  it('reloads the same conversation in a new process and ends the old one', async () => {
    const { service, sessionId, agents } = await running()
    expect(await service.setFolders(sessionId, [DOCS])).toBe(true)
    expect(agents).toHaveLength(2)
    expect(paramsOf(agents[1], 'loadSession')).toMatchObject({
      sessionId: SESSION_ID,
      cwd: '/work',
      additionalDirectories: [DOCS],
    })
    expect(agents[0].killed).toBe(true)
    expect(agents[1].killed).toBe(false)
  })
})

describe('the session and its tab after a change of folders', () => {
  it('keeps the session, its tab and its listeners: nothing ends or closes', async () => {
    const { service, sessionId, agents, broadcast } = await running({
      input: { cwd: '/work', tab: { projectId: 'p1', title: 'Fix' } },
    })
    const ended = vi.fn()
    const updates: AgentUpdate[] = []
    service.onEnd(sessionId, ended)
    service.onUpdate(sessionId, (update) => updates.push(update))
    await service.setFolders(sessionId, [DOCS])
    await chunk(agents[1], 'on the new process')
    await eventually(() =>
      expect(updates.map((u) => u.sessionUpdate)).toContain('agent_message_chunk')
    )
    expect(ended).not.toHaveBeenCalled()
    expect(channelsOf(broadcast)).not.toContain('agents:end')
    expect(channelsOf(broadcast)).not.toContain('terminal:close-tab')
    expect(channelsOf(broadcast)).not.toContain('agents:permission-settled')
    expect(service.foldersOf(sessionId)?.additionalDirectories).toEqual([DOCS])
  })

  it('sends the next message to the new process', async () => {
    const { service, sessionId, agents } = await running()
    await service.setFolders(sessionId, [DOCS])
    await service.prompt(sessionId, 'second')
    expect(promptTexts(agents[0])).toEqual(['first'])
    expect(promptTexts(agents[1])).toEqual(['second'])
  })
})

describe('the list of folders asked for', () => {
  it('drops duplicates and the session folder from the list', async () => {
    const { service, sessionId, agents } = await running()
    await service.setFolders(sessionId, ['/work', DOCS, DOCS, API])
    expect(paramsOf(agents[1], 'loadSession')).toMatchObject({ additionalDirectories: [DOCS, API] })
  })

  it('reloads with an empty list to remove the last folder', async () => {
    const { service, sessionId, agents } = await running({
      input: { cwd: '/work', additionalDirectories: [DOCS] },
    })
    expect(await service.setFolders(sessionId, [])).toBe(true)
    expect(paramsOf(agents[1], 'loadSession')).toMatchObject({ additionalDirectories: [] })
    expect(service.foldersOf(sessionId)?.additionalDirectories).toEqual([])
  })

  it('reloads nothing when the list is the one it has', async () => {
    const { service, sessionId, agents } = await running({
      input: { cwd: '/work', additionalDirectories: [DOCS] },
    })
    expect(await service.setFolders(sessionId, [DOCS])).toBe(true)
    expect(agents).toHaveLength(1)
  })
})

describe('changing the folders while a turn runs', () => {
  it('waits for the turn and does not cancel it', async () => {
    const { service, sessionId, agents, release, turn } = await holdingFirstTurn()
    const change = service.setFolders(sessionId, [DOCS])
    expect(service.foldersOf(sessionId)).toMatchObject({
      additionalDirectories: [],
      wanted: [DOCS],
      changing: false,
    })
    expect(agents).toHaveLength(1)
    release()
    expect((await turn).stopReason).toBe('end_turn')
    expect(await change).toBe(true)
    expect(agents[0].calls.map((call) => call.method)).not.toContain('cancel')
    expect(agents).toHaveLength(2)
  })

  it('sends a message asked meanwhile to the reloaded agent', async () => {
    const { service, sessionId, agents, release, turn } = await holdingFirstTurn()
    const change = service.setFolders(sessionId, [DOCS])
    const later = service.prompt(sessionId, 'later')
    release()
    await Promise.all([turn, change, later])
    expect(promptTexts(agents[0])).toEqual(['first'])
    expect(promptTexts(agents[1])).toEqual(['later'])
  })
})

describe('a message or queue asked while the new process loads', () => {
  it('sends a message asked while it reloads to the reloaded agent', async () => {
    const fakes = await running()
    const releaseLoad = holdLoad(fakes)
    const change = fakes.service.setFolders(fakes.sessionId, [DOCS])
    await eventually(() => expect(fakes.service.foldersOf(fakes.sessionId)?.changing).toBe(true))
    const later = fakes.service.prompt(fakes.sessionId, 'later')
    releaseLoad()
    await Promise.all([change, later])
    expect(promptTexts(fakes.agents[0])).toEqual(['first'])
    expect(promptTexts(fakes.agents[1])).toEqual(['later'])
  })
})

describe('the follow-up queue while the folders change', () => {
  it('keeps the follow-up queue and sends it to the reloaded agent', async () => {
    const { service, sessionId, agents, release, turn } = await holdingFirstTurn()
    service.queueSet(sessionId, [{ text: 'queued' }])
    const change = service.setFolders(sessionId, [DOCS])
    release()
    await Promise.all([turn, change])
    await eventually(() => expect(promptTexts(agents[1])).toEqual(['queued']))
    expect(service.queueOf(sessionId)).toEqual([])
  })
})

describe('several changes asked while a turn runs', () => {
  it('ends two calls in one reload with the last list asked for', async () => {
    const { service, sessionId, agents, release, turn } = await holdingFirstTurn()
    const first = service.setFolders(sessionId, [DOCS])
    const second = service.setFolders(sessionId, [DOCS, API])
    release()
    await turn
    expect(await Promise.all([first, second])).toEqual([true, true])
    expect(agents).toHaveLength(2)
    expect(paramsOf(agents[1], 'loadSession')).toMatchObject({ additionalDirectories: [DOCS, API] })
  })

  it('answers the first call only once its folder is in use', async () => {
    const { service, sessionId, release } = await holdingFirstTurn()
    const first = service.setFolders(sessionId, [DOCS])
    const second = service.setFolders(sessionId, [DOCS, API])
    release()
    await first
    expect(service.foldersOf(sessionId)?.additionalDirectories).toEqual([DOCS, API])
    await second
  })

  it('cancels a waiting change when the current list is asked for again', async () => {
    const { service, sessionId, agents, release, turn } = await holdingFirstTurn()
    const change = service.setFolders(sessionId, [DOCS])
    const cancel = service.setFolders(sessionId, [])
    release()
    await Promise.all([turn, change, cancel])
    expect(agents).toHaveLength(1)
    expect(service.foldersOf(sessionId)).toMatchObject({ additionalDirectories: [], wanted: [] })
  })
})

describe('when the reload fails', () => {
  it('keeps the old process and its folders answering, and gives the agent reason', async () => {
    const fakes = await running()
    fakes.onConnect = (fake) =>
      void (fake.onLoad = async () => {
        throw RequestError.internalError({ details: 'Folder not allowed' })
      })
    expect(await fakes.service.setFolders(fakes.sessionId, [DOCS])).toBe('Folder not allowed')
    expect(fakes.agents[1].killed).toBe(true)
    expect(fakes.agents[0].killed).toBe(false)
    expect(fakes.service.foldersOf(fakes.sessionId)).toMatchObject({
      additionalDirectories: [],
      wanted: [],
      changing: false,
    })
    await fakes.service.prompt(fakes.sessionId, 'second')
    expect(promptTexts(fakes.agents[0])).toEqual(['first', 'second'])
    expect(fakes.recordFolders).not.toHaveBeenCalled()
  })
})

describe('a session closed while its folders change', () => {
  it('kills the new process and does not revive a session closed meanwhile', async () => {
    const fakes = await running()
    const releaseLoad = holdLoad(fakes)
    const change = fakes.service.setFolders(fakes.sessionId, [DOCS])
    await eventually(() => expect(fakes.service.foldersOf(fakes.sessionId)?.changing).toBe(true))
    await fakes.service.close(fakes.sessionId)
    releaseLoad()
    expect(typeof (await change)).toBe('string')
    expect(fakes.agents[1].killed).toBe(true)
    expect(fakes.service.foldersOf(fakes.sessionId)).toBeNull()
    expect(fakes.recordFolders).not.toHaveBeenCalled()
  })
})

describe('what the new process says while it loads', () => {
  it('publishes and logs nothing of its history replay', async () => {
    const fakes = await running()
    fakes.onConnect = (fake) => void (fake.onLoad = () => chunk(fake, 'replayed history'))
    const heard: AgentUpdate[] = []
    fakes.service.onUpdate(fakes.sessionId, (update) => heard.push(update))
    await fakes.service.setFolders(fakes.sessionId, [DOCS])
    expect(textsPublished(fakes.broadcast).join('')).not.toContain('replayed history')
    expect(JSON.stringify(heard)).not.toContain('replayed history')
    expect(JSON.stringify(fakes.service.readHistory(fakes.sessionId))).not.toContain(
      'replayed history'
    )
  })

  it('still publishes what the old process says while the new one loads', async () => {
    const fakes = await running()
    const releaseLoad = holdLoad(fakes)
    const change = fakes.service.setFolders(fakes.sessionId, [DOCS])
    await eventually(() => expect(fakes.service.foldersOf(fakes.sessionId)?.changing).toBe(true))
    await chunk(fakes.agents[0], 'still here')
    await eventually(() => expect(textsPublished(fakes.broadcast)).toContain('still here'))
    releaseLoad()
    await change
  })
})

describe('the exit of the old and the new process', () => {
  it('does not end the session when the old process exits late', async () => {
    const { service, sessionId, agents, broadcast } = await running()
    const ended = vi.fn()
    service.onEnd(sessionId, ended)
    await service.setFolders(sessionId, [DOCS])
    agents[0].exit(1)
    expect(ended).not.toHaveBeenCalled()
    expect(channelsOf(broadcast)).not.toContain('agents:end')
    expect(service.foldersOf(sessionId)).not.toBeNull()
  })

  it('ends the session when the new process exits', async () => {
    const { service, sessionId, agents } = await running()
    const ended = vi.fn()
    service.onEnd(sessionId, ended)
    await service.setFolders(sessionId, [DOCS])
    agents[1].exit(1)
    expect(ended).toHaveBeenCalledWith(1)
  })
})

describe('the settings of the conversation after a reload', () => {
  it('sets the mode and model back that the reloaded agent does not hold', async () => {
    const { service, sessionId, agents, broadcast } = await running()
    await service.setConfig(sessionId, 'mode', 'default')
    await service.setConfig(sessionId, 'model', 'haiku')
    await service.setFolders(sessionId, [DOCS])
    const restored = agents[1].calls.flatMap((call) =>
      call.method === 'setSessionConfigOption' ? [call.params] : []
    )
    expect(restored).toEqual([
      { sessionId: SESSION_ID, configId: 'mode', value: 'default' },
      { sessionId: SESSION_ID, configId: 'model', value: 'haiku' },
    ])
    const values = Object.fromEntries(
      service.configOf(sessionId).map((option) => [option.id, option.currentValue])
    )
    expect(values).toEqual({ mode: 'default', model: 'haiku' })
    expect(broadcast).toHaveBeenCalledWith('agents:config', {
      sessionId,
      configOptions: service.configOf(sessionId),
    })
  })

  it('sets nothing back when the reloaded agent holds the same values', async () => {
    const { service, sessionId, agents } = await running()
    await service.setFolders(sessionId, [DOCS])
    expect(agents[1].calls.map((call) => call.method)).not.toContain('setSessionConfigOption')
  })
})

describe('refusing a change', () => {
  it('says so for a session that is not running', async () => {
    const { service } = await running()
    expect(await service.setFolders('nobody', [DOCS])).toBe('This session is not running.')
    expect(service.foldersOf('nobody')).toBeNull()
  })

  it('says an agent that takes one folder works in one folder only', async () => {
    const { service, sessionId, agents } = await running({
      advertised: { additionalDirectories: false },
    })
    expect(await service.setFolders(sessionId, [DOCS])).toBe(
      'Claude Code can work in one folder only.'
    )
    expect(agents).toHaveLength(1)
    expect(service.foldersOf(sessionId)?.takesFolders).toBe(false)
  })
})

describe('a session that had no message yet', () => {
  it('asks for a first message from a session that never had one', async () => {
    const { service, sessionId, agents } = await running({ prompted: false })
    expect(await service.setFolders(sessionId, [DOCS])).toBe(
      'Send a message first, then add folders.'
    )
    expect(agents).toHaveLength(1)
  })

  it('changes the folders of a resumed session that has had no message since', async () => {
    const { service, sessionId, agents } = await running({
      prompted: false,
      input: { cwd: '/work', resume: 'old-session' },
    })
    expect(await service.setFolders(sessionId, [DOCS])).toBe(true)
    expect(paramsOf(agents[1], 'loadSession')).toMatchObject({
      sessionId: 'old-session',
      additionalDirectories: [DOCS],
    })
  })
})

describe('telling the rest of the app', () => {
  it('saves the new list on the session record', async () => {
    const { service, sessionId, recordFolders } = await running()
    await service.setFolders(sessionId, [DOCS, API])
    expect(recordFolders).toHaveBeenCalledWith(SESSION_ID, [DOCS, API])
  })

  it('answers the folders as they stand', async () => {
    const { service, sessionId } = await running({
      input: { cwd: '/work', additionalDirectories: [DOCS] },
    })
    expect(service.foldersOf(sessionId)).toEqual({
      cwd: '/work',
      additionalDirectories: [DOCS],
      wanted: [DOCS],
      changing: false,
      takesFolders: true,
    })
  })
})

describe('the folders broadcast to the windows', () => {
  it('broadcasts the folders when the list asked for, the change and the result change', async () => {
    const fakes = await running()
    const releaseLoad = holdLoad(fakes)
    const { service, sessionId, broadcast } = fakes
    const folders = (overrides: object) => ({
      sessionId,
      folders: {
        cwd: '/work',
        additionalDirectories: [],
        wanted: [DOCS],
        changing: false,
        takesFolders: true,
        ...overrides,
      },
    })
    const change = service.setFolders(sessionId, [DOCS])
    await eventually(() =>
      expect(broadcast).toHaveBeenCalledWith('agents:folders', folders({ changing: true }))
    )
    releaseLoad()
    await change
    expect(broadcast).toHaveBeenCalledWith('agents:folders', folders({}))
    expect(broadcast).toHaveBeenLastCalledWith(
      'agents:folders',
      folders({ additionalDirectories: [DOCS] })
    )
  })
})

describe('the notice in the conversation', () => {
  it('says in the conversation which workspace and folders were added', async () => {
    const { service, sessionId, broadcast } = await running()
    await service.setFolders(sessionId, [SHOP, DOCS, API])
    expect(textsPublished(broadcast)).toContain(
      '\n\nShop, docs and api added. The agent keeps this conversation and can now work there too.'
    )
  })

  it('says in the conversation which folder was removed', async () => {
    const { service, sessionId, broadcast } = await running({
      input: { cwd: '/work', additionalDirectories: [DOCS] },
    })
    await service.setFolders(sessionId, [])
    expect(textsPublished(broadcast)).toContain(
      '\n\ndocs removed. The agent keeps this conversation.'
    )
  })
})

describe('the CLAUDE.md of the added folders', () => {
  it('loads the one of a workspace and excludes the one of a plain folder, on a reload', async () => {
    const meta = { claudeCode: { options: { model: 'haiku' } } }
    const { service, sessionId, agents } = await running({
      input: { cwd: '/work', agentMeta: meta },
    })
    await service.setFolders(sessionId, [SHOP, DOCS])
    expect(paramsOf(agents[1], 'loadSession')).toMatchObject({
      _meta: {
        claudeCode: {
          options: {
            model: 'haiku',
            env: { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' },
            settings: { claudeMdExcludes: [`${DOCS}/**`] },
          },
        },
      },
    })
  })
})

describe('the CLAUDE.md of folders on a new session', () => {
  it('sends the same on a new session that starts with folders', async () => {
    const { agents } = await running({
      input: { cwd: '/work', additionalDirectories: [SHOP] },
    })
    expect(paramsOf(agents[0], 'newSession')).toMatchObject({
      _meta: {
        claudeCode: { options: { env: { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' } } },
      },
    })
  })

  it('sends the caller meta as it is when the session has no additional folder', async () => {
    const meta = { claudeCode: { options: { model: 'haiku' } } }
    const { agents } = await running({ input: { cwd: '/work', agentMeta: meta } })
    expect(paramsOf(agents[0], 'newSession')).toMatchObject({ _meta: meta })
  })
})
