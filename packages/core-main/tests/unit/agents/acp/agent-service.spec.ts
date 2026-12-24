import { describe, it, expect, vi, beforeEach } from 'vitest'
import { RequestError, type PromptResponse } from '@agentclientprotocol/sdk/unstable'
import type {
  AgentPermissionAsk,
  AgentPermissionSettled,
  AgentUpdate,
  StartAgentInput,
} from '@terminator/extension-sdk'
import {
  createAgentService,
  type AgentStartInput,
  type AgentLink,
  type AgentServiceDeps,
} from '../../../../src/agents/acp/agent-service'
import { partialFake } from '../../../../../test-support/src/fakes'
import { createAgentLog } from '../../../../src/agents/acp/agent-log'
import { makeTempDir } from '../../../../../test-support/src/temp-dir'
import { eventually } from '../../../../../test-support/src/eventually'
import { fakeConnector, SESSION_ID, type FakeAgent } from './fake-agent'

const turns = vi.hoisted(() => ({ setTurn: vi.fn(), clearTurn: vi.fn() }))
const asks = vi.hoisted(() => ({ raiseAsk: vi.fn(), clearAsk: vi.fn() }))
const log = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }))
vi.mock('../../../../src/logger', () => ({ makeLogger: () => log }))
vi.mock('../../../../src/agents/agent-turns', () => turns)
vi.mock('../../../../src/agents/ask-watcher', () => asks)

const OPTIONS = [
  { optionId: 'allow', name: 'Allow', kind: 'allow_once' as const },
  { optionId: 'reject', name: 'Reject', kind: 'reject_once' as const },
]

const recordTab = vi.fn()

function serviceWith(
  connect: AgentServiceDeps['connect'],
  broadcast = vi.fn(),
  extra: Partial<AgentServiceDeps> = {}
) {
  return createAgentService({
    connect,
    listAgents: () => [{ id: 'claude', label: 'Claude Code' }],
    defaultAgentId: () => 'claude',
    log: createAgentLog({ directory: makeTempDir('agent-service-'), now: () => 1 }),
    scratchDirectory: makeTempDir('agent-scratch-'),
    scrollbackLimit: () => 5000,
    broadcast,
    recordTab,
    now: () => 0,
    ...extra,
  })
}

// Only an agent that never answers may meet a short start time. Any other start must finish on the
// slowest runner, so it keeps the service's own bound.
const NEVER_ANSWERS = { startTimeoutMs: 50 }

function setup() {
  const fakes = fakeConnector()
  const broadcast = vi.fn()
  return { ...fakes, broadcast, service: serviceWith(fakes.connect, broadcast) }
}

/** What `service.start` answers, or a failure when the fake agent did not start. */
async function startedOn(service: ReturnType<typeof serviceWith>, input: StartAgentInput) {
  const result = await service.start(input)
  if (!result) throw new Error('the fake agent did not start')
  return result
}

async function started(input: StartAgentInput = { cwd: '/work' }) {
  const context = setup()
  const result = await startedOn(context.service, input)
  return { ...context, sessionId: result.sessionId, agent: context.agents[0], result }
}

type Started = Awaited<ReturnType<typeof started>>

/** The agent asks to write a file; resolves with the ask the service raised and the outcome. */
async function askedOf({ service, agent, sessionId }: Started) {
  const raised = new Promise<AgentPermissionAsk>((resolve) =>
    service.onPermission(sessionId, resolve)
  )
  const outcome = agent.toClient.requestPermission({
    sessionId: SESSION_ID,
    options: OPTIONS,
    toolCall: { toolCallId: 't1', title: 'Write a.txt', kind: 'edit', rawInput: { file: 'a.txt' } },
  })
  return { ask: await raised, outcome }
}

function chunk(agent: FakeAgent, text: string) {
  return agent.toClient.sessionUpdate({
    sessionId: SESSION_ID,
    update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
  })
}

/** The position each `agents:update` broadcast named, in order. */
const positionsOf = (broadcast: ReturnType<typeof vi.fn>): unknown[] =>
  broadcast.mock.calls
    .filter(([channel]) => channel === 'agents:update')
    .map(([, payload]) => (payload as { position: unknown }).position)

beforeEach(() => vi.clearAllMocks())

describe('start', () => {
  it('returns the select options with the mode applied', async () => {
    const { result, agent } = await started({ cwd: '/work', mode: 'default' })
    expect(result.configOptions.map((option) => option.id)).toEqual(['mode', 'model'])
    expect(result.configOptions[0].currentValue).toBe('default')
    expect(agent.calls.find((call) => call.method === 'setSessionMode')?.params).toEqual({
      sessionId: SESSION_ID,
      modeId: 'default',
    })
  })

  it('flattens grouped choices', async () => {
    const { result } = await started()
    expect(result.configOptions[1].options).toEqual([
      { value: 'opus', name: 'Opus' },
      { value: 'haiku', name: 'Haiku' },
    ])
  })

  it('sends the agent meta with the new session', async () => {
    const meta = { claudeCode: { options: { model: 'haiku' } } }
    const { agent } = await started({ cwd: '/work', agentMeta: meta })
    expect(agent.calls.find((call) => call.method === 'newSession')?.params).toMatchObject({
      cwd: '/work',
      _meta: meta,
    })
  })
})

