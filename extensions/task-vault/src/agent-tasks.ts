import { z } from 'zod'
import type { ExtensionDB } from '@terminator/extension-sdk'
import {
  indexUpdated,
  nowIso,
  parseMetaLenient,
  resolveProjectAndAreaIds,
} from './ipc/vault-shared.js'
import { TaskStatusSchema } from './schemas/vault.schema.js'
import { UNFINISHED_STATUSES } from './vault/area-archive.js'
import { startOfLocalDay, storedInstant, today } from './vault/clock.js'
import { randomUUID } from './vault/db.js'
import { rowToTask, TASK_COLS, TASK_JOINS } from './vault/mappers.js'
import { toDisplayName } from './vault/tags.js'
import { insertTask } from './vault/task-repository.js'
import { FINISHED_STATUSES, type TaskStatus } from './vault/types.js'

// What the Vault tools read and write. Text an agent gives is stored as given: reading tags from
// it would drop the `@` names and `#` references it holds.

type Row = Record<string, unknown>

const TaskText = z
  .string()
  .regex(/\S/, 'The text must not be blank')
  .describe('Stored exactly as given; @names and #numbers in it are not read as tags.')
const Name = z.string().trim().min(1)
const ProjectName = Name.describe('A project name. An unknown one is created.')
const AreaName = Name.describe('An area name. An unknown one is created.')
const ContextName = Name.describe('Where or with what it is done, such as Home or Computer.')
const DueDate = z.iso.date().describe('YYYY-MM-DD')
const Description = z.string().describe('Markdown.')

export const TaskArgs = z.object({
  taskId: z.string().min(1).describe('The id from list_vault_tasks.'),
})

export const ListArgs = z.object({
  place: z
    .enum(['inbox', 'today', 'someday', 'all'])
    .default('all')
    .describe("'today' holds unfinished tasks planned for today or an earlier day."),
  status: TaskStatusSchema.optional().describe('Only tasks with this status. Default: unfinished.'),
  closedSince: z.iso
    .date()
    .optional()
    .describe('YYYY-MM-DD. Also lists tasks done or cancelled on or after this day.'),
})

export const AddArgs = z.object({
  text: TaskText,
  place: z.enum(['inbox', 'today']).default('today'),
  dueDate: DueDate.optional(),
  project: ProjectName.optional(),
  area: AreaName.optional(),
  context: ContextName.optional(),
  description: Description.optional(),
})

export const EditArgs = TaskArgs.extend({
  text: TaskText.optional(),
  dueDate: DueDate.nullish(),
  project: ProjectName.nullish(),
  area: AreaName.nullish(),
  context: ContextName.nullish(),
  description: Description.nullish(),
  acceptanceCriteria: z.string().nullish().describe('Markdown.'),
  devHints: z.string().nullish().describe('Markdown.'),
})

export const MoveArgs = TaskArgs.extend({ to: z.enum(['inbox', 'today', 'someday']) })

const UNFINISHED = `t.status IN (${UNFINISHED_STATUSES})`
const CLOSED = `t.status IN ('done','cancelled')`
/** A later edit moves updated_at, so a done task counts from the day it was done. */
const CLOSED_SINCE = `CASE WHEN t.status='done' AND t.completed_date IS NOT NULL
  THEN t.completed_date >= ? ELSE t.updated_at >= ? END`

/** Inbox, today, someday, project or area, or the day the task is planned for. */
function placeOf(row: Row, todayDate: string): string {
  if (row.source !== 'daily') return row.source as string
  const day = row.source_ref as string
  const late = day < todayDate && !FINISHED_STATUSES.includes(row.status as TaskStatus)
  return late || day === todayDate ? 'today' : day
}

function summaryOf(row: Row) {
  const task = rowToTask(row)
  return {
    id: task.id,
    text: task.text,
    status: task.status,
    place: placeOf(row, today()),
    date: row.source === 'daily' ? (row.source_ref as string) : null,
    project: task.project ?? null,
    area: task.area ?? null,
    context: task.context ?? null,
    dueDate: task.dueDate ?? null,
    blockedReason: task.blockedReason ?? null,
  }
}

interface Condition {
  sql: string
  params: unknown[]
}

function placeCondition(place: z.infer<typeof ListArgs>['place']): Condition {
  if (place === 'all') return { sql: '1=1', params: [] }
  if (place !== 'today') return { sql: 't.source=?', params: [place] }
  return {
    sql: `t.source='daily' AND (t.source_ref=? OR (t.source_ref<? AND ${UNFINISHED}))`,
    params: [today(), today()],
  }
}

function statusCondition({ status, closedSince }: z.infer<typeof ListArgs>): Condition {
  // Later than any stored instant, so no closed task matches when no date is given.
  const since = closedSince
    ? [closedSince, storedInstant(startOfLocalDay(closedSince))]
    : ['9999', '9999']
  if (!status) {
    return { sql: `(${UNFINISHED} OR (${CLOSED} AND ${CLOSED_SINCE}))`, params: since }
  }
  if (!closedSince) return { sql: 't.status=?', params: [status] }
  return { sql: `t.status=? AND (${UNFINISHED} OR ${CLOSED_SINCE})`, params: [status, ...since] }
}

