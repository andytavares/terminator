import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommandContribution, ExtensionAPI, ExtensionDB } from '@terminator/extension-sdk'
import { registerAgentCommands } from '../../src/agent-commands'
import { bindBroadcast } from '../../src/notifications/task-scheduler'
import { today } from '../../src/vault/clock'
import { partialFake } from '../../../../packages/test-support/src/fakes'
import { restoreLocalClock, setLocalClock } from '../support/clock'
import {
  createVaultDb,
  seedArea,
  seedProject,
  seedTask,
  selectTaskRow,
  taskMetadata,
} from '../support/vault-db'

type Handler = (context: unknown, args: unknown) => Promise<unknown>

let db: ExtensionDB
let commands: Map<string, { command: CommandContribution; handler: Handler }>

beforeEach(async () => {
  db = await createVaultDb()
  commands = new Map()
  const register = (command: CommandContribution, handler: unknown) => {
    commands.set(command.id, { command, handler: handler as Handler })
    return { dispose: vi.fn() }
  }
  registerAgentCommands(
    partialFake<ExtensionAPI>({ db, commands: partialFake<ExtensionAPI['commands']>({ register }) })
  )
})

afterEach(restoreLocalClock)

/** Runs a command as the core does: its schema reads the args first. */
async function run<T>(id: string, args: unknown): Promise<T> {
  const { command, handler } = commands.get(id)!
  return (await handler(null, command.args!.parse(args))) as T
}

const add = (text: string) => run<{ taskId: string }>('task-vault:add-task', { text })
const list = (args: unknown = {}) =>
  run<{ tasks: Record<string, unknown>[] }>('task-vault:list-tasks', args)
const listedIds = async (args: unknown) => (await list(args)).tasks.map((task) => task.id).sort()
const allRows = () => db.query(`SELECT * FROM tasks ORDER BY id`)

describe('task-vault:add-task', () => {
  it("puts the task on today's log with its text unchanged, links and # included", async () => {
    const text = 'Review k-repo#113178: https://github.com/klaviyo/k-repo/pull/113178 @sam'
    const { taskId } = await add(text)
    expect(await selectTaskRow(db, taskId)).toMatchObject({
      text,
      status: 'open',
      source: 'daily',
      source_ref: today(),
      today_since: today(),
      project_id: null,
    })
  })

  it('refuses a blank text', async () => {
    await expect(add('   ')).rejects.toThrow()
  })
})

describe('task-vault:add-task with fields', () => {
  it('files the task in the inbox with the fields it is given', async () => {
    await seedProject(db, 'p1', 'iOS app')
    const { taskId } = await run<{ taskId: string }>('task-vault:add-task', {
      text: 'Renew the signing certificate',
      place: 'inbox',
      dueDate: '2027-01-04',
      project: 'iOS app',
      area: 'work',
      context: 'desk',
      description: 'It expires soon.',
    })
    const { task } = await run<{ task: unknown }>('task-vault:get-task', { taskId })
    expect(task).toMatchObject({
      place: 'inbox',
      dueDate: '2027-01-04',
      project: 'iOS app',
      area: 'Work',
      context: 'Desk',
      description: 'It expires soon.',
    })
    expect(await selectTaskRow(db, taskId)).toMatchObject({ project_id: 'p1', today_since: null })
  })
})

describe('task-vault:list-tasks', () => {
  it('lists every unfinished top-level task, wherever it is filed', async () => {
    await seedTask(db, { id: 'inbox' })
    await seedTask(db, { id: 'blocked', status: 'blocked', source: 'someday' })
    await seedTask(db, { id: 'child', parentId: 'inbox' })
    await seedTask(db, { id: 'done', status: 'done' })
    await seedTask(db, { id: 'moved', status: 'migrated' })
    const { tasks } = await list()
    expect(tasks.map((task) => task.id).sort()).toEqual(['blocked', 'inbox'])
  })

  it('adds the tasks finished or cancelled since a date', async () => {
    await seedTask(db, { id: 'old', status: 'done', updatedAt: '2026-01-08T12:00:00.000Z' })
    await seedTask(db, { id: 'done', status: 'done', updatedAt: '2026-01-10T12:00:00.000Z' })
    await seedTask(db, { id: 'off', status: 'cancelled', updatedAt: '2026-01-11T12:00:00.000Z' })
    const { tasks } = await list({ closedSince: '2026-01-10' })
    expect(tasks.map(({ id, status }) => [id, status]).sort()).toEqual([
      ['done', 'done'],
      ['off', 'cancelled'],
    ])
  })

  it("starts closedSince at local midnight, not at UTC's", async () => {
    setLocalClock('Pacific/Auckland', '2026-01-10T00:00:00.000Z')
    await seedTask(db, { id: 'before', status: 'done', updatedAt: '2026-01-09T10:59:59.999Z' })
    await seedTask(db, { id: 'morning', status: 'done', updatedAt: '2026-01-09T19:00:00.000Z' })
    const { tasks } = await list({ closedSince: '2026-01-10' })
    expect(tasks.map((task) => task.id)).toEqual(['morning'])
  })
})

