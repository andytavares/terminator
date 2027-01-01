import { describe, it, expect, vi, beforeEach } from 'vitest'
import { homedir } from 'node:os'

type Handler = (event: unknown, payload?: unknown) => Promise<unknown>
const handlers = vi.hoisted(() => new Map<string, Handler>())
const service = vi.hoisted(() => ({
  list: vi.fn(),
  start: vi.fn(),
  prompt: vi.fn(),
  steer: vi.fn(),
  isLive: vi.fn(() => true),
  queueSet: vi.fn(),
  queueOf: vi.fn(() => ['waiting']),
  cancel: vi.fn(),
  answer: vi.fn(),
  answerQuestions: vi.fn(),
  setConfig: vi.fn(),
  setFolders: vi.fn(),
  foldersOf: vi.fn((): unknown => null),
  close: vi.fn(),
  readTimedHistory: vi.fn(),
  openAsks: vi.fn(),
  setBabysit: vi.fn(),
  babysitOf: vi.fn(() => ({ on: true, status: 'Waiting on 3 checks' })),
  configOf: vi.fn(() => [
    {
      id: 'model',
      name: 'Model',
      currentValue: 'opus',
      options: [{ value: 'opus', name: 'Opus' }],
    },
  ]),
}))

vi.mock('electron', () => ({
  app: { getPath: () => '/no-temp' },
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
}))
vi.mock('../../../src/logger', () => ({ logger: { error: vi.fn() } }))
vi.mock('../../../src/agents/acp/agent-service-instance', () => ({
  agentService: () => service,
}))

vi.mock('../../../src/agents/acp/agent-registry', () => ({
  knownAgentStatuses: async () => [
    { id: 'gemini', label: 'Gemini CLI', command: 'gemini', args: ['--acp'], installed: true },
  ],
}))

import { registerAgentsHandlers } from '../../../src/ipc/agents.ipc'

const invoke = (channel: string, payload?: unknown) => handlers.get(channel)!({}, payload)

beforeEach(() => {
  vi.clearAllMocks()
  handlers.clear()
  registerAgentsHandlers()
})

describe('agents channels', () => {
  it('registers every channel of the manifest', () => {
    expect([...handlers.keys()].sort()).toEqual(
      [
        'agents:answer',
        'agents:answer-questions',
        'agents:babysit-get',
        'agents:cancel',
        'agents:chat-folder',
        'agents:close',
        'agents:config-get',
        'agents:folders-get',
        'agents:history',
        'agents:known',
        'agents:list',
        'agents:open-asks',
        'agents:prompt',
        'agents:queue-get',
        'agents:queue-set',
        'agents:set-babysit',
        'agents:set-config',
        'agents:set-folders',
        'agents:start',
        'agents:steer',
      ].sort()
    )
  })
})

describe('agents known', () => {
  it('answers with the presets and whether each is installed', async () => {
    expect(await invoke('agents:known')).toEqual({
      data: [
        { id: 'gemini', label: 'Gemini CLI', command: 'gemini', args: ['--acp'], installed: true },
      ],
    })
  })
})

describe('agents start and prompt', () => {
  it('starts an agent with the validated input', async () => {
    service.start.mockResolvedValue({ sessionId: 's1', agentId: 'claude', configOptions: [] })
    const answer = await invoke('agents:start', { cwd: '/work', mode: 'default' })
    expect(service.start).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: '/work', mode: 'default' })
    )
    expect(answer).toEqual({ data: { sessionId: 's1', agentId: 'claude', configOptions: [] } })
  })

  it('starts an agent asked for in ~ in the home folder', async () => {
    await invoke('agents:start', { cwd: '~' })
    expect(service.start).toHaveBeenCalledWith(expect.objectContaining({ cwd: homedir() }))
  })

  it('refuses a payload that does not match, without calling the service', async () => {
    expect(await invoke('agents:start', { cwd: '' })).toMatchObject({ error: 'VALIDATION_ERROR' })
    expect(await invoke('agents:prompt', { sessionId: 's1' })).toMatchObject({
      error: 'VALIDATION_ERROR',
    })
    expect(service.start).not.toHaveBeenCalled()
    expect(service.prompt).not.toHaveBeenCalled()
  })
})

describe('agents start that fails', () => {
  it("answers with the agent's own reason when it gave one", async () => {
    service.start.mockImplementation(async (input) => {
      input.onStartFailed?.('OpenCode can work in one folder only.')
      return null
    })
    expect(await invoke('agents:start', { cwd: '/work' })).toEqual({
      error: 'START_FAILED',
      message: 'OpenCode can work in one folder only.',
    })
  })
})

describe('agents answers and history', () => {
  it('answers an ask, with null cancelling it', async () => {
    service.answer.mockResolvedValue(true)
    expect(
      await invoke('agents:answer', { sessionId: 's1', requestId: 'r1', optionId: null })
    ).toEqual({
      data: true,
    })
    expect(service.answer).toHaveBeenCalledWith('s1', 'r1', null)
  })

  it('returns the history with the time each update arrived, and the open asks', async () => {
    service.readTimedHistory.mockReturnValue([
      { at: 100, update: { sessionUpdate: 'plan' } },
      { at: 250, update: { sessionUpdate: 'usage_update' } },
    ])
    service.openAsks.mockReturnValue([])
    expect(await invoke('agents:history', { sessionId: 's1' })).toEqual({
      data: [{ sessionUpdate: 'plan' }, { sessionUpdate: 'usage_update' }],
      at: [100, 250],
    })
    expect(await invoke('agents:open-asks')).toEqual({ data: [] })
  })

  it('cancels and closes a session', async () => {
    await invoke('agents:cancel', { sessionId: 's1' })
    await invoke('agents:close', { sessionId: 's1' })
    expect(service.cancel).toHaveBeenCalledWith('s1')
    expect(service.close).toHaveBeenCalledWith('s1')
  })
})

