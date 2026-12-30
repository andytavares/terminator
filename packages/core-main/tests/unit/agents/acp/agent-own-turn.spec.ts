import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAgentLog } from '../../../../src/agents/acp/agent-log'
import { createAgentService } from '../../../../src/agents/acp/agent-service'
import { clearTurn, currentTurns } from '../../../../src/agents/agent-turns'
import { eventually } from '../../../../../test-support/src/eventually'
import { makeTempDir } from '../../../../../test-support/src/temp-dir'
import { fakeConnector, SESSION_ID, type FakeAgent } from './fake-agent'

// Claude can start a turn on its own, for example when a background command finishes.

vi.mock('../../../../src/logger', () => ({
  makeLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }),
}))
vi.mock('../../../../src/agents/ask-watcher', () => ({ raiseAsk: vi.fn(), clearAsk: vi.fn() }))

afterEach(() => clearTurn(SESSION_ID))

async function started() {
  const { connect, agents } = fakeConnector(
    {},
    { image: true, steering: true, additionalDirectories: true }
  )
  const service = createAgentService({
    connect,
    listAgents: () => [{ id: 'claude', label: 'Claude Code' }],
    defaultAgentId: () => 'claude',
    log: createAgentLog({ directory: makeTempDir('own-turn-'), now: () => 1 }),
    scratchDirectory: makeTempDir('own-turn-scratch-'),
    scrollbackLimit: () => 5000,
    broadcast: vi.fn(),
    recordTab: vi.fn(),
    now: () => 0,
  })
  await service.start({ cwd: '/work' })
  return { service, agents, agent: agents[0] }
}

const inTurn = (): boolean | undefined =>
  currentTurns().find((turn) => turn.sessionId === SESSION_ID)?.inTurn

const cancelsSent = (agent: { calls: Array<{ method: string }> }): number =>
  agent.calls.filter((call) => call.method === 'cancel').length

describe('a turn the agent starts on its own', () => {
  it('asks Claude to say when it starts and stops working', async () => {
    const { agent } = await started()
    expect(agent.calls.find((call) => call.method === 'newSession')?.params).toMatchObject({
      _meta: {
        claudeCode: {
          emitRawSDKMessages: [{ type: 'system', subtype: 'session_state_changed' }],
        },
      },
    })
  })

  it('marks the session in a turn until the agent is idle again', async () => {
    const { service, agent } = await started()
    await service.prompt(SESSION_ID, 'Run the build in the background')
    expect(inTurn()).toBe(false)

    await agent.toClient.turnState('running')
    await eventually(() => expect(inTurn()).toBe(true))
    await agent.toClient.turnState('idle')
    await eventually(() => expect(inTurn()).toBe(false))
  })
})

/** Makes the agent's next prompt stay open; resolves with its end once the prompt arrives. */
function openPrompt(agent: FakeAgent): Promise<() => void> {
  return new Promise((arrived) => {
    agent.onPrompt = () =>
      new Promise((end) => arrived(() => end({ stopReason: 'end_turn' as const })))
  })
}

describe('a prompt sent during a turn the agent started on its own', () => {
  it('keeps the session in a turn when the own turn ends before it', async () => {
    const { service, agent } = await started()
    await agent.toClient.turnState('running')
    await eventually(() => expect(inTurn()).toBe(true))
    const prompted = openPrompt(agent)
    const turn = service.prompt(SESSION_ID, 'And lint it')
    const endPrompt = await prompted

    // Messages are read in order, so the state has been read once the chunk after it has.
    const chunkRead = new Promise<void>((resolve) => {
      service.onUpdate(SESSION_ID, () => resolve())
    })
    await agent.toClient.turnState('idle')
    await agent.toClient.sessionUpdate({
      sessionId: SESSION_ID,
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Linting' } },
    })
    await chunkRead
    expect(inTurn()).toBe(true)

    endPrompt()
    await turn
    expect(inTurn()).toBe(false)
  })
})

describe('stopping a turn the agent started on its own', () => {
  it('sends the cancel to the agent', async () => {
    const { service, agent } = await started()
    await agent.toClient.turnState('running')
    await eventually(() => expect(inTurn()).toBe(true))
    service.cancel(SESSION_ID)
    await agent.cancelled
    expect(cancelsSent(agent)).toBe(1)
  })

  it('ends the turn when changed folders replace the agent process', async () => {
    const { service, agent } = await started()
    await service.prompt(SESSION_ID, 'Run the build in the background')
    await agent.toClient.turnState('running')
    await eventually(() => expect(inTurn()).toBe(true))
    expect(await service.setFolders(SESSION_ID, ['/docs'])).toBe(true)
    expect(inTurn()).toBe(false)
  })
})
