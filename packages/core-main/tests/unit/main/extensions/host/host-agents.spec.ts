import { describe, it, expect, vi, afterEach } from 'vitest'
import { MessageChannel, type MessagePort } from 'node:worker_threads'
import { z } from 'zod'
import { defineChannel, dispatchChannel } from '@terminator/extension-sdk'
import type {
  AgentPermissionAsk,
  AgentPermissionSettled,
  AgentUpdate,
  ChannelSpec,
  ExtensionAPI,
  ExtensionDB,
} from '@terminator/extension-sdk'

vi.mock('electron', () => ({ utilityProcess: {}, MessageChannelMain: class {} }))

import {
  ExtensionHostProcess,
  type SpawnedHost,
} from '../../../../../src/extensions/host/host-process'
import { HostRuntime } from '../../../../../src/extensions/host/host-runtime'
import { RpcEndpoint } from '../../../../../src/extensions/host/rpc-endpoint'
import { hostSnapshot } from '../../../../../../test-support/src/host-snapshot'
import type { BackendModule } from '../../../../../src/extensions/host/backend-loader'
import { partialFake } from '../../../../../../test-support/src/fakes'
import { workerPortLink } from '../../../../../../test-support/src/message-ports'
import { eventually } from '../../../../../../test-support/src/eventually'

const ports: MessagePort[] = []
afterEach(() => {
  for (const port of ports.splice(0)) port.close()
})

/** An extension that forwards each `api.agents` call it is given through a channel. */
const backend: BackendModule = {
  activate(api: ExtensionAPI) {
    const channel = (name: string, run: () => unknown) =>
      api.ipc.registerHandler(
        defineChannel({ channel: `demo:${name}`, schema: z.any(), invalid: {}, run })
      )
    channel('start', () => api.agents.start({ cwd: '/work' }))
    channel('prompt', () => api.agents.prompt('s1', 'hello'))
    channel('answer', () => api.agents.answer('s1', 'r1', null))
    channel('cancel', () => api.agents.cancel('s1'))
    const babysitDisposers: Array<() => void> = []
    channel('babysit', () => {
      babysitDisposers.push(
        api.agents.onBabysit((change) => api.window.broadcast('demo:babysit', change)),
        api.agents.onIdle('s1', () => api.window.broadcast('demo:idle', 's1'))
      )
      api.agents.setBabysitStatus('s1', 'Waiting on 3 checks')
    })
    channel('unbabysit', () => babysitDisposers.splice(0).forEach((dispose) => dispose()))
    channel('listen', () => {
      api.agents.onUpdate('s1', (update) => api.window.broadcast('demo:update', update))
      api.agents.onPermission('s1', (ask) => api.window.broadcast('demo:ask', ask))
      api.agents.onEnd('s1', (code) => api.window.broadcast('demo:end', code))
      api.agents.onPermissionSettled('s1', (settled) =>
        api.window.broadcast('demo:settled', settled)
      )
    })
  },
}

type Listeners = {
  update?: (update: AgentUpdate) => void
  ask?: (ask: AgentPermissionAsk) => void
  end?: (exitCode: number | null) => void
  settled?: (settled: AgentPermissionSettled) => void
  babysit?: (change: { sessionId: string; cwd: string; on: boolean }) => void
  idle?: { sessionId: string; listener: () => void }
}

/** Main's agents: calls are spies, and the listeners an extension adds are kept for the test. */
function agentsInMain(listeners: Listeners) {
  return partialFake<ExtensionAPI['agents']>({
    start: vi.fn(async () => ({ sessionId: 's1', agentId: 'claude', configOptions: [] })),
    prompt: vi.fn(async () => ({ stopReason: 'end_turn' })),
    answer: vi.fn(async () => true),
    cancel: vi.fn(),
    onUpdate: (_session: string, listener: (update: AgentUpdate) => void) => {
      listeners.update = listener
      return () => void delete listeners.update
    },
    onPermission: (_session: string, listener: (ask: AgentPermissionAsk) => void) => {
      listeners.ask = listener
      return () => void delete listeners.ask
    },
    onPermissionSettled: (
      _session: string,
      listener: (settled: AgentPermissionSettled) => void
    ) => {
      listeners.settled = listener
      return () => void delete listeners.settled
    },
    onEnd: (_session: string, listener: (exitCode: number | null) => void) => {
      listeners.end = listener
      return () => void delete listeners.end
    },
    ...babysitInMain(listeners),
  })
}

function babysitInMain(listeners: Listeners) {
  return {
    onBabysit: (listener: (change: { sessionId: string; cwd: string; on: boolean }) => void) => {
      listeners.babysit = listener
      return () => void delete listeners.babysit
    },
    onIdle: (sessionId: string, listener: () => void) => {
      listeners.idle = { sessionId, listener }
      return () => void delete listeners.idle
    },
    setBabysitStatus: vi.fn(),
  }
}

