import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommandContribution, ExtensionAPI, ExtensionDB } from '@terminator/extension-sdk'
import { registerAgentCommands } from '../../src/agent-commands'
import { today } from '../../src/vault/clock'
import { partialFake } from '../../../../packages/test-support/src/fakes'
import { restoreLocalClock, setLocalClock } from '../support/clock'
import { createVaultDb, seedTask, selectTaskRow } from '../support/vault-db'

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
  run<{ tasks: { id: string; text: string; status: string }[] }>('task-vault:list-tasks', args)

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

describe('task-vault:complete-task', () => {
  it('completes the task', async () => {
    const { taskId } = await add('Call Sam')
    await run('task-vault:complete-task', { taskId })
    expect(await selectTaskRow(db, taskId)).toMatchObject({
      status: 'done',
      completed_date: today(),
    })
  })

  it('fails for an id that no task has', async () => {
    await expect(run('task-vault:complete-task', { taskId: 'gone' })).rejects.toThrow('STALE_ID')
  })
})
