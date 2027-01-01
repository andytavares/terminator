import { MessageChannel, type MessagePort } from 'node:worker_threads'
import { queryObjects } from 'node:v8'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ExtensionAPI, ExtensionDB } from '@terminator/extension-sdk'

vi.mock('electron', () => ({ utilityProcess: {}, MessageChannelMain: class {} }))

import {
  ExtensionHostProcess,
  type SpawnedHost,
} from '../../../../../src/extensions/host/host-process'
import { HostRuntime } from '../../../../../src/extensions/host/host-runtime'
import { RpcEndpoint } from '../../../../../src/extensions/host/rpc-endpoint'
import { eventually } from '../../../../../../test-support/src/eventually'
import { partialFake } from '../../../../../../test-support/src/fakes'
import { hostSnapshot } from '../../../../../../test-support/src/host-snapshot'
import { workerPortLink } from '../../../../../../test-support/src/message-ports'

const ports: MessagePort[] = []
afterEach(() => {
  for (const port of ports.splice(0)) port.close()
})

/** What a toast's onClick holds on to, so a leaked callback shows up in memory. */
class DueTask {
  opened = 0
}

/** Runs `activate` in an extension host whose main side keeps the onClick of each toast. */
async function activateInHost(activate: (api: ExtensionAPI) => void) {
  const clicks: Array<(() => void) | undefined> = []
  const showToast: ExtensionAPI['notifications']['showToast'] = (...toast) =>
    void clicks.push(toast[3])
  const api = partialFake<ExtensionAPI>({
    notifications: partialFake<ExtensionAPI['notifications']>({ showToast }),
  })
  const host = new ExtensionHostProcess({
    spawn: (initial): SpawnedHost => {
      const { port1, port2 } = new MessageChannel()
      const loader = { load: () => ({ activate }), forget: () => {} }
      new HostRuntime(new RpcEndpoint(workerPortLink(port2, ports)), {
        snapshot: initial,
        db: {} as ExtensionDB,
        loader,
      })
      return { link: workerPortLink(port1, ports), onExit: () => {}, kill: () => {} }
    },
    snapshot: () => hostSnapshot(),
    apiFor: () => api,
    onBackendsFailed: () => {},
    log: () => {},
  })
  await host.activate({ id: 'demo', entryPoint: '/demo/main.cjs', directory: '/demo' })
  return clicks
}

describe('api.notifications.showToast in the extension host', () => {
  it('runs the onClick of a toast each time it is clicked in main', async () => {
    const onClick = vi.fn()
    const clicks = await activateInHost((api) =>
      api.notifications.showToast('info', 'Due today', 'due', onClick)
    )
    await eventually(() => expect(clicks).toHaveLength(1))
    clicks[0]!()
    clicks[0]!()
    await eventually(() => expect(onClick).toHaveBeenCalledTimes(2))
  })

  it('crosses without an onClick when the toast has none', async () => {
    const clicks = await activateInHost((api) =>
      api.notifications.showToast('info', 'Saved', 'saved')
    )
    await eventually(() => expect(clicks).toEqual([undefined]))
  })

  it('lets the onClick go once main has dropped the toast', async () => {
    const clicks = await activateInHost((api) => {
      const task = new DueTask()
      api.notifications.showToast('info', 'Due today', 'due', () => void task.opened++)
    })
    await eventually(() => expect(clicks).toHaveLength(1))
    expect(queryObjects(DueTask, { format: 'count' })).toBe(1)
    clicks.length = 0
    await eventually(() => expect(queryObjects(DueTask, { format: 'count' })).toBe(0))
  })
})