describe('task-vault:list-tasks since a day', () => {
  it('leaves out a task done earlier, even when it was edited since', async () => {
    setLocalClock('UTC', '2026-01-10T12:00:00.000Z')
    await seedTask(db, { id: 't1', status: 'done', completedDate: '2026-01-02' })
    await edit({ text: 'Said better' })
    expect(await listedIds({ closedSince: '2026-01-10' })).toEqual([])
    expect(await listedIds({ closedSince: '2026-01-02' })).toEqual(['t1'])
  })
})

/** One task in each place, on 10 January, and one finished that day. */
async function seedEveryPlace() {
  setLocalClock('UTC', '2026-01-10T12:00:00.000Z')
  await seedTask(db, { id: 'inbox' })
  await seedTask(db, { id: 'someday', source: 'someday' })
  await seedTask(db, { id: 'late', source: 'daily', sourceRef: '2026-01-08' })
  await seedTask(db, { id: 'today', source: 'daily', sourceRef: '2026-01-10' })
  await seedTask(db, { id: 'later', source: 'daily', sourceRef: '2026-01-12' })
  await seedTask(db, { id: 'done', status: 'done', source: 'daily', sourceRef: '2026-01-10' })
}

describe('task-vault:list-tasks by place', () => {
  beforeEach(seedEveryPlace)

  it.each([
    ['inbox', ['inbox']],
    ['today', ['late', 'today']],
    ['someday', ['someday']],
    ['all', ['inbox', 'late', 'later', 'someday', 'today']],
  ])('lists the unfinished tasks in %s', async (place, ids) => {
    expect(await listedIds({ place })).toEqual(ids)
  })

  it('says where each task is', async () => {
    const { tasks } = await list()
    expect(Object.fromEntries(tasks.map((task) => [task.id, [task.place, task.date]]))).toEqual({
      inbox: ['inbox', null],
      someday: ['someday', null],
      late: ['today', '2026-01-08'],
      today: ['today', '2026-01-10'],
      later: ['2026-01-12', '2026-01-12'],
    })
  })

  it('lists one status, finished ones included', async () => {
    expect(await listedIds({ status: 'done', place: 'today' })).toEqual(['done'])
    expect(await listedIds({ status: 'done', closedSince: '2026-01-11' })).toEqual([])
  })

  it('changes no row, and moves no late task to today', async () => {
    const before = await allRows()
    await list({ place: 'today' })
    expect(await allRows()).toEqual(before)
  })
})

describe('task-vault:get-task', () => {
  it('answers the whole task', async () => {
    await seedTask(db, {
      id: 't1',
      status: 'blocked',
      metadata: JSON.stringify({
        description: 'Why',
        acceptance_criteria: '- [ ] Done',
        dev_hints: 'Look here',
        blocked_reason: 'waiting',
      }),
    })
    await seedTask(db, { id: 's1', parentId: 't1', status: 'done' })
    const { task } = await run<{ task: unknown }>('task-vault:get-task', { taskId: 't1' })
    expect(task).toMatchObject({
      id: 't1',
      blockedReason: 'waiting',
      description: 'Why',
      acceptanceCriteria: '- [ ] Done',
      devHints: 'Look here',
      subtasks: [{ id: 's1', text: 'Task s1', status: 'done' }],
      createdAt: '2026-01-10T09:00:00.000Z',
      completedDate: null,
    })
  })
})

const edit = (fields: object) =>
  run<Record<string, unknown>>('task-vault:edit-task', { taskId: 't1', ...fields })

/** A task with a project, an area, a due date and details. */
async function seedFiledTask() {
  await seedProject(db, 'p1', 'Signing')
  await seedArea(db, 'a1', 'Work')
  await seedTask(db, {
    id: 't1',
    projectId: 'p1',
    areaId: 'a1',
    dueDate: '2026-02-01',
    metadata: JSON.stringify({ description: 'Why', dev_hints: 'Look here', custom: 1 }),
  })
}

describe('task-vault:edit-task', () => {
  beforeEach(seedFiledTask)

  it('changes the text, as given, and keeps every other field', async () => {
    const before = await selectTaskRow(db, 't1')
    const text = 'Ask @sam about #123: https://example.com/a#b'
    await edit({ text })
    const after = await selectTaskRow(db, 't1')
    expect(after).toEqual({ ...before, text, updated_at: after!.updated_at })
  })

  it('clears a field given as null', async () => {
    await edit({ dueDate: null, project: null, description: null })
    expect(await selectTaskRow(db, 't1')).toMatchObject({
      due_date: null,
      project_id: null,
      area_id: 'a1',
    })
    expect(await taskMetadata(db, 't1')).toEqual({ dev_hints: 'Look here', custom: 1 })
  })

  it("creates an unknown project, as the app's own edit does", async () => {
    const { task } = await edit({ project: 'new-thing' })
    expect(task).toMatchObject({ project: 'New Thing', area: 'Work' })
  })

  it('refuses a call that changes nothing', async () => {
    await expect(edit({})).rejects.toThrow('Pass at least one field to change.')
  })
})

