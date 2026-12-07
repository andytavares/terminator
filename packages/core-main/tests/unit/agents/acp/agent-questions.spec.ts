import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { CreateElicitationRequest } from '@agentclientprotocol/sdk/unstable'
import {
  applyAskElicitationResponse,
  askUserQuestionsToCreateRequest,
} from '@agentclientprotocol/claude-agent-acp/dist/elicitation.js'
import { createAgentService } from '../../../../src/agents/acp/agent-service'
import { createAgentLog } from '../../../../src/agents/acp/agent-log'
import { makeTempDir } from '../../../../../test-support/src/temp-dir'
import { eventually } from '../../../../../test-support/src/eventually'
import type { AgentQuestionsAsk } from '../../../../../core-shared/src/types/index'
import { fakeConnector, SESSION_ID, type FakeAgent } from './fake-agent'

const asks = vi.hoisted(() => ({ raiseAsk: vi.fn(), clearAsk: vi.fn() }))
const log = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }))
vi.mock('../../../../src/logger', () => ({ makeLogger: () => log }))
vi.mock('../../../../src/agents/agent-turns', () => ({ setTurn: vi.fn(), clearTurn: vi.fn() }))
vi.mock('../../../../src/agents/ask-watcher', () => asks)

/** What Claude asks with its AskUserQuestion tool. */
const QUESTIONS: Parameters<typeof askUserQuestionsToCreateRequest>[0] = [
  {
    question: 'Which database?',
    header: 'Database',
    multiSelect: false,
    options: [
      { label: 'Postgres', description: 'Relational' },
      { label: 'Redis', description: 'In memory' },
    ],
  },
  {
    question: 'Which checks?',
    header: 'Checks',
    multiSelect: true,
    options: [
      { label: 'Lint', description: '' },
      { label: 'Tests', description: '' },
    ],
  },
]

/** The request the Claude adapter sends for those questions. */
const QUESTIONS_REQUEST = askUserQuestionsToCreateRequest(
  QUESTIONS,
  SESSION_ID,
  't1'
) as CreateElicitationRequest

function setup() {
  const fakes = fakeConnector()
  const broadcast = vi.fn()
  const service = createAgentService({
    connect: fakes.connect,
    listAgents: () => [{ id: 'claude', label: 'Claude Code' }],
    defaultAgentId: () => 'claude',
    log: createAgentLog({ directory: makeTempDir('agent-questions-'), now: () => 1 }),
    scratchDirectory: makeTempDir('agent-questions-scratch-'),
    scrollbackLimit: () => 5000,
    broadcast,
    recordTab: vi.fn(),
    now: () => 0,
  })
  return { ...fakes, broadcast, service }
}

async function started() {
  const context = setup()
  const result = await context.service.start({ cwd: '/work' })
  if (!result) throw new Error('the fake agent did not start')
  return { ...context, sessionId: result.sessionId, agent: context.agents[0] }
}

type Started = Awaited<ReturnType<typeof started>>

/** The ask the service broadcast for the windows. */
function broadcastAsk(broadcast: Started['broadcast']): AgentQuestionsAsk {
  const call = broadcast.mock.calls.find(([channel]) => channel === 'agents:permission')
  if (!call) throw new Error('no ask was broadcast')
  return (call[1] as { ask: AgentQuestionsAsk }).ask
}

/** The agent asks its questions; resolves with the raised ask and the agent's pending answer. */
async function askedOf({ agent, broadcast, service }: Started) {
  const response = agent.toClient.createElicitation(QUESTIONS_REQUEST)
  await eventually(() => expect(service.openAsks()).toHaveLength(1))
  return { ask: broadcastAsk(broadcast), response }
}

beforeEach(() => vi.clearAllMocks())

describe('elicitation capability', () => {
  it('advertises form elicitation when it initializes the agent', async () => {
    const { agent } = await started()
    expect(agent.calls.find((call) => call.method === 'initialize')?.params).toMatchObject({
      clientCapabilities: { elicitation: { form: {} } },
    })
  })
})