describe('agents questions answers', () => {
  it('answers a questions ask with each field by its key', async () => {
    service.answerQuestions.mockResolvedValue(true)
    const content = { question_0: 'Postgres', question_1: ['Lint', 'Tests'] }
    expect(
      await invoke('agents:answer-questions', { sessionId: 's1', requestId: 'r1', content })
    ).toEqual({ data: true })
    expect(service.answerQuestions).toHaveBeenCalledWith('s1', 'r1', content)
  })
})

describe('agents steer, queue and images', () => {
  it('steers a session and replaces its queue', async () => {
    await invoke('agents:steer', { sessionId: 's1', text: 'instead' })
    await invoke('agents:queue-set', { sessionId: 's1', messages: [{ text: 'next' }] })
    expect(service.steer).toHaveBeenCalledWith('s1', 'instead', undefined)
    expect(service.queueSet).toHaveBeenCalledWith('s1', [{ text: 'next' }])
  })

  it('answers the queue of a session as it stands', async () => {
    expect(await invoke('agents:queue-get', { sessionId: 's1' })).toEqual({ data: ['waiting'] })
    expect(service.queueOf).toHaveBeenCalledWith('s1')
  })

  it.each([
    ['agents:prompt', 'prompt'],
    ['agents:steer', 'steer'],
  ] as const)('passes the images of %s to the service', async (channel, method) => {
    const images = [{ mimeType: 'image/png', data: 'aGk=' }]
    await invoke(channel, { sessionId: 's1', text: 'look', images })
    expect(service[method]).toHaveBeenCalledWith('s1', 'look', images)
  })
})

describe('agents prompt and steer on a session that does not run', () => {
  it.each(['agents:prompt', 'agents:steer'])('fails on %s and sends nothing', async (channel) => {
    service.isLive.mockReturnValueOnce(false)
    expect(await invoke(channel, { sessionId: 'terminal-1', text: 'hello' })).toEqual({
      error: 'NOT_RUNNING',
      message: 'No agent session with the id terminal-1 is running.',
    })
    expect(service.prompt).not.toHaveBeenCalled()
    expect(service.steer).not.toHaveBeenCalled()
  })
})

describe('agents babysit', () => {
  it('turns Babysit mode on for the session', async () => {
    expect(await invoke('agents:set-babysit', { sessionId: 's1', on: true })).toEqual({
      data: true,
    })
    expect(service.setBabysit).toHaveBeenCalledWith('s1', true)
  })

  it('refuses a toggle that is not a boolean', async () => {
    await invoke('agents:set-babysit', { sessionId: 's1', on: 'yes' })
    expect(service.setBabysit).not.toHaveBeenCalled()
  })

  it('answers the Babysit mode of a session as it stands', async () => {
    expect(await invoke('agents:babysit-get', { sessionId: 's1' })).toEqual({
      data: { on: true, status: 'Waiting on 3 checks' },
    })
    expect(service.babysitOf).toHaveBeenCalledWith('s1')
  })
})

describe('agents:config-get', () => {
  it('answers the config options of a session as they stand', async () => {
    expect(await invoke('agents:config-get', { sessionId: 's1' })).toEqual({
      data: [
        {
          id: 'model',
          name: 'Model',
          currentValue: 'opus',
          options: [{ value: 'opus', name: 'Opus' }],
        },
      ],
    })
    expect(service.configOf).toHaveBeenCalledWith('s1')
  })
})

describe('agents:folders-get', () => {
  it('answers the folders of a session as they stand', async () => {
    const folders = {
      cwd: '/work',
      additionalDirectories: ['/docs'],
      wanted: ['/docs'],
      changing: false,
      takesFolders: true,
    }
    service.foldersOf.mockReturnValueOnce(folders)
    expect(await invoke('agents:folders-get', { sessionId: 's1' })).toEqual({ data: folders })
    expect(service.foldersOf).toHaveBeenCalledWith('s1')
  })

  it('answers null for a session that is not live', async () => {
    expect(await invoke('agents:folders-get', { sessionId: 's1' })).toEqual({ data: null })
  })
})

describe('agents:set-folders', () => {
  it('answers true when the folders changed', async () => {
    service.setFolders.mockResolvedValueOnce(true)
    expect(
      await invoke('agents:set-folders', { sessionId: 's1', additionalDirectories: ['/docs'] })
    ).toEqual({ data: true })
    expect(service.setFolders).toHaveBeenCalledWith('s1', ['/docs'])
  })

  it('answers the reason when they could not change', async () => {
    service.setFolders.mockResolvedValueOnce('Send a message first, then add folders.')
    expect(
      await invoke('agents:set-folders', { sessionId: 's1', additionalDirectories: ['/docs'] })
    ).toEqual({ error: 'FOLDERS_FAILED', message: 'Send a message first, then add folders.' })
  })

  it('refuses an empty folder', async () => {
    expect(
      await invoke('agents:set-folders', { sessionId: 's1', additionalDirectories: [''] })
    ).toMatchObject({ error: expect.any(String) })
    expect(service.setFolders).not.toHaveBeenCalled()
  })
})
