import { describe, it, expect, vi, beforeEach } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { wrapDb } from '../../../src/db/index'
import {
  createHandoffStore,
  type HandoffStore,
  type NewHandoff,
} from '../../../src/handoffs/handoff-store'

type Handler = (event: unknown, payload?: unknown) => unknown
const handlers = vi.hoisted(() => new Map<string, Handler>())
const sendToWindow = vi.hoisted(() => vi.fn())

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
}))
vi.mock('../../../src/safe-send', () => ({ sendToWindow }))

const call = (channel: string, payload?: unknown) => handlers.get(channel)!({}, payload)

const mergePr: NewHandoff = {
  title: 'Merge PR 487',
  why: 'The release waits on it',
  steps: [
    {
      action: 'Merge the pull request',
      where: { kind: 'mac-terminal', folder: '/Users/me/repos/terminator' },
      command: 'gh pr merge 487 --squash',
      expect: 'Merged pull request #487',
      ifNot: 'Paste the error into the agent terminal',
    },
  ],
  doneWhen: 'gh pr view 487 says MERGED',
  claudeSessionId: 'session-1',
  terminalId: 'terminal-1',
  projectDir: '/Users/me/repos/terminator',
  workspaceName: 'terminator',
  branch: 'feat/handoffs',
}

let store: HandoffStore

beforeEach(async () => {
  vi.resetModules()
  handlers.clear()
  sendToWindow.mockReset()
  store = createHandoffStore(wrapDb(new DatabaseSync(':memory:')))
  await store.init()
  const { registerHandoffHandlers } = await import('../../../src/ipc/handoffs.ipc')
  registerHandoffHandlers({ store, getWindow: () => null })
})

describe('handoff channels', () => {
  it('registers list, complete, reopen and tick, and no others', () => {
    expect([...handlers.keys()].sort()).toEqual([
      'handoffs:complete',
      'handoffs:list',
      'handoffs:reopen',
      'handoffs:tick',
    ])
  })

  it('lists every handoff in a data envelope', async () => {
    const created = await store.create(mergePr)
    expect(await call('handoffs:list')).toEqual({ data: [created] })
  })

  it('marks a handoff done by the operator', async () => {
    const { id } = await store.create(mergePr)
    const reply = (await call('handoffs:complete', { id })) as { data: unknown }
    expect(reply.data).toMatchObject({ id, status: 'done', doneBy: 'operator' })
  })

  it('opens a done handoff again', async () => {
    const { id } = await store.create(mergePr)
    await call('handoffs:complete', { id })
    const reply = (await call('handoffs:reopen', { id })) as { data: unknown }
    expect(reply.data).toMatchObject({ id, status: 'open', doneAt: null, doneBy: null })
  })

  it('ticks a step and answers the handoff with it ticked, still open', async () => {
    const { id } = await store.create(mergePr)
    const reply = (await call('handoffs:tick', { id, step: 0, ticked: true })) as { data: unknown }
    expect(reply.data).toMatchObject({ id, status: 'open', ticked: [0] })
  })
})

describe('handoff channels, refusals', () => {
  it('answers an error envelope for an id it does not have', async () => {
    expect(await call('handoffs:complete', { id: 'missing' })).toEqual({
      error: 'failed',
      message: 'No handoff has the id missing',
    })
  })

  it('answers the same error envelope when ticking a step of an id it does not have', async () => {
    expect(await call('handoffs:tick', { id: 'missing', step: 0, ticked: true })).toEqual({
      error: 'failed',
      message: 'No handoff has the id missing',
    })
  })

  it('refuses a payload with no id', async () => {
    const reply = (await call('handoffs:complete', {})) as { error?: string }
    expect(reply.error).toBeDefined()
  })
})

describe('handoffs:changed', () => {
  it('sends the full list to the window when an agent creates one', async () => {
    const created = await store.create(mergePr)
    expect(sendToWindow).toHaveBeenCalledWith(null, 'handoffs:changed', [created])
  })

  it('sends the full list to the window after the operator completes one', async () => {
    const { id } = await store.create(mergePr)
    await call('handoffs:complete', { id })
    expect(sendToWindow).toHaveBeenLastCalledWith(null, 'handoffs:changed', [
      expect.objectContaining({ id, status: 'done' }),
    ])
  })
})
