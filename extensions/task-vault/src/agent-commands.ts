import { z } from 'zod'
import type { Disposable, ExtensionAPI, ExtensionDB } from '@terminator/extension-sdk'
import { completeTask } from './ipc/vault-task-state.js'
import { indexUpdated, nowIso } from './ipc/vault-shared.js'
import { CompleteTaskRequestSchema } from './schemas/vault.schema.js'
import { startOfLocalDay, storedInstant, today } from './vault/clock.js'
import { randomUUID } from './vault/db.js'
import { insertTask } from './vault/task-repository.js'

// Commands an agent runs through the Terminator MCP server or termctl (ADR 187).

const AddArgs = z.object({ text: z.string().trim().min(1) })
const ListArgs = z.object({ closedSince: z.iso.date().optional() })

/** Adds a task to today's log. The text stays as given: reading tags from it would drop the
 * `@` names and `#` references an agent writes. */
async function addTask(db: ExtensionDB, { text }: z.infer<typeof AddArgs>) {
  const id = randomUUID()
  const now = nowIso()
  const date = today()
  await insertTask(db, {
    id,
    text,
    status: 'open',
    source: 'daily',
    sourceRef: date,
    todaySince: date,
    createdAt: now,
    updatedAt: now,
  })
  indexUpdated()
  return { taskId: id }
}

/** Every unfinished top-level task, and those finished or cancelled since `closedSince`. */
async function listTasks(db: ExtensionDB, { closedSince }: z.infer<typeof ListArgs>) {
  const tasks = await db.query<{ id: string; text: string; status: string }>(
    `SELECT id, text, status FROM tasks
       WHERE parent_id IS NULL
         AND (status IN ('open','in-progress','in-review','blocked')
              OR (status IN ('done','cancelled') AND updated_at >= ?))
       ORDER BY created_at`,
    // Later than any stored instant, so no closed task matches when no date is given.
    [closedSince ? storedInstant(startOfLocalDay(closedSince)) : '9999']
  )
  return { tasks }
}

export function registerAgentCommands(api: ExtensionAPI): Disposable[] {
  const { commands, db } = api
  return [
    commands.register(
      { id: 'task-vault:add-task', label: "Add a task to today's log", args: AddArgs },
      (_context, args) => addTask(db, args!)
    ),
    commands.register(
      { id: 'task-vault:list-tasks', label: 'List tasks', args: ListArgs },
      (_context, args) => listTasks(db, args!)
    ),
    commands.register(
      { id: 'task-vault:complete-task', label: 'Complete a task', args: CompleteTaskRequestSchema },
      (_context, args) => completeTask({ api, db }, args!)
    ),
  ]
}