describe('start with a resume or a tab', () => {
  it('loads the session to resume it', async () => {
    const { agent, sessionId } = await started({ cwd: '/work', resume: 'old-session' })
    const methods = agent.calls.map((call) => call.method)
    expect(sessionId).toBe('old-session')
    expect(methods).toContain('loadSession')
    expect(methods).not.toContain('newSession')
  })

  it('opens a tab named by the session when asked', async () => {
    const tab = { projectId: 'p1', title: 'Fix' }
    const { broadcast } = await started({ cwd: '/work', tab })
    expect(broadcast).toHaveBeenCalledWith('terminal:adopt', {
      sessionId: SESSION_ID,
      projectId: 'p1',
      tabTitle: 'Fix',
      scrollbackLimit: 5000,
      surface: 'agent',
      cwd: '/work',
    })
  })
  it("opens a scheduled run's tab hidden when asked", async () => {
    const tab = { projectId: 'p1', title: 'Nightly', hidden: true }
    const { broadcast } = await started({ cwd: '/work', tab })
    expect(broadcast).toHaveBeenCalledWith(
      'terminal:adopt',
      expect.objectContaining({ sessionId: SESSION_ID, hidden: true })
    )
  })
})

describe('start — recording a tab', () => {
  it('records the conversation of a session that has a tab', async () => {
    const tab = { projectId: 'p1', title: 'Fix' }
    await started({ cwd: '/work', tab })
    expect(recordTab).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      agentId: 'claude',
      cwd: '/work',
      additionalDirectories: [],
      tab,
    })
  })

  it('records nothing for a session without a tab', async () => {
    recordTab.mockClear()
    await started({ cwd: '/work' })
    expect(recordTab).not.toHaveBeenCalled()
  })

  it('returns null when the agent cannot start', async () => {
    const service = serviceWith(() => Promise.reject(new Error('no such file')))
    expect(await service.start({ cwd: '/work' })).toBeNull()
  })
})

const folders = ['/work/api', '/work/web']

async function startedIn(input: AgentStartInput, additionalDirectories: boolean) {
  const fakes = fakeConnector({}, { image: true, steering: true, additionalDirectories })
  const onStartFailed = vi.fn()
  const result = await serviceWith(fakes.connect).start({ ...input, onStartFailed })
  return { result, onStartFailed, agent: fakes.agents[0] }
}

const paramsOf = (agent: FakeAgent, method: string) =>
  agent.calls.find((call) => call.method === method)?.params

describe('start in several folders', () => {
  it('sends the other folders with the new session when the agent takes them', async () => {
    const { agent } = await startedIn({ cwd: '/work', additionalDirectories: folders }, true)
    expect(paramsOf(agent, 'newSession')).toMatchObject({ additionalDirectories: folders })
  })

  it('sends the other folders again when it resumes a session', async () => {
    const input = { cwd: '/work', resume: 'old-session', additionalDirectories: folders }
    const { agent } = await startedIn(input, true)
    expect(paramsOf(agent, 'loadSession')).toMatchObject({ additionalDirectories: folders })
  })

  it('sends no other folders when there are none', async () => {
    const { agent } = await startedIn({ cwd: '/work', additionalDirectories: [] }, true)
    expect(paramsOf(agent, 'newSession')).not.toHaveProperty('additionalDirectories')
  })
})

describe('start in several folders, refused or recorded', () => {
  it('fails with a reason the person can read when the agent works in one folder only', async () => {
    const { result, onStartFailed, agent } = await startedIn(
      { cwd: '/work', additionalDirectories: folders },
      false
    )
    expect(result).toBeNull()
    expect(onStartFailed.mock.calls).toEqual([
      ['Claude Code can work in one folder only. Remove the other folders and try again.'],
    ])
    expect(paramsOf(agent, 'newSession')).toBeUndefined()
  })

  it('records the other folders with the conversation of its tab', async () => {
    const tab = { projectId: 'p1', title: 'Fix' }
    await startedIn({ cwd: '/work', additionalDirectories: folders, tab }, true)
    expect(recordTab).toHaveBeenCalledWith(
      expect.objectContaining({ cwd: '/work', additionalDirectories: folders })
    )
  })
})

describe('a start mode the agent does not offer', () => {
  it('leaves the agent in its own mode', async () => {
    const { result, agent } = await started({ cwd: '/work', mode: 'yolo' })
    expect(result.configOptions[0].currentValue).toBe('auto')
    expect(agent.calls.some((call) => call.method === 'setSessionMode')).toBe(false)
  })
})

