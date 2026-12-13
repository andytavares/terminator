import { describe, it, expect, beforeEach } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
      ticked: [],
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

const twoSteps: NewHandoff = {
  ...mergePr,
  steps: [
    mergePr.steps[0]!,
    {
      ...mergePr.steps[0]!,
      action: 'Delete the branch',
      command: 'git push -d origin feat/handoffs',
    },
  ],
}

describe('handoff store, ticked steps', () => {
  it('keeps ticked steps sorted whatever order they are ticked in', async () => {
    const { id } = await store.create(twoSteps)
    await store.setTicked(id, 1, true)
    expect((await store.setTicked(id, 0, true))?.ticked).toEqual([0, 1])
  })

  it('removes a step when it is unticked', async () => {
    const { id } = await store.create(twoSteps)
    await store.setTicked(id, 0, true)
    await store.setTicked(id, 1, true)
    expect((await store.setTicked(id, 0, false))?.ticked).toEqual([1])
  })

  it('ignores a step index the handoff does not have', async () => {
    const { id } = await store.create(twoSteps)
    await store.setTicked(id, 2, true)
    expect((await store.get(id))?.ticked).toEqual([])
  })
})

describe('handoff store, ticks and status', () => {
  it('leaves the handoff open when every step is ticked', async () => {
    const { id } = await store.create(twoSteps)
    await store.setTicked(id, 0, true)
    expect(await store.setTicked(id, 1, true)).toMatchObject({ status: 'open', ticked: [0, 1] })
  })

  it('keeps ticks when the handoff is completed and opened again', async () => {
    const { id } = await store.create(twoSteps)
    await store.setTicked(id, 1, true)
    await store.setStatus(id, 'done', 'operator')
    expect((await store.setStatus(id, 'open', null))?.ticked).toEqual([1])
  })

  it('answers null when asked to tick a step of an id it has not seen', async () => {
    expect(await store.setTicked('missing', 0, true)).toBeNull()
  })

  it('tells listeners the full list after a tick', async () => {
    const { id } = await store.create(twoSteps)
    await store.setTicked(id, 0, true)
    expect(changes.at(-1)?.map((each) => each.ticked)).toEqual([[0]])
  })
})

describe('handoff store, ticks on disk', () => {
  let folder: string

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'handoff-store-'))
    return () => rmSync(folder, { recursive: true, force: true })
  })

  it('keeps ticks after the store is closed and opened on the same database', async () => {
    const path = join(folder, 'handoffs.db')
    const first = new DatabaseSync(path)
    const before = createHandoffStore(wrapDb(first), () => clock)
    const { id } = await before.create(twoSteps)
    await before.setTicked(id, 1, true)
    first.close()
    const after = createHandoffStore(wrapDb(new DatabaseSync(path)), () => clock)
    expect((await after.get(id))?.ticked).toEqual([1])
  })
})

describe('handoff store, ticks on an old database', () => {
  let folder: string

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'handoff-store-'))
    return () => rmSync(folder, { recursive: true, force: true })
  })

  it('reads no ticks from a database made before ticks were saved', async () => {
    const path = join(folder, 'handoffs.db')
    const old = new DatabaseSync(path)
    old.exec(`CREATE TABLE handoffs (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, why TEXT NOT NULL, steps TEXT NOT NULL,
      done_when TEXT NOT NULL, after TEXT, claude_session_id TEXT, terminal_id TEXT,
      project_dir TEXT NOT NULL, workspace_name TEXT, branch TEXT, created_at TEXT NOT NULL,
      status TEXT NOT NULL, done_at TEXT, done_by TEXT)`)
    old
      .prepare(
        `INSERT INTO handoffs VALUES ('ho-old', 'Merge PR 487', 'The release waits on it', ?,
        'gh pr view 487 says MERGED', NULL, NULL, NULL, '/Users/me/repos/terminator', NULL, NULL,
        '2026-12-01T10:00:00.000Z', 'open', NULL, NULL)`
      )
      .run(JSON.stringify(mergePr.steps))
    old.close()
    const store = createHandoffStore(wrapDb(new DatabaseSync(path)), () => clock)
    expect((await store.get('ho-old'))?.ticked).toEqual([])
  })
})
