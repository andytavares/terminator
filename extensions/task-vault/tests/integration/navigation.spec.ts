import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExtensionAPI, ExtensionDB } from '@terminator/extension-sdk'
import { openInVault, popPendingNavigation } from '../../src/navigation'
import type { VaultPlace } from '../../src/vault/types'
import { partialFake } from '../../../../packages/test-support/src/fakes'
import { createVaultDb, seedArea, seedProject, seedTask } from '../support/vault-db'

let db: ExtensionDB
let calls: [string, unknown?][]
let api: ExtensionAPI

beforeEach(async () => {
  popPendingNavigation()
  db = await createVaultDb()
  calls = []
  api = partialFake<ExtensionAPI>({
    db,
    window: partialFake<ExtensionAPI['window']>({
      raise: vi.fn(() => void calls.push(['raise'])),
      focusSelf: vi.fn(() => void calls.push(['focusSelf'])),
      broadcast: vi.fn((channel: string, data: unknown) => void calls.push([channel, data])),
    }),
  })
})

/** Where the vault's view is told to go for a task. */
async function placeOf(taskId: string): Promise<VaultPlace> {
  await openInVault(api, { taskId })
  return calls.at(-1)![1] as VaultPlace
}

describe('opening the vault', () => {
  it('raises the window and opens the tab before it says where to go', async () => {
    await seedTask(db, { id: 't1' })
    await openInVault(api, { taskId: 't1' })
    expect(calls.map(([call]) => call)).toEqual([
      'raise',
      'focusSelf',
      'extension:activate-global-tab',
      'task-vault:navigate',
    ])
    expect(calls[2][1]).toBe('terminator.task-vault')
  })

  it('just opens when asked for nowhere in particular', async () => {
    await openInVault(api)
    expect(calls.map(([call]) => call)).not.toContain('task-vault:navigate')
    expect(popPendingNavigation()).toBeNull()
  })
})

describe('where a task is now', () => {
  it('opens the inbox for an inbox task', async () => {
    await seedTask(db, { id: 't1', text: 'Renew the certificate' })
    expect(await placeOf('t1')).toMatchObject({
      view: 'inbox',
      task: { id: 't1', text: 'Renew the certificate' },
    })
  })

  it.each(['open', 'done', 'cancelled'])('opens its day for a daily task that is %s', async (s) => {
    await seedTask(db, { id: 't1', status: s, source: 'daily', sourceRef: '2026-05-21' })
    expect(await placeOf('t1')).toMatchObject({
      view: 'daily',
      date: '2026-05-21',
      task: { id: 't1' },
    })
  })

  it("opens today, where the backlog is, for a someday task, not a stale source_ref's day", async () => {
    await seedTask(db, { id: 't1', source: 'someday', sourceRef: 'someday' })
    const place = await placeOf('t1')
    expect(place).toMatchObject({ view: 'daily', task: { id: 't1' } })
    expect(place.date).toBeUndefined()
  })
})

describe('a task in a project, an area or the archive', () => {
  it('opens the project or area, by the name it has now', async () => {
    await seedProject(db, 'p1', 'Signing')
    await seedArea(db, 'a1', 'Work')
    await seedTask(db, { id: 'p', source: 'project', sourceRef: 'Old name', projectId: 'p1' })
    await seedTask(db, { id: 'a', source: 'area', sourceRef: 'Old name', areaId: 'a1' })
    expect(await placeOf('p')).toMatchObject({ view: 'projects', project: 'Signing' })
    expect(await placeOf('a')).toMatchObject({ view: 'areas', area: 'Work' })
  })

  it('opens the archive for a finished task that was on no day', async () => {
    await seedTask(db, { id: 't1', status: 'done' })
    expect(await placeOf('t1')).toMatchObject({ view: 'archive', task: { id: 't1' } })
  })
})

describe('a task that is shown through another', () => {
  it('opens the task a subtask belongs to, with its subtasks', async () => {
    await seedTask(db, { id: 'parent', source: 'daily', sourceRef: '2026-05-21' })
    await seedTask(db, { id: 'sub', parentId: 'parent' })
    expect(await placeOf('sub')).toMatchObject({
      date: '2026-05-21',
      task: { id: 'parent', subtasks: [{ id: 'sub' }] },
    })
  })

  it('opens the day a migrated task moved to', async () => {
    await seedTask(db, { id: 'new', source: 'daily', sourceRef: '2026-05-25' })
    await seedTask(db, {
      id: 'old',
      status: 'migrated',
      source: 'daily',
      sourceRef: '2026-05-21',
      metadata: JSON.stringify({ migration_twin_id: 'new' }),
    })
    expect(await placeOf('old')).toMatchObject({ date: '2026-05-25', task: { id: 'new' } })
  })

  it('opens today, on nothing, for a deleted task', async () => {
    expect(await placeOf('gone')).toEqual({ view: 'daily' })
  })
})

describe('other targets', () => {
  it('keeps the day the calendar asked for, with the task as it was there', async () => {
    await seedTask(db, { id: 'new', source: 'daily', sourceRef: '2026-05-25' })
    await seedTask(db, {
      id: 'old',
      status: 'migrated',
      metadata: JSON.stringify({ migration_twin_id: 'new' }),
    })
    await openInVault(api, { date: '2026-05-21', taskId: 'old' })
    expect(popPendingNavigation()).toMatchObject({
      view: 'daily',
      date: '2026-05-21',
      task: { id: 'old' },
    })
  })

  it('opens an area, or the archive once it is archived', async () => {
    await seedArea(db, 'a1', 'Work')
    await seedArea(db, 'a2', { name: 'Home', status: 'archived' })
    await openInVault(api, { area: 'Work' })
    expect(popPendingNavigation()).toEqual({ view: 'areas', area: 'Work' })
    await openInVault(api, { area: 'Home' })
    expect(popPendingNavigation()).toEqual({ view: 'archive', archiveTab: 'areas' })
  })

  it('opens an archived project in the archive', async () => {
    await seedProject(db, 'p1', { name: 'Signing', status: 'archived' })
    await openInVault(api, { project: 'Signing' })
    expect(popPendingNavigation()).toEqual({ view: 'archive', archiveTab: 'projects' })
  })
})

describe('a view that did not exist to hear it', () => {
  it('holds the newest destination, and hands it over once', async () => {
    await seedTask(db, { id: 't1' })
    await seedTask(db, { id: 't2' })
    await openInVault(api, { taskId: 't1' })
    await openInVault(api, { taskId: 't2' })
    expect(popPendingNavigation()).toMatchObject({ task: { id: 't2' } })
    expect(popPendingNavigation()).toBeNull()
  })
})
