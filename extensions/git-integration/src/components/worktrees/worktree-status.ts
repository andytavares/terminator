import type { ChipTone } from '@terminator/extension-ui'
import type { LocalInventoryRow } from '../../git/local-inventory'

export interface SessionInfo {
  sessionId: string
  projectId: string
  tabTitle: string
  type: string
}

/** An inventory row with the repository it came from and the terminal open in it. */
export interface ViewRow extends LocalInventoryRow {
  repoRoot: string
  session: SessionInfo | null
}

export interface WorktreeStatus {
  text: string
  tone: ChipTone
}

/** The tracked and untracked changes in the row's folder. */
export function changeCount(row: LocalInventoryRow): number {
  return (row.changes?.tracked ?? 0) + (row.changes?.untracked ?? 0)
}

/** Each status and the rows it names, in order: the first match is the row's status. */
const STATUS_ORDER: Array<[(row: ViewRow) => boolean, WorktreeStatus]> = [
  [(row) => row.isMain, { text: 'Main checkout', tone: 'neutral' }],
  [(row) => row.isCurrent, { text: 'Current branch', tone: 'neutral' }],
  [(row) => row.session !== null, { text: 'Terminal open', tone: 'neutral' }],
  [(row) => row.locked, { text: 'Locked', tone: 'waiting' }],
  [(row) => changeCount(row) > 0, { text: 'Uncommitted work', tone: 'waiting' }],
  [(row) => row.prunable, { text: 'Folder missing', tone: 'neutral' }],
  [(row) => row.merged, { text: 'Merged', tone: 'good' }],
  [(row) => row.upstreamGone, { text: 'Upstream gone', tone: 'neutral' }],
]

/** The row's one status chip, or null for an idle branch. */
export function worktreeStatus(row: ViewRow): WorktreeStatus | null {
  return STATUS_ORDER.find(([matches]) => matches(row))?.[1] ?? null
}