describe('a start that fails', () => {
  const details = 'Mode dontAsk is not available in this session'

  async function startFailing(failures: Parameters<typeof fakeConnector>[0], mode?: string) {
    const fakes = fakeConnector(failures)
    const onStartFailed = vi.fn()
    const result = await serviceWith(fakes.connect).start({ cwd: '/work', mode, onStartFailed })
    return { result, onStartFailed }
  }

  it('tells onStartFailed the details the agent gave when session/new fails', async () => {
    const { result, onStartFailed } = await startFailing({
      newSession: new RequestError(-32603, 'Internal error', { details }),
    })
    expect(result).toBeNull()
    expect(onStartFailed.mock.calls).toEqual([[details]])
  })

  it('tells onStartFailed the details the agent gave when the mode is refused', async () => {
    const { result, onStartFailed } = await startFailing(
      { setSessionMode: new RequestError(-32603, 'Internal error', { details }) },
      'default'
    )
    expect(result).toBeNull()
    expect(onStartFailed.mock.calls).toEqual([[details]])
  })

  it('tells onStartFailed the message when the error carries no data', async () => {
    const { onStartFailed } = await startFailing({
      newSession: new RequestError(-32603, 'Internal error'),
    })
    expect(onStartFailed.mock.calls).toEqual([['Internal error']])
  })
})

describe('updates', () => {
  it('reach listeners, windows and the log', async () => {
    const { service, agent, broadcast, sessionId } = await started()
    const heard: AgentUpdate[] = []
    service.onUpdate(sessionId, (update) => heard.push(update))
    await chunk(agent, 'hi')
    await eventually(() => expect(heard).toHaveLength(1))
    const update = heard[0]
    expect(update.sessionUpdate).toBe('agent_message_chunk')
    expect(broadcast).toHaveBeenCalledWith('agents:update', {
      sessionId,
      update,
      position: 0,
      at: 0,
    })
    expect(service.readTimedHistory(sessionId)).toEqual([{ at: 0, update }])
  })
})

describe('update listeners', () => {
  it('stop hearing updates once disposed', async () => {
    const { service, agent, sessionId } = await started()
    const heard: AgentUpdate[] = []
    const dispose = service.onUpdate(sessionId, (update) => heard.push(update))
    await chunk(agent, 'one')
    await eventually(() => expect(heard).toHaveLength(1))
    dispose()
    const heardLater: AgentUpdate[] = []
    service.onUpdate(sessionId, (update) => heardLater.push(update))
    await chunk(agent, 'two')
    await eventually(() => expect(heardLater).toHaveLength(1))
    expect(heard).toHaveLength(1)
  })
})

describe('updates and the history', () => {
  it('reach windows with their position in the history', async () => {
    const { agent, broadcast } = await started()
    await chunk(agent, 'one')
    await chunk(agent, 'two')
    await eventually(() => expect(positionsOf(broadcast)).toEqual([0, 1]))
  })

  it('of a resumed session take positions after its history', async () => {
    const { service, agents, broadcast } = setup()
    const first = await startedOn(service, { cwd: '/work' })
    await chunk(agents[0], 'before')
    await eventually(() => expect(positionsOf(broadcast)).toEqual([0]))
    await service.close(first.sessionId)
    await startedOn(service, { cwd: '/work', resume: first.sessionId })
    await chunk(agents[1], 'after')
    await eventually(() => expect(positionsOf(broadcast)).toEqual([0, 1]))
  })
})

describe('permission', () => {
  it('goes to the listener, the windows and the ask watcher', async () => {
    const context = await started()
    const { ask } = await askedOf(context)
    expect(ask).toMatchObject({ title: 'Write a.txt', kind: 'edit', rawInput: { file: 'a.txt' } })
    expect(context.broadcast).toHaveBeenCalledWith('agents:permission', {
      sessionId: context.sessionId,
      ask,
    })
    expect(asks.raiseAsk).toHaveBeenCalledWith(
      context.sessionId,
      expect.objectContaining({ message: 'Write a.txt' })
    )
    expect(context.service.openAsks()).toEqual([ask])
  })
})

