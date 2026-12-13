import { randomUUID } from 'node:crypto'
import type { ExtensionDB } from '@terminator/extension-sdk'
import type { Handoff } from '../../../core-shared/src/schemas/handoff.schema.js'

// One row per handoff. Steps, the after list and the ticked steps are JSON text: they are only ever read whole.

const SCHEMA = `CREATE TABLE IF NOT EXISTS handoffs (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, why TEXT NOT NULL, steps TEXT NOT NULL,
  done_when TEXT NOT NULL, after TEXT, claude_session_id TEXT, terminal_id TEXT,
  project_dir TEXT NOT NULL, workspace_name TEXT, branch TEXT, created_at TEXT NOT NULL,
  status TEXT NOT NULL, done_at TEXT, done_by TEXT, ticked TEXT)`

/** Columns added after the first release: databases made before them lack them. */
const ADDED_COLUMNS = ['ticked']

const KEEP_DONE_MS = 30 * 24 * 60 * 60 * 1000

export type NewHandoff = Omit<
  Handoff,
  'id' | 'createdAt' | 'status' | 'doneAt' | 'doneBy' | 'ticked'
>

interface Row extends Record<string, unknown> {
  id: string
  title: string
  why: string
  steps: string
  done_when: string
  after: string | null
  claude_session_id: string | null
  terminal_id: string | null
  project_dir: string
  workspace_name: string | null
  branch: string | null
  created_at: string
  status: Handoff['status']
  done_at: string | null
  done_by: Handoff['doneBy']
  ticked: string | null
}

const toHandoff = (row: Row): Handoff => ({
  id: row.id,
  title: row.title,
  why: row.why,
  steps: JSON.parse(row.steps) as Handoff['steps'],
  doneWhen: row.done_when,
  ...(row.after === null ? {} : { after: JSON.parse(row.after) as string[] }),
  claudeSessionId: row.claude_session_id,
  terminalId: row.terminal_id,
  projectDir: row.project_dir,
  workspaceName: row.workspace_name,
  branch: row.branch,
  createdAt: row.created_at,
  status: row.status,
  doneAt: row.done_at,
  doneBy: row.done_by,
  ticked: row.ticked === null ? [] : (JSON.parse(row.ticked) as number[]),
})

const toValues = (h: Handoff): unknown[] => [
  ...[h.id, h.title, h.why, JSON.stringify(h.steps), h.doneWhen],
  ...[h.after === undefined ? null : JSON.stringify(h.after), h.claudeSessionId, h.terminalId],
  ...[h.projectDir, h.workspaceName, h.branch, h.createdAt, h.status, h.doneAt, h.doneBy],
  JSON.stringify(h.ticked),
]

export interface HandoffStore {
  init(): Promise<void>
  list(): Promise<Handoff[]>
  get(id: string): Promise<Handoff | null>
  create(handoff: NewHandoff): Promise<Handoff>
  /** Null when no handoff has the id. */
  setStatus(
    id: string,
    status: Handoff['status'],
    doneBy: Handoff['doneBy']
  ): Promise<Handoff | null>
  /** Ticks or unticks one step. Null when no handoff has the id; a step it lacks changes nothing. */
  setTicked(id: string, step: number, ticked: boolean): Promise<Handoff | null>
  /** Called with the full list after every create, status change and tick. */
  onChanged(listener: (handoffs: Handoff[]) => void): void
}

async function addMissingColumns(db: ExtensionDB): Promise<void> {
  await db.exec(SCHEMA)
  const have = (await db.query<{ name: string }>('PRAGMA table_info(handoffs)')).map((c) => c.name)
  for (const column of ADDED_COLUMNS)
    if (!have.includes(column)) await db.exec(`ALTER TABLE handoffs ADD COLUMN ${column} TEXT`)
}

/** The table's reads and writes, with no listeners. */
function handoffTable(db: ExtensionDB, now: () => Date) {
  // Every operation waits for the table, so none runs before startup has made it.
  let table: Promise<void> | null = null
  const init = () => (table ??= addMissingColumns(db))
  return {
    init,
    async list() {
      await init()
      const cutoff = new Date(now().getTime() - KEEP_DONE_MS).toISOString()
      await db.run("DELETE FROM handoffs WHERE status = 'done' AND done_at < ?", [cutoff])
      return (await db.query<Row>('SELECT * FROM handoffs ORDER BY created_at, id')).map(toHandoff)
    },
    async get(id: string) {
      await init()
      const [row] = await db.query<Row>('SELECT * FROM handoffs WHERE id = ?', [id])
      return row === undefined ? null : toHandoff(row)
    },
    async write(handoff: Handoff) {
      await init()
      const values = toValues(handoff)
      await db.run(`INSERT OR REPLACE INTO handoffs VALUES (${values.map(() => '?')})`, values)
    },
  }
}

/** The handoff as an agent creates it: open, with no step ticked. */
function newlyCreated(fields: NewHandoff, at: Date): Handoff {
  return {
    ...fields,
    id: randomUUID(),
    createdAt: at.toISOString(),
    status: 'open',
    doneAt: null,
    doneBy: null,
    ticked: [],
  }
}

/** The handoff with its new status: done records when and by whom, open clears both. */
function withStatus(
  handoff: Handoff,
  { status, doneBy }: Pick<Handoff, 'status' | 'doneBy'>,
  at: Date
): Handoff {
  const done = status === 'done'
  return {
    ...handoff,
    status,
    doneAt: done ? at.toISOString() : null,
    doneBy: done ? doneBy : null,
  }
}

/** The handoff with the step ticked or not, sorted; a step it lacks leaves it as it was. */
function withTick(handoff: Handoff, step: number, ticked: boolean): Handoff {
  if (step >= handoff.steps.length) return handoff
  const others = handoff.ticked.filter((each) => each !== step)
  return { ...handoff, ticked: ticked ? [...others, step].sort((a, b) => a - b) : others }
}

export function createHandoffStore(
  db: ExtensionDB,
  now: () => Date = () => new Date()
): HandoffStore {
  const table = handoffTable(db, now)
  const listeners: ((handoffs: Handoff[]) => void)[] = []
  const save = async (handoff: Handoff) => {
    await table.write(handoff)
    const handoffs = await table.list()
    for (const listener of listeners) listener(handoffs)
    return handoff
  }
  const change = async (id: string, edit: (handoff: Handoff) => Handoff) => {
    const current = await table.get(id)
    return current === null ? null : save(edit(current))
  }
  return {
    ...{ init: table.init, list: table.list, get: table.get },
    create: (fields) => save(newlyCreated(fields, now())),
    setStatus: (id, status, doneBy) =>
      change(id, (handoff) => withStatus(handoff, { status, doneBy }, now())),
    setTicked: (id, step, ticked) => change(id, (handoff) => withTick(handoff, step, ticked)),
    onChanged: (listener) => void listeners.push(listener),
  }
}
