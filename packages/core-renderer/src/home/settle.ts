import type { TaskState } from './task-state'
import type { WorkThread } from './work-threads'

/** A thread with no activity for this long settles on its own.
 * @internal */
export const AUTO_SETTLE_AFTER_MS = 24 * 60 * 60 * 1000

/** A settled stored task with no sessions that stays quiet this long archives itself.
 * @internal */
export const AUTO_ARCHIVE_AFTER_MS = 30 * AUTO_SETTLE_AFTER_MS

/** What the operator did to each thread, by work key. */
export interface WorkMarks {
  /** When each thread was settled by hand. */
  settled: Readonly<Record<string, number>>
  /** When each thread was pinned. */
  pinned: Readonly<Record<string, number>>
  /** Until when each thread is snoozed. */
  snoozed: Readonly<Record<string, number>>
  /** When each thread was last brought back by Restore. */
  restored: Readonly<Record<string, number>>
}

/** Archived work, and tasks marked done that can still be reopened: Home's Archived tasks holds them. */
export const isKeptAside = (thread: WorkThread): boolean =>
  thread.archived || (thread.state === 'done' && thread.taskId !== null)

/** When the thread last moved: its last activity or its last Restore, whichever is later. */
const quietSince = (thread: WorkThread, marks: WorkMarks): number =>
  Math.max(thread.lastActivity, marks.restored[thread.key] ?? 0)

function quietForADay(thread: WorkThread, marks: WorkMarks, now: number): boolean {
  return thread.state !== 'needs-you' && now - quietSince(thread, marks) >= AUTO_SETTLE_AFTER_MS
}

/** Settled by hand, snoozed, or quiet for a day; never pinned or kept-aside work, nor an unanswered ask on its own. */
export function isSettled(thread: WorkThread, marks: WorkMarks, now: number): boolean {
  if (isKeptAside(thread) || marks.pinned[thread.key] !== undefined) return false
  if (marks.settled[thread.key] !== undefined) return true
  if ((marks.snoozed[thread.key] ?? 0) > now) return true
  return quietForADay(thread, marks, now)
}

/** The stored tasks to archive: settled, with no session, and quiet for 30 days. */
export function quietTaskIds(
  threads: readonly WorkThread[],
  marks: WorkMarks,
  now: number
): string[] {
  return threads.flatMap((t) =>
    t.taskId !== null &&
    t.sessions.length === 0 &&
    isSettled(t, marks, now) &&
    now - quietSince(t, marks) >= AUTO_ARCHIVE_AFTER_MS
      ? [t.taskId]
      : []
  )
}

/** The threads whose agent ended a turn or started asking since `before` was read. */
export function wokenKeys(
  before: ReadonlyMap<string, TaskState>,
  threads: readonly WorkThread[]
): string[] {
  return threads
    .filter((t) => {
      const was = before.get(t.key)
      if (was === undefined) return false
      return (
        (was === 'running' && t.state !== 'running') ||
        (was !== 'needs-you' && t.state === 'needs-you')
      )
    })
    .map((t) => t.key)
}