describe('permission ask fields', () => {
  const meta = { claudeCode: { toolName: 'Write' } }

  it('carries the tool call id and the _meta its tool_call reported', async () => {
    const context = await started()
    await context.agent.toClient.sessionUpdate({
      sessionId: SESSION_ID,
      update: { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Write', _meta: meta },
    })
    const { ask } = await askedOf(context)
    expect(ask).toMatchObject({ toolCallId: 't1', toolCallMeta: meta })
  })

  it('has no _meta for a tool call that reported none', async () => {
    const { ask } = await askedOf(await started())
    expect(ask).toMatchObject({ toolCallId: 't1', toolCallMeta: null })
  })
})

describe('permission settled', () => {
  it('tells a listener when an ask is settled', async () => {
    const context = await started()
    const settled: AgentPermissionSettled[] = []
    context.service.onPermissionSettled(context.sessionId, (s) => settled.push(s))
    const { ask } = await askedOf(context)
    await context.service.answer(context.sessionId, ask.requestId, 'allow')
    expect(settled).toEqual([{ requestId: ask.requestId, outcome: 'allowed' }])
  })

  it('says whether the ask was rejected or cancelled', async () => {
    const context = await started()
    const settled: AgentPermissionSettled[] = []
    context.service.onPermissionSettled(context.sessionId, (s) => settled.push(s))
    const first = await askedOf(context)
    await context.service.answer(context.sessionId, first.ask.requestId, 'reject')
    const second = await askedOf(context)
    context.service.cancel(context.sessionId)
    expect(settled.map((s) => s.outcome)).toEqual(['rejected', 'cancelled'])
    expect(settled[1].requestId).toBe(second.ask.requestId)
  })

  it('stops telling a listener that was disposed', async () => {
    const context = await started()
    const settled: AgentPermissionSettled[] = []
    const dispose = context.service.onPermissionSettled(context.sessionId, (s) => settled.push(s))
    dispose()
    const { ask } = await askedOf(context)
    await context.service.answer(context.sessionId, ask.requestId, 'allow')
    expect(settled).toEqual([])
  })
})

describe('permission answers', () => {
  it('is settled by the first answer only', async () => {
    const context = await started()
    const { service, sessionId, broadcast } = context
    const { ask, outcome } = await askedOf(context)
    expect(await service.answer(sessionId, ask.requestId, 'reject')).toBe(true)
    expect(await service.answer(sessionId, ask.requestId, 'allow')).toBe(false)
    expect(await outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'reject' } })
    expect(broadcast).toHaveBeenCalledWith('agents:permission-settled', {
      sessionId,
      requestId: ask.requestId,
      outcome: 'rejected',
    })
    expect(asks.clearAsk).toHaveBeenCalledWith(sessionId)
  })

  it('refuses an option it does not offer, and a null answer cancels', async () => {
    const context = await started()
    const { ask, outcome } = await askedOf(context)
    const { service, sessionId } = context
    expect(await service.answer(sessionId, ask.requestId, 'bogus')).toBe(false)
    expect(await service.answer(sessionId, ask.requestId, null)).toBe(true)
    expect(await outcome).toEqual({ outcome: { outcome: 'cancelled' } })
  })
})

describe('prompt', () => {
  it('marks the turn while it runs', async () => {
    const { service, agent, sessionId } = await started()
    agent.onPrompt = async () => {
      expect(turns.setTurn).toHaveBeenLastCalledWith(sessionId, true)
      return { stopReason: 'end_turn' }
    }
    expect(await service.prompt(sessionId, 'hello')).toEqual({ stopReason: 'end_turn' })
    expect(turns.setTurn).toHaveBeenLastCalledWith(sessionId, false)
  })

  it('answers error for an unknown session', async () => {
    expect(await setup().service.prompt('nope', 'hello')).toEqual({ stopReason: 'error' })
  })

  it('answers error when the agent fails', async () => {
    const { service, agent, sessionId } = await started()
    agent.onPrompt = () => Promise.reject(new Error('boom'))
    expect(await service.prompt(sessionId, 'hello')).toEqual({ stopReason: 'error' })
  })
})

describe('the end of a turn', () => {
  it('tells onTurnEnd which session ended a turn, whatever stopped it', async () => {
    const onTurnEnd = vi.fn()
    const { connect, agents } = fakeConnector()
    const service = serviceWith(connect, vi.fn(), { onTurnEnd })
    const { sessionId } = await startedOn(service, { cwd: '/work' })
    agents[0].onPrompt = async () => ({ stopReason: 'cancelled' })
    await service.prompt(sessionId, 'open the pull request')
    await eventually(() => expect(onTurnEnd).toHaveBeenCalledWith(sessionId))
  })
})

describe('a prompt that fails because its session was closed', () => {
  // Foundry closes a role once it has answered; the prompt still open then fails with the
  // connection, which the session's end already reports.
  it('is not logged as an error', async () => {
    const { service, agent, sessionId } = await started()
    let fail: (error: Error) => void = () => undefined
    const inFlight = new Promise<void>((sent) => {
      agent.onPrompt = () =>
        new Promise((_resolve, reject) => {
          fail = reject
          sent()
        })
    })
    log.error.mockClear()
    const turn = service.prompt(sessionId, 'hello')
    await inFlight
    await service.close(sessionId)
    fail(new Error('ACP connection closed'))
    expect(await turn).toEqual({ stopReason: 'error' })
    expect(log.error).not.toHaveBeenCalled()
  })

  it('is still an error while the session is open', async () => {
    const { service, agent, sessionId } = await started()
    agent.onPrompt = () => Promise.reject(new Error('boom'))
    log.error.mockClear()
    await service.prompt(sessionId, 'hello')
    expect(log.error).toHaveBeenCalledWith('agent prompt failed', expect.anything())
  })
})

describe('a prompt whose connection closed first', () => {
  it('is not logged as an error when the connection closed before the exit was seen', async () => {
    const { service, agent, sessionId } = await started()
    const inFlight = new Promise<void>((sent) => {
      agent.onPrompt = () => {
        sent()
        return new Promise(() => undefined)
      }
    })
    log.error.mockClear()
    const turn = service.prompt(sessionId, 'hello')
    await inFlight
    agent.disconnect()
    expect(await turn).toEqual({ stopReason: 'error' })
    expect(log.error).not.toHaveBeenCalled()
  })
})

