import { describe, it, expect, vi } from 'vitest'
import type { PromptRequest } from '@agentclientprotocol/sdk/unstable'
import { createAgentService } from '../../../../src/agents/acp/agent-service'
import { createAgentLog } from '../../../../src/agents/acp/agent-log'
import { makeTempDir } from '../../../../../test-support/src/temp-dir'
import { eventually } from '../../../../../test-support/src/eventually'
import { fakeConnector } from './fake-agent'

const log = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }))
vi.mock('../../../../src/logger', () => ({ makeLogger: () => log }))
vi.mock('../../../../src/agents/agent-turns', () => ({ setTurn: vi.fn(), clearTurn: vi.fn() }))
vi.mock('../../../../src/agents/ask-watcher', () => ({ raiseAsk: vi.fn(), clearAsk: vi.fn() }))

const textOf = (params: PromptRequest) => (params.prompt[0] as { text: string }).text

async function started() {
  const fakes = fakeConnector()
  const broadcast = vi.fn()
  const service = createAgentService({
    connect: fakes.connect,
    listAgents: () => [{ id: 'claude', label: 'Claude Code' }],
    defaultAgentId: () => 'claude',
    log: createAgentLog({ directory: makeTempDir('agent-babysit-'), now: () => 1 }),
    scratchDirectory: makeTempDir('agent-babysit-scratch-'),
    scrollbackLimit: () => 5000,
    broadcast,
    recordTab: vi.fn(),
    now: () => 0,
  })
  const result = await service.start({ cwd: '/work' })
  if (!result) throw new Error('the fake agent did not start')
  return { service, broadcast, agent: fakes.agents[0], sessionId: result.sessionId }
}

describe('Babysit mode', () => {
  it('starts off and follows each toggle', async () => {
    const { service, sessionId } = await started()
    expect(service.babysitOf(sessionId)).toEqual({ on: false, status: null })
    service.setBabysit(sessionId, true)
    expect(service.babysitOf(sessionId).on).toBe(true)
    service.setBabysit(sessionId, false)
    expect(service.babysitOf(sessionId).on).toBe(false)
  })

  it('tells the windows and the extensions of a change, with the session folder', async () => {
    const { service, broadcast, sessionId } = await started()
    const changes: unknown[] = []
    service.onBabysit((change) => changes.push(change))
    service.setBabysit(sessionId, true)
    expect(changes).toEqual([{ sessionId, cwd: '/work', on: true }])
    expect(broadcast).toHaveBeenCalledWith('agents:babysit', {
      sessionId,
      cwd: '/work',
      on: true,
      status: null,
    })
  })
})

describe('Babysit mode listeners and status line', () => {
  it('stops telling a listener that unsubscribed', async () => {
    const { service, sessionId } = await started()
    const changes: unknown[] = []
    const unsubscribe = service.onBabysit((change) => changes.push(change))
    unsubscribe()
    service.setBabysit(sessionId, true)
    expect(changes).toEqual([])
  })

  it('keeps and broadcasts the status line, and null clears it', async () => {
    const { service, broadcast, sessionId } = await started()
    service.setBabysitStatus(sessionId, 'Waiting on 3 checks')
    expect(service.babysitOf(sessionId).status).toBe('Waiting on 3 checks')
    expect(broadcast).toHaveBeenLastCalledWith('agents:babysit', {
      sessionId,
      cwd: '/work',
      on: false,
      status: 'Waiting on 3 checks',
    })
    service.setBabysitStatus(sessionId, null)
    expect(service.babysitOf(sessionId).status).toBeNull()
  })
})

describe('the idle signal', () => {
  it('fires when a turn ends on its own with nothing queued', async () => {
    const { service, sessionId } = await started()
    const idle = vi.fn()
    service.onIdle(sessionId, idle)
    await service.prompt(sessionId, 'hello')
    expect(idle).toHaveBeenCalledTimes(1)
  })
})

describe('the idle signal with a queue', () => {
  it('waits for the queued prompt that follows the turn', async () => {
    const { service, agent, sessionId } = await started()
    const texts: string[] = []
    let releaseSecond = (): void => undefined
    agent.onPrompt = async (params) => {
      texts.push(textOf(params))
      if (texts.length === 2) await new Promise<void>((resolve) => (releaseSecond = resolve))
      return { stopReason: 'end_turn' }
    }
    const idle = vi.fn()
    service.onIdle(sessionId, idle)
    service.queueSet(sessionId, [{ text: 'first' }, { text: 'second' }])
    await eventually(() => expect(texts).toEqual(['first', 'second']))
    expect(idle).not.toHaveBeenCalled()
    releaseSecond()
    await eventually(() => expect(idle).toHaveBeenCalledTimes(1))
  })
})

describe('no idle signal', () => {
  it('does not fire when Stop cancelled the turn', async () => {
    const { service, agent, sessionId } = await started()
    agent.onPrompt = async () => ({ stopReason: 'cancelled' })
    const idle = vi.fn()
    service.onIdle(sessionId, idle)
    expect(await service.prompt(sessionId, 'hello')).toEqual({ stopReason: 'cancelled' })
    expect(idle).not.toHaveBeenCalled()
  })

  it('stops telling a listener that unsubscribed', async () => {
    const { service, sessionId } = await started()
    const idle = vi.fn()
    service.onIdle(sessionId, idle)()
    await service.prompt(sessionId, 'hello')
    expect(idle).not.toHaveBeenCalled()
  })
})
