import { plural } from '@terminator/extension-sdk'
import type { LocalInventoryRow } from './local-inventory.js'
import type { RemoveItem } from './remove-local.js'

// The Worktrees cleanup rules (settings `worktrees.*`) as a pure plan: which rows to remove, and
// which a rule picked but the keep setting protects, each with the reason in plain words.

export type KeepMode = 'uncommitted' | 'any-local' | 'edited-tracked'

/** A merged pull request's head on GitHub: its branch and the commit it merged. */
export interface MergedHead {
  branch: string
  oid: string
}

/** Merged on GitHub, and the branch still ends at the commit that merged: a squash merge
 *  counts, but commits made after the merge, or a reused name, do not. */
function mergedOnGitHub(row: LocalInventoryRow, heads: MergedHead[]): boolean {
  return heads.some((head) => head.branch === row.branch && head.oid === row.tip)
}

export interface CleanupSettings {
  removeAfterMerge: boolean
  /** 0 turns the rule off. */
  idleDays: number
  removeUnchanged: boolean
  removeWithClosedSessions: boolean
  keep: KeepMode
}

interface PlannedRemoval extends RemoveItem {
  reason: string
}

export interface CleanupPlan {
  remove: PlannedRemoval[]
  keep: Array<{ row: LocalInventoryRow; reason: string }>
}

interface PlanInput {
  rows: LocalInventoryRow[]
  /** Head branch names of the pull requests GitHub reports merged: `git branch --merged` misses squash merges. */
  mergedHeads: MergedHead[]
  settings: CleanupSettings
  now: number
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Whether any rule is on, so a refresh knows to plan at all. */
export function anyCleanupRuleOn(settings: CleanupSettings): boolean {
  return (
    settings.removeAfterMerge ||
    settings.idleDays > 0 ||
    settings.removeUnchanged ||
    settings.removeWithClosedSessions
  )
}

/** The first rule that picks the row, as the reason shown for its removal; null when none does. */
function removalReason(row: LocalInventoryRow, input: PlanInput): string | null {
  const { settings, mergedHeads, now } = input
  if (settings.removeAfterMerge && mergedOnGitHub(row, mergedHeads))
    return 'Its pull request merged'
  if (settings.removeUnchanged && row.merged) return 'No commits beyond the default branch'
  if (settings.removeWithClosedSessions && row.project) return 'Its terminal is closed'
  return idleReason(row, settings.idleDays, now)
}

function idleReason(row: LocalInventoryRow, limitDays: number, now: number): string | null {
  const idleDays = Math.floor((now - Math.max(row.modifiedAt ?? 0, row.lastCommitAt)) / DAY_MS)
  return limitDays > 0 && idleDays >= limitDays
    ? `Idle for ${idleDays} ${plural(idleDays, 'day')}`
    : null
}

/** Why the row holds work the keep setting protects; null when removing it loses none. */
function keepReason(row: LocalInventoryRow, keep: KeepMode): string | null {
  if (row.locked) return 'Locked'
  const { tracked = 0, untracked = 0 } = row.changes ?? {}
  if (keep === 'edited-tracked')
    return tracked > 0 ? `${tracked} ${plural(tracked, 'edited tracked file')}` : null
  if (tracked + untracked > 0)
    return `${tracked + untracked} ${plural(tracked + untracked, 'uncommitted change')}`
  if (keep === 'any-local' && row.ahead > 0)
    return `${row.ahead} ${plural(row.ahead, 'unpushed commit')}`
  return null
}

/** What a rule removes of the row: its branch only when the default branch holds its commits,
 *  because removal force-deletes it and no rule asked to lose them. Null when nothing can go. */
function plannedRemoval(row: LocalInventoryRow, input: PlanInput, reason: string) {
  const branch = row.merged || mergedOnGitHub(row, input.mergedHeads) ? row.branch : null
  if (branch === null && row.worktreePath === null) return null
  return { branch, worktreePath: row.worktreePath, reason }
}

/** The rows the rules remove and the rows they keep, each with its reason. Never plans the main
 *  worktree or the current branch. */
export function planCleanup(input: PlanInput): CleanupPlan {
  const plan: CleanupPlan = { remove: [], keep: [] }
  for (const row of input.rows) {
    if (row.isMain || row.isCurrent) continue
    const reason = removalReason(row, input)
    if (reason === null) continue
    const kept = keepReason(row, input.settings.keep)
    const removal = kept === null ? plannedRemoval(row, input, reason) : null
    if (removal !== null) plan.remove.push(removal)
    else plan.keep.push({ row, reason: kept ?? 'Not merged' })
  }
  return plan
}
