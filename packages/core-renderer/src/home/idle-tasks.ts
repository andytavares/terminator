import { create } from 'zustand'
import { readStoredJson, writeStoredJson } from './local-storage'
import { storedDismissedOf } from './stored-shapes'

/** @internal */
export const IDLE_TASKS_KEY = 'terminator.home.idle-tasks'

/** A settled stored task with no sessions that stays so this long archives itself. */
export const AUTO_ARCHIVE_AFTER_MS = 30 * 24 * 60 * 60 * 1000

type Since = Record<string, number>

interface IdleTasksState {
  /** When each idle task was first seen settled with no sessions, by task id. */
  since: Since
  /** Keeps the first-seen time of each of `ids`, starts it at `now` for a new one, and drops the rest. */
  track: (ids: readonly string[], now: number) => void
}

const sameSince = (a: Since, b: Since): boolean =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([id, at]) => b[id] === at)

export const useIdleTasks = create<IdleTasksState>((set) => ({
  since: readStoredJson<Since>(IDLE_TASKS_KEY, {}, (value) => storedDismissedOf(value)),
  track: (ids, now) =>
    set((state) => {
      const since = Object.fromEntries(ids.map((id) => [id, state.since[id] ?? now]))
      if (sameSince(since, state.since)) return state
      writeStoredJson(IDLE_TASKS_KEY, since)
      return { since }
    }),
}))

/** The tasks idle for 30 days or more. */
export const dueForArchive = (since: Since, now: number): string[] =>
  Object.entries(since)
    .filter(([, at]) => now - at >= AUTO_ARCHIVE_AFTER_MS)
    .map(([id]) => id)