function mainApi(listeners: Listeners) {
  const channels = new Map<string, ChannelSpec>()
  const broadcast = vi.fn<ExtensionAPI['window']['broadcast']>()
  const agents = agentsInMain(listeners)
  const api = partialFake<ExtensionAPI>({
    agents,
    window: partialFake<ExtensionAPI['window']>({ broadcast }),
    ipc: partialFake<ExtensionAPI['ipc']>({
      registerHandler: (spec: ChannelSpec) => {
        channels.set(spec.channel, spec)
        return { dispose: () => void channels.delete(spec.channel) }
      },
    }),
  })
  return { api, agents, broadcast, channels }
}

function harness() {
  const listeners: Listeners = {}
  const main = mainApi(listeners)
  const process = new ExtensionHostProcess({
    spawn: (initial): SpawnedHost => {
      const { port1, port2 } = new MessageChannel()
      const endpoint = new RpcEndpoint(workerPortLink(port2, ports))
      const loader = { load: () => backend, forget: () => {} }
      new HostRuntime(endpoint, { snapshot: initial, db: {} as ExtensionDB, loader })
      return { link: workerPortLink(port1, ports), onExit: () => {}, kill: vi.fn() }
    },
    snapshot: () => hostSnapshot(),
    apiFor: (id) => (id === 'demo' ? main.api : undefined),
    onBackendsFailed: vi.fn(),
    log: () => {},
  })
  const record = { id: 'demo', entryPoint: '/demo/main.cjs', directory: '/demo' }
  return { ...main, listeners, process, record }
}

describe('api.agents in the extension host', () => {
  it('forwards calls to main and returns its answers', async () => {
    const { agents, channels, process, record } = harness()
    await process.activate(record)
    const call = (name: string) => dispatchChannel(channels.get(`demo:${name}`)!, {})

    await expect(call('start')).resolves.toMatchObject({ sessionId: 's1' })
    await expect(call('prompt')).resolves.toEqual({ stopReason: 'end_turn' })
    await expect(call('answer')).resolves.toBe(true)
    expect(agents.start).toHaveBeenCalledWith({ cwd: '/work' })
    expect(agents.answer).toHaveBeenCalledWith('s1', 'r1', null)
  })
})

describe('api.agents in the extension host — cancel and listeners', () => {
  it('forwards cancel without waiting for an answer', async () => {
    const { agents, channels, process, record } = harness()
    await process.activate(record)
    await dispatchChannel(channels.get('demo:cancel')!, {})
    await eventually(() => expect(agents.cancel).toHaveBeenCalledWith('s1'))
  })

  it('carries updates, asks and the end from main to the listeners', async () => {
    const { broadcast, channels, listeners, process, record } = harness()
    await process.activate(record)
    await dispatchChannel(channels.get('demo:listen')!, {})
    await eventually(() => expect(Object.keys(listeners)).toHaveLength(4))

    listeners.update?.({ sessionUpdate: 'plan' })
    listeners.ask?.({ requestId: 'r1' } as AgentPermissionAsk)
    listeners.end?.(2)
    listeners.settled?.({ requestId: 'r1', outcome: 'cancelled' })
    await eventually(() => {
      expect(broadcast).toHaveBeenCalledWith('demo:update', { sessionUpdate: 'plan' })
      expect(broadcast).toHaveBeenCalledWith('demo:ask', { requestId: 'r1' })
      expect(broadcast).toHaveBeenCalledWith('demo:end', 2)
      expect(broadcast).toHaveBeenCalledWith('demo:settled', {
        requestId: 'r1',
        outcome: 'cancelled',
      })
    })
  })
})

describe('api.agents in the extension host — Babysit mode', () => {
  it('carries Babysit changes and the idle signal of the session, and sends the status line', async () => {
    const { agents, broadcast, channels, listeners, process, record } = harness()
    await process.activate(record)
    await dispatchChannel(channels.get('demo:babysit')!, {})
    await eventually(() => expect(listeners.idle?.sessionId).toBe('s1'))

    listeners.babysit?.({ sessionId: 's1', cwd: '/work', on: true })
    listeners.idle?.listener()
    await eventually(() => {
      expect(broadcast).toHaveBeenCalledWith('demo:babysit', {
        sessionId: 's1',
        cwd: '/work',
        on: true,
      })
      expect(broadcast).toHaveBeenCalledWith('demo:idle', 's1')
      expect(agents.setBabysitStatus).toHaveBeenCalledWith('s1', 'Waiting on 3 checks')
    })
  })

  it('removes the listeners in main when the extension unsubscribes', async () => {
    const { channels, listeners, process, record } = harness()
    await process.activate(record)
    await dispatchChannel(channels.get('demo:babysit')!, {})
    await eventually(() => expect(listeners.babysit && listeners.idle).toBeDefined())

    await dispatchChannel(channels.get('demo:unbabysit')!, {})
    await eventually(() =>
      expect([listeners.babysit, listeners.idle]).toEqual([undefined, undefined])
    )
  })
})