describe('a failed prompt', () => {
  it('says in the conversation, in plain words, that the agent failed', async () => {
    const { service, agent, sessionId } = await started()
    const heard: AgentUpdate[] = []
    service.onUpdate(sessionId, (update) => heard.push(update))
    agent.onPrompt = () => Promise.reject(new Error('Internal error: query closed'))
    await service.prompt(sessionId, 'hello')
    expect(heard.map((update) => update.sessionUpdate)).toEqual([
      'user_message_chunk',
      'agent_message_chunk',
    ])
    const text = (heard[1].content as { text: string }).text
    expect(text).toContain('The agent stopped with an error')
    expect(text).not.toContain('query closed')
  })

  it('adds nothing to the reply of a one-shot run', async () => {
    const { service, firstAgent } = setup()
    const run = service.runOnce({ cwd: '/w', prompt: 'review' })
    const agent = await firstAgent
    agent.onPrompt = () => Promise.reject(new Error('boom'))
    expect(await run).toMatchObject({ text: '', stopReason: 'error' })
  })
})

describe('a prompt sent right after a cancel', () => {
  it('waits for the cancelled turn to end, so the cancel cannot drop it', async () => {
    const { service, agent, sessionId } = await started()
    const { texts, turn, received } = heldTurn(agent)
    const first = service.prompt(sessionId, 'first')
    await received
    service.cancel(sessionId)
    const second = service.prompt(sessionId, 'second')
    await flushed(service, sessionId)
    expect(texts).toEqual(['first'])
    turn.end('cancelled')
    expect(await first).toEqual({ stopReason: 'cancelled' })
    await eventually(() => expect(texts).toEqual(['first', 'second']))
    turn.end('end_turn')
    expect(await second).toEqual({ stopReason: 'end_turn' })
  })
})

describe('a cancel with no prompt running', () => {
  it('sends no cancel when no prompt is running, so it cannot reach the next one', async () => {
    const { service, agent, sessionId } = await started()
    service.cancel(sessionId)
    await flushed(service, sessionId)
    expect(agent.calls.map((call) => call.method)).not.toContain('cancel')
  })
})

describe('a prompt an earlier cancel dropped', () => {
  it('is sent once more when the cancel before it still dropped it', async () => {
    const { service, agent, sessionId } = await started()
    const { texts, turn, received } = heldTurn(agent)
    const first = service.prompt(sessionId, 'first')
    await received
    service.cancel(sessionId)
    const second = service.prompt(sessionId, 'second')
    turn.end('end_turn') // The first turn had already ended when the cancel arrived.
    expect(await first).toEqual({ stopReason: 'end_turn' })
    await eventually(() => expect(texts).toEqual(['first', 'second']))
    turn.end('cancelled')
    await eventually(() => expect(texts).toEqual(['first', 'second', 'second']))
    turn.end('end_turn')
    expect(await second).toEqual({ stopReason: 'end_turn' })
  })

  it('is not sent again when it was the one cancelled', async () => {
    const { service, agent, sessionId } = await started()
    const { texts, turn, received } = heldTurn(agent)
    const only = service.prompt(sessionId, 'only')
    await received
    service.cancel(sessionId)
    turn.end('cancelled')
    expect(await only).toEqual({ stopReason: 'cancelled' })
    await flushed(service, sessionId)
    expect(texts).toEqual(['only'])
  })
})

/** A prompt the test ends: `received` settles once the agent has it. */
function heldTurn(agent: FakeAgent) {
  const texts: string[] = []
  const turn = { end: (_stopReason: PromptResponse['stopReason']): void => {} }
  let markReceived = (): void => {}
  const received = new Promise<void>((resolve) => (markReceived = resolve))
  agent.onPrompt = (params) => {
    texts.push((params.prompt[0] as { text: string }).text)
    markReceived()
    return new Promise((resolve) => (turn.end = (stopReason) => resolve({ stopReason })))
  }
  return { texts, turn, received }
}

/** A request round trip: everything the service sent before it has reached the agent. */
const flushed = (service: Started['service'], sessionId: string) =>
  service.setConfig(sessionId, 'mode', 'auto')

const EFFORT_UPDATE = {
  sessionUpdate: 'config_option_update' as const,
  configOptions: [
    {
      id: 'effort',
      name: 'Effort',
      type: 'select' as const,
      currentValue: 'high',
      options: [{ value: 'high', name: 'High' }],
    },
  ],
}
const EFFORT = [
  {
    id: 'effort',
    name: 'Effort',
    currentValue: 'high',
    options: [{ value: 'high', name: 'High' }],
  },
]
// What the fake agent answers a setting with, flattened as the window reads it.
const FAKE_AGENT_OPTIONS = [
  {
    id: 'mode',
    name: 'Mode',
    currentValue: 'auto',
    options: [
      { value: 'auto', name: 'Auto' },
      { value: 'default', name: 'Default' },
    ],
  },
  {
    id: 'model',
    name: 'Model',
    currentValue: 'opus',
    options: [
      { value: 'opus', name: 'Opus' },
      { value: 'haiku', name: 'Haiku' },
    ],
  },
]