/** The top-level tasks that match. It only reads: the daily log's own load moves late tasks. */
export async function listTasks(db: ExtensionDB, args: z.infer<typeof ListArgs>) {
  const place = placeCondition(args.place)
  const status = statusCondition(args)
  const rows = await db.query<Row>(
    `SELECT ${TASK_COLS} FROM tasks t ${TASK_JOINS}
       WHERE t.parent_id IS NULL AND ${place.sql} AND ${status.sql}
       ORDER BY t.created_at`,
    [...place.params, ...status.params]
  )
  return { tasks: rows.map(summaryOf) }
}

/** The whole task. Its commands check first that it exists. */
export async function getTask(db: ExtensionDB, { taskId }: z.infer<typeof TaskArgs>) {
  const row = (await db.get<Row>(`SELECT ${TASK_COLS} FROM tasks t ${TASK_JOINS} WHERE t.id=?`, [
    taskId,
  ]))!
  const subtasks = await db.query<{ id: string; text: string; status: string }>(
    `SELECT id, text, status FROM tasks WHERE parent_id=? ORDER BY sort_order, created_at`,
    [taskId]
  )
  const meta = parseMetaLenient(row.metadata as string) as Record<string, string | undefined>
  return {
    task: {
      ...summaryOf(row),
      description: meta.description ?? '',
      acceptanceCriteria: meta.acceptance_criteria ?? '',
      devHints: meta.dev_hints ?? '',
      subtasks,
      createdAt: row.created_at as string,
      updatedAt: row.updated_at as string,
      completedDate: (row.completed_date as string | null) ?? null,
    },
  }
}

export async function addTask(db: ExtensionDB, args: z.infer<typeof AddArgs>) {
  const id = randomUUID()
  const now = nowIso()
  const day = args.place === 'today' ? today() : null
  await insertTask(db, {
    id,
    text: args.text,
    status: 'open',
    ...(await resolveProjectAndAreaIds(db, args, now)),
    context: args.context && toDisplayName(args.context),
    dueDate: args.dueDate,
    source: day ? 'daily' : 'inbox',
    sourceRef: day,
    todaySince: day,
    metadata: args.description && JSON.stringify({ description: args.description }),
    createdAt: now,
    updatedAt: now,
  })
  indexUpdated()
  return { taskId: id }
}

type Fields = Omit<z.infer<typeof EditArgs>, 'taskId'>

/** The task's metadata with the detail fields passed; null takes one out. */
async function editedMetadata(db: ExtensionDB, taskId: string, fields: Fields) {
  const row = await db.get<{ metadata: string }>(`SELECT metadata FROM tasks WHERE id=?`, [taskId])
  const details = {
    description: fields.description,
    acceptance_criteria: fields.acceptanceCriteria,
    dev_hints: fields.devHints,
  }
  const passed = Object.entries(details).filter(([, value]) => value !== undefined)
  if (passed.length === 0) return undefined
  const merged = { ...parseMetaLenient(row!.metadata), ...Object.fromEntries(passed) }
  return JSON.stringify(
    Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== null))
  )
}

/** The column values the fields amount to; an undefined one stays as it is. */
async function editedColumns(db: ExtensionDB, taskId: string, fields: Fields) {
  const refs = { project: fields.project ?? undefined, area: fields.area ?? undefined }
  const { projectId, areaId } = await resolveProjectAndAreaIds(db, refs, nowIso())
  return {
    text: fields.text,
    due_date: fields.dueDate,
    project_id: fields.project === undefined ? undefined : projectId,
    area_id: fields.area === undefined ? undefined : areaId,
    context: fields.context && toDisplayName(fields.context),
    metadata: await editedMetadata(db, taskId, fields),
  }
}

/** Changes only the fields passed, where the app's own edit replaces all of them. */
export async function editTask(db: ExtensionDB, { taskId, ...fields }: z.infer<typeof EditArgs>) {
  if (Object.values(fields).every((value) => value === undefined)) {
    throw new Error('Pass at least one field to change.')
  }
  const columns = Object.entries(await editedColumns(db, taskId, fields)).filter(
    ([, value]) => value !== undefined
  )
  await db.run(
    `UPDATE tasks SET ${columns.map(([column]) => `${column}=?`).join(', ')}, updated_at=? WHERE id=?`,
    [...columns.map(([, value]) => value), nowIso(), taskId]
  )
  // No list shows a task filed under a project or area it no longer has.
  await db.run(
    `UPDATE tasks SET source='inbox', source_ref=NULL
       WHERE id=? AND source IN ('project','area') AND project_id IS NULL AND area_id IS NULL`,
    [taskId]
  )
  indexUpdated()
  return getTask(db, { taskId })
}

/** Moves the task and its subtasks, keeping the id and status. */
export async function moveTask(db: ExtensionDB, { taskId, to }: z.infer<typeof MoveArgs>) {
  const task = await db.get<{ parent_id: string | null }>(
    `SELECT parent_id FROM tasks WHERE id=?`,
    [taskId]
  )
  if (task?.parent_id) {
    throw new Error(
      `This is a subtask, so it moves with its parent. Move ${task.parent_id} instead.`
    )
  }
  const now = nowIso()
  const day = to === 'today' ? today() : null
  const source = day ? 'daily' : to
  await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE tasks SET source=?, source_ref=?,
         today_since=CASE WHEN ? IS NULL THEN NULL ELSE COALESCE(today_since, ?) END, updated_at=?
       WHERE id=?`,
      [source, day, day, day, now, taskId]
    )
    await tx.run(
      `UPDATE tasks SET source=?, source_ref=?, today_since=NULL, updated_at=? WHERE parent_id=?`,
      [source, day, now, taskId]
    )
  })
  indexUpdated()
  return { taskId, place: to }
}
