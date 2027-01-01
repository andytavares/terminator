import { describe, it, expect, vi } from 'vitest'
import { createAgentService } from '../../../../src/agents/acp/agent-service'
import { createAgentLog } from '../../../../src/agents/acp/agent-log'
import { makeTempDir } from '../../../../../test-support/src/temp-dir'
import { fakeConnector, FORK_ID, type Advertised, type FakeAgent } from './fake-agent'

const log = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }))
vi.mock('../../../../src/logger', () => ({ makeLogger: () => log }))
vi.mock('../../../../src/agents/agent-turns', () => ({ setTurn: vi.fn(), clearTurn: vi.fn() }))
vi.mock('../../../../src/agents/ask-watcher', () => ({ raiseAsk: vi.fn(), clearAsk: vi.fn() }))

const QUESTION = {
  cwd: '/repos/invoices',
  prompt: 'What is the ETA?',
  fork: 'conversation-7',
  agentMeta: { claudeCode: { options: { tools: [] } } },
}

const CAN_FORK: Advertised = { image: true, steering: true, fork: true, delete: true }

/** Asks a copy of the conversation; the copy answers "Two hours." */
async function asked(advertised: Advertised, failures: FakeAgent['failures'] = {}) {
  const fakes = fakeConnector(failures, advertised)
  fakes.onConnect = (agent) => {
    agent.onPrompt = async ({ sessionId }) => {
      await agent.toClient.sessionUpdate({
        sessionId,
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Two hours.' },
        },
      })
      return { stopReason: 'end_turn' }
    }
  }
  const service = createAgentService({
    connect: fakes.connect,
    listAgents: () => [{ id: 'claude', label: 'Claude Code' }],
    defaultAgentId: () => 'claude',
    log: createAgentLog({ directory: makeTempDir('agent-fork-'), now: () => 1 }),
    scratchDirectory: makeTempDir('agent-fork-scratch-'),
    scrollbackLimit: () => 5000,
    broadcast: vi.fn(),
    recordTab: vi.fn(),
    now: () => 0,
  })
  const result = await service.runOnce(QUESTION)
  const agent = fakes.agents[0]
  return { result, agent, methods: agent.calls.map((call) => call.method) }
}

const paramsOf = (agent: FakeAgent, method: string) =>
  agent.calls.find((call) => call.method === method)?.params

describe('runOnce with a conversation to fork', () => {
  it('copies the conversation, makes the copy live, asks it, then deletes it', async () => {
    const { result, agent, methods } = await asked(CAN_FORK)
    expect(result).toEqual({ text: 'Two hours.', stopReason: 'end_turn', sessionId: FORK_ID })
    expect(methods).toEqual([
      'initialize',
      'forkSession',
      'resumeSession',
      'prompt',
      'deleteSession',
    ])
    expect(agent.killed).toBe(true)
  })

  it('forks the named conversation in its folder, and resumes the copy with the same meta', async () => {
    const { agent } = await asked(CAN_FORK)
    const request = {
      cwd: '/repos/invoices',
      mcpServers: [],
      _meta: { claudeCode: { options: { tools: [] } } },
    }
    expect(paramsOf(agent, 'forkSession')).toMatchObject({
      ...request,
      sessionId: 'conversation-7',
    })
    expect(paramsOf(agent, 'resumeSession')).toMatchObject({ ...request, sessionId: FORK_ID })
    expect(paramsOf(agent, 'deleteSession')).toMatchObject({ sessionId: FORK_ID })
  })
})

describe('runOnce with an agent that cannot do all of it', () => {
  it('sends nothing but initialize to an agent that cannot fork', async () => {
    const { result, methods } = await asked({ image: true, steering: true })
    expect(result).toMatchObject({ error: 'AGENT_UNAVAILABLE' })
    expect(methods).toEqual(['initialize'])
  })

  it('leaves the copy when the agent cannot delete', async () => {
    const { result, methods } = await asked({ ...CAN_FORK, delete: false })
    expect(result).toMatchObject({ text: 'Two hours.' })
    expect(methods).not.toContain('deleteSession')
  })

  it('still answers when the delete is refused', async () => {
    const { result } = await asked(CAN_FORK, { deleteSession: new Error('locked') })
    expect(result).toMatchObject({ text: 'Two hours.' })
  })

  it('deletes a copy that could not be made live', async () => {
    const { result, agent } = await asked(CAN_FORK, { resumeSession: new Error('no') })
    expect(result).toMatchObject({ error: 'AGENT_UNAVAILABLE' })
    expect(paramsOf(agent, 'deleteSession')).toMatchObject({ sessionId: FORK_ID })
  })
})
