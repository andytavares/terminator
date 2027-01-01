import { describe, it, expect, vi } from 'vitest'
import { createAgentService } from '../../../../src/agents/acp/agent-service'
import { createAgentLog } from '../../../../src/agents/acp/agent-log'
import { makeTempDir } from '../../../../../test-support/src/temp-dir'
import { eventually } from '../../../../../test-support/src/eventually'
import { fakeConnector } from './fake-agent'

const log = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }))
vi.mock('../../../../src/logger', () => ({ makeLogger: () => log }))
vi.mock('../../../../src/agents/agent-turns', () => ({ setTurn: vi.fn(), clearTurn: vi.fn() }))
vi.mock('../../../../src/agents/ask-watcher', () => ({ raiseAsk: vi.fn(), clearAsk: vi.fn() }))

async function started() {
  const fakes = fakeConnector()
  const service = createAgentService({
    connect: fakes.connect,
    listAgents: () => [],
    defaultAgentId: () => 'claude',
    log: createAgentLog({ directory: makeTempDir('agent-message-'), now: () => 1 }),
    scratchDirectory: makeTempDir('agent-message-scratch-'),
    scrollbackLimit: () => 5000,
    broadcast: vi.fn(),
    recordTab: vi.fn(),
    now: () => 0,
  })
  const result = await service.start({ cwd: '/work' })
  if (!result) throw new Error('the fake agent did not start')
  return { service, agent: fakes.agents[0], sessionId: result.sessionId }
}

describe('message', () => {
  it('joins a running turn, and names no end of its own', async () => {
    const { service, agent, sessionId } = await started()
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    agent.onPrompt = async () => {
      await held
      return { stopReason: 'end_turn' }
    }
    const running = service.prompt(sessionId, 'first')
    await eventually(() => expect(agent.calls.map((call) => call.method)).toContain('prompt'))
    expect(await service.message(sessionId, 'also this')).toEqual({ ended: null })
    release()
    await running
  })
})

describe('message to a session with no running turn', () => {
  it('prompts an idle session, and ends with that turn', async () => {
    const { service, agent, sessionId } = await started()
    agent.onSteer = async () => ({ outcome: 'promptRequired' })
    const delivery = await service.message(sessionId, 'make an artifact')
    await delivery?.ended
    expect(agent.calls.at(-1)).toMatchObject({
      method: 'prompt',
      params: { prompt: [{ type: 'text', text: 'make an artifact' }] },
    })
  })

  it('answers null for a session that is not live', async () => {
    const { service } = await started()
    expect(service.isLive('terminal-1')).toBe(false)
    expect(await service.message('terminal-1', 'hello')).toBeNull()
  })
})
