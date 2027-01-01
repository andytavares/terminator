import type { ExtensionDB } from '@terminator/extension-sdk'
import { parseMetaLenient, tasksWithSubtasks } from '../ipc/vault-shared'
import { TASK_COLS, TASK_JOINS } from './mappers'
import { FINISHED_STATUSES, type IndexedTask, type TaskStatus, type VaultPlace } from './types'

type Row = Record<string, unknown>

const DAY = /^\d{4}-\d{2}-\d{2}$/

function taskRow(db: ExtensionDB, taskId: string): Promise<Row | undefined> {
  return db.get<Row>(`SELECT ${TASK_COLS} FROM tasks t ${TASK_JOINS} WHERE t.id=?`, [taskId])
}

/** The task a view shows in this one's place: a subtask's parent, or what a migrated task became. */
function shownInstead(row: Row): string | undefined {
  const twin = parseMetaLenient(row.metadata as string).migration_twin_id
  return (row.parent_id ?? twin) as string | undefined
}

/** The view that holds the row, and the day, project or area it opens there. */
function placeOfRow(row: Row): VaultPlace {
  const day = row.source === 'daily' ? String(row.source_ref) : ''
  if (DAY.test(day)) return { view: 'daily', date: day }
  if (FINISHED_STATUSES.includes(row.status as TaskStatus)) return { view: 'archive' }
  if (row.source === 'inbox') return { view: 'inbox' }
  if (row.source === 'project') return { view: 'projects', project: row.project as string }
  if (row.source === 'area') return { view: 'areas', area: row.area as string }
  return { view: 'daily' }
}

export async function indexedTask(db: ExtensionDB, taskId: string): Promise<IndexedTask | null> {
  const row = await taskRow(db, taskId)
  return row ? (await tasksWithSubtasks(db, [row]))[0] : null
}

/** Where a task is now. A deleted one leads to today, with nothing selected. */
export async function placeOfTask(db: ExtensionDB, taskId: string): Promise<VaultPlace> {
  const row = await taskRow(db, taskId)
  if (!row) return { view: 'daily' }
  const instead = shownInstead(row)
  if (instead) return placeOfTask(db, instead)
  const [task] = await tasksWithSubtasks(db, [row])
  return { ...placeOfRow(row), task }
}

/** A day of the log, with one of its tasks as it was there, migrated or not. */
export async function placeOnDay(
  db: ExtensionDB,
  date: string,
  taskId?: string
): Promise<VaultPlace> {
  const row = taskId === undefined ? undefined : await taskRow(db, taskId)
  if (!row) return { view: 'daily', date }
  const [task] = await tasksWithSubtasks(db, [row])
  return { view: 'daily', date, task }
}

async function isArchived(db: ExtensionDB, table: 'areas' | 'projects', name: string) {
  const row = await db.get<{ status: string }>(`SELECT status FROM ${table} WHERE name=?`, [name])
  return row?.status === 'archived'
}

export async function placeOfArea(db: ExtensionDB, area: string): Promise<VaultPlace> {
  if (await isArchived(db, 'areas', area)) return { view: 'archive', archiveTab: 'areas' }
  return { view: 'areas', area }
}

export async function placeOfProject(db: ExtensionDB, project: string): Promise<VaultPlace> {
  if (await isArchived(db, 'projects', project)) return { view: 'archive', archiveTab: 'projects' }
  return { view: 'projects', project }
}