describe('task-vault:edit-task on a filed task', () => {
  beforeEach(seedFiledTask)

  it('puts a task in the inbox once it has no project or area', async () => {
    await db.run(`UPDATE tasks SET source='project' WHERE id='t1'`)
    await edit({ project: null })
    expect(await selectTaskRow(db, 't1')).toMatchObject({ source: 'project', area_id: 'a1' })
    await edit({ area: null })
    expect(await selectTaskRow(db, 't1')).toMatchObject({ source: 'inbox', source_ref: null })
  })
})

describe('task-vault:move-task', () => {
  it('moves the task and its subtasks, keeping the id and status', async () => {
    setLocalClock('UTC', '2026-01-10T12:00:00.000Z')
    await seedTask(db, { id: 't1', status: 'blocked' })
    await seedTask(db, { id: 's1', parentId: 't1' })
    expect(await run('task-vault:move-task', { taskId: 't1', to: 'today' })).toEqual({
      taskId: 't1',
      place: 'today',
    })
    const onToday = { source: 'daily', source_ref: '2026-01-10' }
    expect(await selectTaskRow(db, 't1')).toMatchObject({
      ...onToday,
      status: 'blocked',
      today_since: '2026-01-10',
    })
    expect(await selectTaskRow(db, 's1')).toMatchObject({ ...onToday, today_since: null })
  })

  it.each(['inbox', 'someday'])('takes a task off its day, to %s', async (to) => {
    const day = '2026-01-08'
    await seedTask(db, { id: 't1', source: 'daily', sourceRef: day, todaySince: day })
    await run('task-vault:move-task', { taskId: 't1', to })
    expect(await selectTaskRow(db, 't1')).toMatchObject({
      source: to,
      source_ref: null,
      today_since: null,
    })
  })
})

describe('task-vault:move-task on a subtask', () => {
  it('refuses, names the parent and changes nothing', async () => {
    await seedTask(db, { id: 't1' })
    await seedTask(db, { id: 's1', parentId: 't1' })
    const before = await allRows()
    await expect(run('task-vault:move-task', { taskId: 's1', to: 'someday' })).rejects.toThrow(
      'Move t1 instead'
    )
    expect(await allRows()).toEqual(before)
  })
})

describe('finishing, reopening and deleting', () => {
  it('completes, reopens and cancels a task', async () => {
    const { taskId } = await add('Call Sam')
    await run('task-vault:complete-task', { taskId })
    expect(await selectTaskRow(db, taskId)).toMatchObject({
      status: 'done',
      completed_date: today(),
    })
    await run('task-vault:reopen-task', { taskId })
    expect(await selectTaskRow(db, taskId)).toMatchObject({ status: 'open', completed_date: null })
    await run('task-vault:cancel-task', { taskId })
    expect(await selectTaskRow(db, taskId)).toMatchObject({ status: 'cancelled' })
  })

  it('deletes a task with its subtasks', async () => {
    await seedTask(db, { id: 't1' })
    await seedTask(db, { id: 's1', parentId: 't1' })
    await run('task-vault:delete-task', { taskId: 't1' })
    expect(await allRows()).toEqual([])
  })
})

describe('the Vault tools', () => {
  it.each([
    ['task-vault:get-task', {}],
    ['task-vault:edit-task', { text: 'x' }],
    ['task-vault:move-task', { to: 'today' }],
    ['task-vault:complete-task', {}],
    ['task-vault:reopen-task', {}],
    ['task-vault:cancel-task', {}],
    ['task-vault:delete-task', {}],
  ])('%s fails for an id that no task has', async (id, args) => {
    await expect(run(id, { taskId: 'gone', ...args })).rejects.toThrow(
      'No Vault task has the id "gone".'
    )
  })
})

describe('the tools Vault declares', () => {
  it('offers nine, two that change nothing and one that deletes', () => {
    const declared = [...commands.values()].map(({ command }) => command)
    const names = (list: CommandContribution[]) => list.map((c) => c.agentTool?.name).sort()
    expect(names(declared)).toEqual([
      'cancel_vault_task',
      'complete_vault_task',
      'create_vault_task',
      'delete_vault_task',
      'edit_vault_task',
      'get_vault_task',
      'list_vault_tasks',
      'move_vault_task',
      'reopen_vault_task',
    ])
    expect(names(declared.filter((c) => c.agentTool?.readOnly))).toEqual([
      'get_vault_task',
      'list_vault_tasks',
    ])
    expect(names(declared.filter((c) => c.destructive))).toEqual(['delete_vault_task'])
  })
})

describe('changing a task', () => {
  it.each([
    ['task-vault:edit-task', { text: 'x' }],
    ['task-vault:move-task', { to: 'today' }],
  ])('%s refreshes an open Vault view', async (id, args) => {
    const send = vi.fn()
    bindBroadcast(send)
    await seedTask(db, { id: 't1' })
    await run(id, { taskId: 't1', ...args })
    expect(send).toHaveBeenCalledWith('task-vault:push:index-updated', {})
  })
})
