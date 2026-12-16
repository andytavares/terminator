import { create } from 'zustand'
import type { DeskAsk } from '../../home/core-asks'
import type { TaskState } from '../../home/task-state'

/** What narrows the Desk: the search text, and the task state pressed on the pulse line. */
export const useDeskFilter = create<{
  text: string
  /** The task state pressed on the pulse line. */
  taskState: TaskState | null
  setText: (text: string) => void
  setTaskState: (state: TaskState | null) => void
  clear: () => void
}>((set) => ({
  text: '',
  taskState: null,
  setText: (text) => set({ text }),
  setTaskState: (taskState) => set({ taskState }),
  clear: () => set({ text: '', taskState: null }),
}))

/** Whether every word of `text` appears somewhere in `fields`, case aside. */
export function matchesText(fields: readonly (string | null | undefined)[], text: string): boolean {
  const haystack = fields.join('\n').toLowerCase()
  return text
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word))
}

export function askMatches(ask: DeskAsk, text: string): boolean {
  return matchesText([ask.title, ask.detail, ask.where, ...ask.facts], text)
}