describe('config options', () => {
  it('answers the options the session started with, and none for an unknown session', async () => {
    const { service, sessionId } = await started()
    expect(service.configOf(sessionId)).toEqual(FAKE_AGENT_OPTIONS)
    expect(service.configOf('no-such-session')).toEqual([])
  })

  it('takes the options an agent sends in a config_option_update and broadcasts them', async () => {
    const { service, agent, broadcast, sessionId } = await started()
    await agent.toClient.sessionUpdate({ sessionId: SESSION_ID, update: EFFORT_UPDATE })
    await eventually(() => expect(service.configOf(sessionId)).toEqual(EFFORT))
    expect(broadcast).toHaveBeenCalledWith('agents:config', { sessionId, configOptions: EFFORT })
  })

  it('broadcasts the options the agent answers a setting with', async () => {
    const { service, broadcast, sessionId } = await started()
    await service.setConfig(sessionId, 'model', 'haiku')
    expect(broadcast).toHaveBeenCalledWith('agents:config', {
      sessionId,
      configOptions: FAKE_AGENT_OPTIONS.map((option) =>
        option.id === 'model' ? { ...option, currentValue: 'haiku' } : option
      ),
    })
  })
})

describe('config options of a resumed session', () => {
  it('tells the window nothing of an update replayed while the session loads', async () => {
    const { service, firstAgent, broadcast } = setup()
    const starting = startedOn(service, { cwd: '/work', resume: SESSION_ID })
    const agent = await firstAgent
    agent.onLoad = () =>
      agent.toClient.sessionUpdate({ sessionId: SESSION_ID, update: EFFORT_UPDATE })
    const { sessionId } = await starting
    expect(broadcast.mock.calls.filter(([channel]) => channel === 'agents:config')).toEqual([])
    expect(service.configOf(sessionId)).toEqual(FAKE_AGENT_OPTIONS)
  })
})

describe('cancel, setConfig and models', () => {
  it('cancel tells the agent and cancels the open asks', async () => {
    const context = await started()
    const { turn } = heldTurn(context.agent)
    const running = context.service.prompt(context.sessionId, 'hello')
    const { outcome } = await askedOf(context)
    context.service.cancel(context.sessionId)
    expect(await outcome).toEqual({ outcome: { outcome: 'cancelled' } })
    await context.agent.cancelled
    turn.end('cancelled')
    expect(await running).toEqual({ stopReason: 'cancelled' })
  })

  it('sets a known option and refuses an unknown one', async () => {
    const { service, agent, sessionId } = await started()
    expect(await service.setConfig(sessionId, 'model', 'haiku')).toBe(true)
    expect(await service.setConfig(sessionId, 'nope', 'x')).toBe(false)
    expect(agent.calls.filter((call) => call.method === 'setSessionConfigOption')).toHaveLength(1)
  })

  it('reads the model option once per agent from a throwaway session', async () => {
    const { service, agents } = setup()
    expect((await service.models())?.id).toBe('model')
    await service.models('claude')
    expect(agents).toHaveLength(1)
    expect(agents[0].killed).toBe(true)
  })
})

describe('close', () => {
  it('kills the process and closes the tab', async () => {
    const tab = { projectId: 'p', title: 't' }
    const { service, agent, broadcast, sessionId } = await started({ cwd: '/w', tab })
    await service.close(sessionId)
    expect(agent.killed).toBe(true)
    expect(broadcast).toHaveBeenCalledWith('terminal:close-tab', { sessionId })
    expect(turns.clearTurn).toHaveBeenCalledWith(sessionId)
  })

  it('closes no tab for a session without one', async () => {
    const { service, broadcast, sessionId } = await started()
    await service.close(sessionId)
    expect(broadcast).not.toHaveBeenCalledWith('terminal:close-tab', expect.anything())
  })

  it('disposeAll ends every agent', async () => {
    const { service, agent } = await started()
    await service.disposeAll()
    expect(agent.killed).toBe(true)
  })
})

describe('process exit', () => {
  it('tells listeners and the windows, and ends the turn', async () => {
    const { service, agent, broadcast, sessionId } = await started()
    const ended = new Promise<number | null>((resolve) => service.onEnd(sessionId, resolve))
    agent.exit(3)
    expect(await ended).toBe(3)
    expect(broadcast).toHaveBeenCalledWith('agents:end', { sessionId, exitCode: 3 })
    expect(turns.clearTurn).toHaveBeenCalledWith(sessionId)
    expect(await service.prompt(sessionId, 'again')).toEqual({ stopReason: 'error' })
  })

  it('rejects the open asks', async () => {
    const context = await started()
    const { ask, outcome } = await askedOf(context)
    context.agent.exit(1)
    expect(await outcome).toEqual({ outcome: { outcome: 'cancelled' } })
    expect(asks.clearAsk).toHaveBeenCalledWith(context.sessionId)
    expect(await context.service.answer(context.sessionId, ask.requestId, 'allow')).toBe(false)
  })
})