describe('a questions ask', () => {
  it('goes to the windows and the ask watcher with each question as a field', async () => {
    const context = await started()
    const { ask } = await askedOf(context)
    expect(ask.message).toBe('Please answer the following questions.')
    expect(ask.fields.map(({ key, input, title }) => ({ key, input, title }))).toEqual([
      { key: 'question_0', input: 'one', title: 'Database' },
      { key: 'question_0_custom', input: 'text', title: 'Other' },
      { key: 'question_1', input: 'many', title: 'Checks' },
      { key: 'question_1_custom', input: 'text', title: 'Other' },
    ])
    expect(ask.fields[0]).toMatchObject({
      description: 'Which database?',
      choices: [
        { value: 'Postgres', title: 'Postgres', description: 'Relational' },
        { value: 'Redis', title: 'Redis', description: 'In memory' },
      ],
    })
    expect(asks.raiseAsk).toHaveBeenCalledWith(
      context.sessionId,
      expect.objectContaining({ message: 'Please answer the following questions.' })
    )
  })
})

describe('accepting a questions ask', () => {
  it('sends the answers in the shape the Claude adapter reads', async () => {
    const context = await started()
    const { ask, response } = await askedOf(context)
    const content = { question_0: 'Postgres', question_1: ['Lint'], question_1_custom: 'Types' }
    expect(await context.service.answerQuestions(context.sessionId, ask.requestId, content)).toBe(
      true
    )
    const folded = applyAskElicitationResponse(await response, { questions: QUESTIONS }, QUESTIONS)
    expect(folded).toMatchObject({
      action: 'answered',
      updatedInput: { answers: { 'Which database?': 'Postgres', 'Which checks?': 'Lint, Types' } },
    })
  })

  it('tells the windows it was settled and closes it', async () => {
    const context = await started()
    const { ask } = await askedOf(context)
    await context.service.answerQuestions(context.sessionId, ask.requestId, { question_0: 'Redis' })
    expect(context.broadcast).toHaveBeenCalledWith('agents:permission-settled', {
      sessionId: context.sessionId,
      requestId: ask.requestId,
      outcome: 'allowed',
    })
    expect(context.service.openAsks()).toEqual([])
  })
})

describe('skipping or ending a questions ask', () => {
  it('declines when skipped, and refuses a second answer', async () => {
    const context = await started()
    const { ask, response } = await askedOf(context)
    expect(await context.service.answerQuestions(context.sessionId, ask.requestId, null)).toBe(true)
    expect(await context.service.answerQuestions(context.sessionId, ask.requestId, null)).toBe(
      false
    )
    expect(await response).toEqual({ action: 'decline' })
    expect(asks.clearAsk).toHaveBeenCalledWith(context.sessionId)
  })

  it('cancels when the session ends before an answer', async () => {
    const context = await started()
    const { response } = await askedOf(context)
    await context.service.close(context.sessionId)
    expect(await response).toEqual({ action: 'cancel' })
  })
})

/** Requests the agent tab cannot show: a sign-in page, and a form with a number field. */
const UNSHOWABLE_REQUESTS = [
  {
    name: 'a url request',
    request: {
      mode: 'url',
      sessionId: SESSION_ID,
      message: 'Sign in',
      url: 'https://example.com/sign-in',
      elicitationId: 'e1',
    },
  },
  {
    name: 'a form with a field it cannot show',
    request: {
      mode: 'form',
      sessionId: SESSION_ID,
      message: 'How many?',
      requestedSchema: { type: 'object', properties: { count: { type: 'number' } } },
    },
  },
]

describe('a questions ask nobody can answer', () => {
  it('is declined in an unattended session without being raised', async () => {
    const { service, broadcast, firstAgent } = setup()
    const run = service.runOnce({ cwd: '/w', prompt: 'ask me' })
    const agent: FakeAgent = await firstAgent
    let answered: unknown
    agent.onPrompt = async () => {
      answered = await agent.toClient.createElicitation(QUESTIONS_REQUEST)
      return { stopReason: 'end_turn' }
    }
    await run
    expect(answered).toEqual({ action: 'decline' })
    expect(broadcast).not.toHaveBeenCalledWith('agents:permission', expect.anything())
  })
})

describe('a request the agent tab cannot show', () => {
  it.each(UNSHOWABLE_REQUESTS)('declines $name without raising it', async ({ request }) => {
    const { agent, broadcast } = await started()
    const response = await agent.toClient.createElicitation(request as CreateElicitationRequest)
    expect(response).toEqual({ action: 'decline' })
    expect(broadcast).not.toHaveBeenCalledWith('agents:permission', expect.anything())
  })
})
