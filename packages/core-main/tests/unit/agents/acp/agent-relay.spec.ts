import { describe, it, expect, vi } from 'vitest'
import { createAgentService } from '../../../../src/agents/acp/agent-service'
import { createAgentLog } from '../../../../src/agents/acp/agent-log'
import { makeTempDir } from '../../../../../test-support/src/temp-dir'
import { fakeConnector, SESSION_ID } from './fake-agent'

const log = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }))
vi.mock('../../../../src/logger', () => ({ makeLogger: () => log }))
vi.mock('../../../../src/agents/agent-turns', () => ({ setTurn: vi.fn(), clearTurn: vi.fn() }))
vi.mock('../../../../src/agents/ask-watcher', () => ({ raiseAsk: vi.fn(), clearAsk: vi.fn() }))

const RELAY = {
  name: 'terminator',
  command: '/Applications/Terminator',
  args: ['/data/mcp-relay.cjs', '/data/mcp.sock'],
  env: { ELECTRON_RUN_AS_NODE: '1' },
}

function setup() {
  const fakes = fakeConnector({}, { image: true, steering: true, additionalDirectories: true })
  const service = createAgentService({
    connect: fakes.connect,
    listAgents: () => [],
    defaultAgentId: () => 'claude',
    log: createAgentLog({ directory: makeTempDir('agent-relay-'), now: () => 1 }),
    scratchDirectory: makeTempDir('agent-relay-scratch-'),
    scrollbackLimit: () => 5000,
    broadcast: vi.fn(),
    recordTab: vi.fn(),
    now: () => 0,
    relayFor: async (agentId) => (agentId === 'claude' ? null : RELAY),
  })
  return { ...fakes, service }
}

interface StdioServer {
  env: Array<{ name: string; value: string }>
}

function serversOf(fakes: ReturnType<typeof setup>, agent: number, method: string) {
  const call = fakes.agents[agent].calls.find((made) => made.method === method)!
  return (call.params as { mcpServers: StdioServer[] }).mcpServers
}

const callerIdIn = (server: StdioServer) =>
  server.env.find(({ name }) => name === 'TERMINATOR_SESSION_ID')!.value

describe('the Terminator tools of an agent', () => {
  it('reach an agent that does not read them from its own settings', async () => {
    const fakes = setup()
    await fakes.service.start({ agentId: 'codex', cwd: '/work' })
    const servers = serversOf(fakes, 0, 'newSession')
    expect(servers).toEqual([
      {
        name: 'terminator',
        command: RELAY.command,
        args: RELAY.args,
        env: [
          { name: 'ELECTRON_RUN_AS_NODE', value: '1' },
          { name: 'TERMINATOR_SESSION_ID', value: callerIdIn(servers[0]) },
        ],
      },
    ])
    expect(fakes.service.sessionOfRelay(callerIdIn(servers[0]))).toBe(SESSION_ID)
  })

  it('are not sent to an agent that has them already, nor to a one-shot run', async () => {
    const fakes = setup()
    await fakes.service.start({ agentId: 'claude', cwd: '/work' })
    await fakes.service.runOnce({ agentId: 'codex', cwd: '/work', prompt: 'hi' })
    expect(serversOf(fakes, 0, 'newSession')).toEqual([])
    expect(serversOf(fakes, 1, 'newSession')).toEqual([])
  })
})

describe('the Terminator tools of an agent, later', () => {
  it('stay with a conversation reloaded with other folders', async () => {
    const fakes = setup()
    await fakes.service.start({ agentId: 'codex', cwd: '/work' })
    await fakes.service.prompt(SESSION_ID, 'hello')
    expect(await fakes.service.setFolders(SESSION_ID, ['/docs'])).toBe(true)
    const [reloaded] = serversOf(fakes, 1, 'loadSession')
    expect(fakes.service.sessionOfRelay(callerIdIn(reloaded))).toBe(SESSION_ID)
  })

  it('name no session once it has closed', async () => {
    const fakes = setup()
    await fakes.service.start({ agentId: 'codex', cwd: '/work' })
    const callerId = callerIdIn(serversOf(fakes, 0, 'newSession')[0])
    await fakes.service.close(SESSION_ID)
    expect(fakes.service.sessionOfRelay(callerId)).toBeNull()
  })
})