describe('runOnce', () => {
  it('rejects every ask and returns the text of the reply', async () => {
    const { service, firstAgent } = setup()
    const run = service.runOnce({ cwd: '/w', prompt: 'say hi' })
    const agent = await firstAgent
    agent.onPrompt = async () => {
      const outcome = await askedOutcome(agent)
      expect(outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'reject' } })
      await chunk(agent, 'Hel')
      await chunk(agent, 'lo')
      return { stopReason: 'end_turn' }
    }
    expect(await run).toEqual({ text: 'Hello', stopReason: 'end_turn', sessionId: SESSION_ID })
    expect(agent.killed).toBe(true)
  })

  it('cancels, closes and reports a time out', async () => {
    const { service, firstAgent } = setup()
    const run = service.runOnce({ cwd: '/w', prompt: 'slow', timeoutMs: 1 })
    const agent = await firstAgent
    agent.onPrompt = async () => {
      await agent.cancelled
      return { stopReason: 'cancelled' }
    }
    expect(await run).toMatchObject({ error: 'TIMEOUT' })
    expect(agent.killed).toBe(true)
  })
})

describe('runOnce cancelled by its caller', () => {
  it('names the session once it exists, so a cancel reaches the agent', async () => {
    const { service, firstAgent } = setup()
    const onStarted = vi.fn((sessionId: string) => service.cancel(sessionId))
    const run = service.runOnce({ cwd: '/w', prompt: 'slow', onStarted })
    const agent = await firstAgent
    agent.onPrompt = async () => {
      await agent.cancelled
      return { stopReason: 'cancelled' }
    }
    expect(await run).toMatchObject({ stopReason: 'cancelled', sessionId: SESSION_ID })
    expect(onStarted).toHaveBeenCalledWith(SESSION_ID)
    expect(agent.killed).toBe(true)
  })
})

describe('an agent that never answers', () => {
  it('is killed and reported unavailable once the start time runs out', async () => {
    const link = {
      agent: partialFake<AgentLink['agent']>({ initialize: () => new Promise(() => undefined) }),
      onExit: () => undefined,
      kill: vi.fn(),
      stderrTail: () => '',
    }
    const service = serviceWith(async () => link, vi.fn(), NEVER_ANSWERS)
    expect(await service.runOnce({ cwd: '/w', prompt: 'x' })).toMatchObject({
      error: 'AGENT_UNAVAILABLE',
    })
    expect(link.kill).toHaveBeenCalled()
  })
})

describe('resuming a session that still runs', () => {
  it('takes it over: the old agent is closed, and its run cannot close the new one', async () => {
    const { service, firstAgent, agents } = setup()
    let started: (sessionId: string) => void = () => undefined
    const running = new Promise<string>((resolve) => (started = resolve))
    const run = service.runOnce({ cwd: '/w', prompt: 'slow', timeoutMs: 50, onStarted: started })
    const old = await firstAgent
    old.onPrompt = () => new Promise(() => undefined)
    await service.start({ cwd: '/w', resume: await running })
    expect(old.killed).toBe(true)
    expect(await run).toMatchObject({ error: 'TIMEOUT' })
    expect(agents[1].killed).toBe(false)
    expect(await service.prompt(SESSION_ID, 'still there?')).toEqual({ stopReason: 'end_turn' })
  })
})

describe('runOnce keeps no log', () => {
  it('writes nothing to the agent log for a session nobody can open', async () => {
    const { service, firstAgent } = setup()
    const run = service.runOnce({ cwd: '/w', prompt: 'say hi' })
    const agent = await firstAgent
    agent.onPrompt = async () => {
      await chunk(agent, 'hi')
      return { stopReason: 'end_turn' }
    }
    expect(await run).toMatchObject({ text: 'hi' })
    expect(service.readHistory(SESSION_ID)).toEqual([])
  })
})

describe('runOnce without an agent', () => {
  it('reports an agent that cannot start in plain words', async () => {
    const service = serviceWith(() => Promise.reject(new Error('spawn ENOENT')))
    expect(await service.runOnce({ cwd: '/w', prompt: 'x' })).toMatchObject({
      error: 'AGENT_UNAVAILABLE',
    })
  })
})

function askedOutcome(agent: FakeAgent) {
  return agent.toClient.requestPermission({
    sessionId: SESSION_ID,
    options: OPTIONS,
    toolCall: { toolCallId: 't2', title: 'Run ls', kind: 'execute' },
  })
}

describe('an agent that ignores a cancel', () => {
  it('still reports a time out and is killed', async () => {
    const { service, firstAgent } = setup()
    const run = service.runOnce({ cwd: '/w', prompt: 'stuck', timeoutMs: 1 })
    const agent = await firstAgent
    agent.onPrompt = () => new Promise(() => undefined)
    expect(await run).toMatchObject({ error: 'TIMEOUT' })
    expect(agent.killed).toBe(true)
  })
})

