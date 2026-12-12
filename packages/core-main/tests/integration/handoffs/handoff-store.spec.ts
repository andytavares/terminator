import { describe, it, expect, beforeEach } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { wrapDb } from '../../../src/db/index'
import { createHandoffStore, type NewHandoff } from '../../../src/handoffs/handoff-store'
import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'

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
  after: ['handoff-earlier'],
  claudeSessionId: 'session-1',
  terminalId: 'terminal-1',
  projectDir: '/Users/me/repos/terminator',
  workspaceName: 'terminator',
  branch: 'feat/handoffs',
}

let clock: Date
let changes: Handoff[][]
let store: ReturnType<typeof createHandoffStore>

beforeEach(async () => {
  clock = new Date('2026-12-12T10:00:00.000Z')
  changes = []
  store = createHandoffStore(wrapDb(new DatabaseSync(':memory:')), () => clock)
  store.onChanged((handoffs) => changes.push(handoffs))
  await store.init()
})

describe('handoff store', () => {
  it('returns null for an id it has not seen', async () => {
    expect(await store.get('missing')).toBeNull()
  })

  it('gives back exactly what was created, open, with its steps and after list', async () => {
    const created = await store.create(mergePr)
    expect(await store.get(created.id)).toEqual({
      ...mergePr,
      id: created.id,
      createdAt: '2026-12-12T10:00:00.000Z',
      status: 'open',
      doneAt: null,
      doneBy: null,
    })
  })

  it('keeps a handoff with no after list without one', async () => {
    const { after: _after, ...withoutAfter } = mergePr
    const created = await store.create(withoutAfter)
    expect((await store.get(created.id))?.after).toBeUndefined()
  })
})

describe('handoff store, status', () => {
  it('marks a handoff done with who did it and when, and opens it again', async () => {
    const { id } = await store.create(mergePr)
    clock = new Date('2026-12-12T11:00:00.000Z')
    expect(await store.setStatus(id, 'done', 'operator')).toMatchObject({
      status: 'done',
      doneAt: '2026-12-12T11:00:00.000Z',
      doneBy: 'operator',
    })
    expect(await store.setStatus(id, 'open', null)).toMatchObject({
      status: 'open',
      doneAt: null,
      doneBy: null,
    })
  })

  it('answers null when asked to change an id it has not seen', async () => {
    expect(await store.setStatus('missing', 'done', 'agent')).toBeNull()
  })
})

describe('handoff store, listeners and pruning', () => {
  it('tells listeners the full list after a create and after a status change', async () => {
    const { id } = await store.create(mergePr)
    await store.setStatus(id, 'done', 'agent')
    expect(changes.map((list) => list.map((each) => each.status))).toEqual([['open'], ['done']])
  })

  it('drops done handoffs finished more than 30 days ago when it lists', async () => {
    const old = await store.create(mergePr)
    const recent = await store.create({ ...mergePr, title: 'Install Xcode' })
    const stillOpen = await store.create({ ...mergePr, title: 'Rotate the token' })
    await store.setStatus(old.id, 'done', 'operator')
    clock = new Date('2026-12-20T10:00:00.000Z')
    await store.setStatus(recent.id, 'done', 'operator')
    clock = new Date('2027-01-12T10:00:01.000Z')
    expect((await store.list()).map((each) => each.id).sort()).toEqual(
      [recent.id, stillOpen.id].sort()
    )
  })
})
