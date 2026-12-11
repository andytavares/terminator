import type { ExtensionDB } from '@terminator/extension-sdk'
import type { Environment } from '../../../core-shared/src/schemas/environment.schema.js'

// One row per worktree: the last state the Environment service recorded for it.

const SCHEMA = `CREATE TABLE IF NOT EXISTS environments (
  worktree TEXT PRIMARY KEY, id TEXT NOT NULL, backend TEXT NOT NULL, state TEXT NOT NULL,
  ip TEXT, url TEXT, ports TEXT NOT NULL, egress TEXT, blocked INTEGER NOT NULL,
  reason TEXT, started_at TEXT)`

interface Row extends Record<string, unknown> {
  worktree: string
  id: string
  backend: Environment['backend']
  state: Environment['state']
  ip: string | null
  url: string | null
  ports: string
  egress: Environment['egress']
  blocked: number
  reason: string | null
  started_at: string | null
}

const toEnvironment = (row: Row): Environment => ({
  id: row.id,
  worktree: row.worktree,
  backend: row.backend,
  state: row.state,
  ip: row.ip,
  url: row.url,
  ports: JSON.parse(row.ports) as number[],
  egress: row.egress,
  blocked: row.blocked,
  reason: row.reason,
  startedAt: row.started_at,
})

export interface EnvironmentStore {
  init(): Promise<void>
  list(): Promise<Environment[]>
  get(worktree: string): Promise<Environment | null>
  save(environment: Environment): Promise<void>
}

export function createEnvironmentStore(db: ExtensionDB): EnvironmentStore {
  // Every operation waits for the table, so none runs before startup has made it.
  let table: Promise<void> | null = null
  const init = () => (table ??= db.exec(SCHEMA))
  return {
    init,
    async list() {
      await init()
      return (await db.query<Row>('SELECT * FROM environments ORDER BY worktree')).map(
        toEnvironment
      )
    },
    async get(worktree) {
      await init()
      const [row] = await db.query<Row>('SELECT * FROM environments WHERE worktree = ?', [worktree])
      return row === undefined ? null : toEnvironment(row)
    },
    async save(e) {
      await init()
      await db.run('INSERT OR REPLACE INTO environments VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
        ...[e.worktree, e.id, e.backend, e.state, e.ip, e.url, JSON.stringify(e.ports)],
        ...[e.egress, e.blocked, e.reason, e.startedAt],
      ])
    },
  }
}