describe('an agent that never answers the mode', () => {
  it('is killed and reported not started once the start time runs out', async () => {
    const link = {
      agent: partialFake<AgentLink['agent']>({
        initialize: async () => ({ protocolVersion: 1 }),
        newSession: async () => ({ sessionId: SESSION_ID }),
        setSessionMode: () => new Promise(() => undefined),
      }),
      onExit: () => undefined,
      kill: vi.fn(),
      stderrTail: () => '',
    }
    const service = serviceWith(async () => link, vi.fn(), NEVER_ANSWERS)
    expect(await service.start({ cwd: '/w', mode: 'default' })).toBeNull()
    expect(link.kill).toHaveBeenCalled()
  })
})

describe('an agent that exits before its session opens', () => {
  it('is reported unavailable without waiting for the start time', async () => {
    const link = {
      agent: partialFake<AgentLink['agent']>({ initialize: () => new Promise(() => undefined) }),
      onExit: (listener: (code: number | null) => void) => listener(127),
      kill: vi.fn(),
      stderrTail: () => '',
    }
    const service = createAgentService({
      ...partialFake<AgentServiceDeps>({}),
      connect: async () => link,
      defaultAgentId: () => 'claude',
      startTimeoutMs: 60_000,
    })
    expect(await service.runOnce({ cwd: '/w', prompt: 'x' })).toMatchObject({
      error: 'AGENT_UNAVAILABLE',
    })
  })
})

const sent = (text: string) => ({
  sessionUpdate: 'user_message_chunk',
  content: { type: 'text', text },
})
const userMessages = (service: Started['service'], sessionId: string) =>
  service.readHistory(sessionId).filter((update) => update.sessionUpdate === 'user_message_chunk')

describe('the sent message', () => {
  it('is published once, to the log and the windows, before the agent gets the prompt', async () => {
    const { service, agent, broadcast, sessionId } = await started()
    const loggedAtPrompt: AgentUpdate[][] = []
    agent.onPrompt = async () => {
      loggedAtPrompt.push(service.readHistory(sessionId))
      return { stopReason: 'end_turn' }
    }
    await service.prompt(sessionId, 'hello')
    expect(loggedAtPrompt).toEqual([[sent('hello')]])
    expect(service.readHistory(sessionId)).toEqual([sent('hello')])
    expect(broadcast).toHaveBeenCalledWith('agents:update', {
      sessionId,
      update: sent('hello'),
      position: 0,
      at: 0,
    })
  })
})

describe('a sent message with images', () => {
  it('keeps its images in the history, in order, after the text', async () => {
    const { service, sessionId } = await started()
    const pictures = [
      { mimeType: 'image/png', data: 'AA==' },
      { mimeType: 'image/jpeg', data: 'BB==' },
    ]
    await service.prompt(sessionId, 'look', pictures)
    expect(userMessages(service, sessionId)).toEqual([
      sent('look'),
      { sessionUpdate: 'user_message_chunk', content: { type: 'image', ...pictures[0] } },
      { sessionUpdate: 'user_message_chunk', content: { type: 'image', ...pictures[1] } },
    ])
  })
})

describe('a steer that joins the running turn', () => {
  it('is published as the operator sent it', async () => {
    const { service, agent, sessionId } = await started()
    let release: () => void = () => undefined
    agent.onPrompt = () =>
      new Promise((resolve) => (release = () => resolve({ stopReason: 'end_turn' })))
    const running = service.prompt(sessionId, 'first')
    await eventually(() => expect(agent.calls.map((call) => call.method)).toContain('prompt'))
    await service.steer(sessionId, 'actually, this')
    expect(userMessages(service, sessionId)).toEqual([sent('first'), sent('actually, this')])
    release()
    await running
  })
})

describe('a steer handed back as a prompt', () => {
  it('is published once, with the prompt it becomes', async () => {
    const { service, agent, sessionId } = await started()
    agent.onSteer = async () => ({ outcome: 'promptRequired' })
    await service.steer(sessionId, 'now')
    await eventually(() => expect(userMessages(service, sessionId)).toEqual([sent('now')]))
  })
})

describe('a queued message', () => {
  it('is published when it is sent after end_turn', async () => {
    const { service, agent, sessionId } = await started()
    const loggedAtPrompt: AgentUpdate[][] = []
    agent.onPrompt = async () => {
      loggedAtPrompt.push(userMessages(service, sessionId))
      return { stopReason: 'end_turn' }
    }
    service.queueSet(sessionId, [{ text: 'next' }])
    await eventually(() => expect(loggedAtPrompt).toEqual([[sent('next')]]))
  })
})

describe('images the agent cannot read', () => {
  it('publish the message, then the notice', async () => {
    const fakes = fakeConnector({}, { image: false, steering: false })
    const service = serviceWith(fakes.connect)
    const result = await startedOn(service, { cwd: '/work' })
    await service.prompt(result.sessionId, 'look', [{ mimeType: 'image/png', data: 'AA==' }])
    const history = service.readHistory(result.sessionId)
    expect(history.map((update) => update.sessionUpdate)).toEqual([
      'user_message_chunk',
      'user_message_chunk',
      'agent_message_chunk',
    ])
  })
})
