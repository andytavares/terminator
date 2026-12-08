import { describe, it, expect, vi } from 'vitest'

vi.mock('electron-store', () => ({
  default: class {
    store = {}
    get() {
      return undefined
    }
    set() {}
    delete() {}
  },
}))

import { activateCapturingChannels } from './support/activate'
import { gitAPI } from '../../src/api/git'
import { githubAPI } from '../../src/api/github'
import { mergeFlowAPI } from '../../src/api/merge-flow'
import { notificationsAPI } from '../../src/api/notifications'
import { reviewAgentAPI } from '../../src/api/review-agent'

type BridgeModule = Record<string, (...args: unknown[]) => unknown>

/** Calls every function of the renderer API modules once; returns each channel they invoked. */
function channelsInvokedBy(modules: object[]): string[] {
  const invoke = vi.fn((_channel: string, _payload: unknown) => Promise.resolve({}))
  vi.stubGlobal('window', { electronAPI: { extensionBridge: { invoke, on: () => () => {} } } })
  for (const module of modules as BridgeModule[]) {
    for (const call of Object.values(module)) call({}, {}, {})
  }
  return invoke.mock.calls.map(([channel]) => channel)
}

describe('git-integration renderer API', () => {
  it('invokes only channels the extension registers', () => {
    const registered = activateCapturingChannels().channels.map(({ spec }) => spec.channel)
    const invoked = channelsInvokedBy([
      gitAPI,
      githubAPI,
      mergeFlowAPI,
      notificationsAPI,
      reviewAgentAPI,
    ])

    expect(invoked).toContain('git:commit')
    expect(invoked.filter((channel) => !registered.includes(channel))).toEqual([])
  })
})
