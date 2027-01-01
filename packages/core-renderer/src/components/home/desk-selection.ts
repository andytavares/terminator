import { create } from 'zustand'
import { useEffect } from 'react'
import { useWorkThreads } from './useWorkThreads'
import { latestResumableSession, type WorkThread } from '../../home/work-threads'
import { resumeSession } from '../../terminal/start-session'
import { useSessionRecordsStore } from '../../stores/session-records.store'
import { useToastStore } from '../../stores/toast.store'
import {
  filterThreads,
  taskGroups,
  visibleThreadKeys,
  type DeskGroup,
  type DeskGroupBy,
} from './desk-groups'
import { useDeskFilter } from './desk-filter'

interface DeskSelectionState {
  /** The row the keyboard is on. */
  selectedThreadKey: string | null
  /** The work thread whose drawer is open. */
  openThreadKey: string | null
  groupBy: DeskGroupBy
  /** Quick actions asked to resume; Home opens the thread holding the latest conversation. */
  resumeRequested: boolean
  /** A closed session an alert leads to; Home opens the task that holds it. */
  requestedSessionId: string | null
  /** Ids of collapsible groups the operator opened; Parked starts closed. */
  expandedGroupIds: string[]
  select: (key: string | null) => void
  openThread: (key: string) => void
  closeThread: () => void
  requestResume: () => void
  requestSession: (sessionId: string) => void
  setGroupBy: (groupBy: DeskGroupBy) => void
  toggleGroup: (id: string) => void
}

export const useDeskSelection = create<DeskSelectionState>((set) => ({
  selectedThreadKey: null,
  openThreadKey: null,
  groupBy: 'move',
  resumeRequested: false,
  requestedSessionId: null,
  expandedGroupIds: [],
  select: (key) => set({ selectedThreadKey: key }),
  openThread: (key) => set({ selectedThreadKey: key, openThreadKey: key }),
  closeThread: () => set({ openThreadKey: null }),
  requestResume: () => set({ resumeRequested: true }),
  requestSession: (sessionId) => set({ requestedSessionId: sessionId }),
  setGroupBy: (groupBy) => set({ groupBy }),
  toggleGroup: (id) =>
    set((s) => ({
      expandedGroupIds: s.expandedGroupIds.includes(id)
        ? s.expandedGroupIds.filter((open) => open !== id)
        : [...s.expandedGroupIds, id],
    })),
}))

/** The keys of the rows on Home, top to bottom, as drawn: a folded group has none. */
export function useOrderedThreadKeys(): string[] {
  const { threads } = useWorkThreads()
  const { text, taskState } = useDeskFilter()
  const groupBy = useDeskSelection((s) => s.groupBy)
  const expandedGroupIds = useDeskSelection((s) => s.expandedGroupIds)
  return visibleThreadKeys(
    taskGroups(filterThreads(threads, { text, taskState }), groupBy),
    expandedGroupIds
  )
}

/** Resumes the latest ended conversation when a "Resume a conversation" quick action asks. A closed
 * session is no longer on Home (ADR 146), so it reopens straight away rather than in a drawer. */
export function useOpenRequestedResume(): void {
  const requested = useDeskSelection((s) => s.resumeRequested)
  const { allThreads } = useWorkThreads()
  useEffect(() => {
    if (!requested) return
    // Cleared either way, so a later ended conversation never resumes without being asked.
    useDeskSelection.setState({ resumeRequested: false })
    const target = latestResumableSession(allThreads)
    if (target) void resumeSession(target)
    else useToastStore.getState().addToast({ type: 'info', message: 'No conversation to resume.' })
  }, [requested, allThreads])
}

/** Opens the task that holds the closed session an alert leads to, where it can be resumed; Home
 * stays on Today when none does. */
export function useOpenRequestedSession(): void {
  const sessionId = useDeskSelection((s) => s.requestedSessionId)
  const recordsLoaded = useSessionRecordsStore((s) => s.loaded)
  const { allThreads } = useWorkThreads()
  useEffect(() => {
    if (sessionId === null || !recordsLoaded) return
    useDeskSelection.setState({ requestedSessionId: null })
    const holder = allThreads.find((t) => t.sessions.some((s) => s.sessionId === sessionId))
    if (holder) useDeskSelection.getState().openThread(holder.key)
  }, [sessionId, recordsLoaded, allThreads])
}

/** The selected row's key, and a group's threads when they show: none while it is folded. */
export function useShownRows(group: DeskGroup): {
  selectedKey: string | null
  threads: WorkThread[]
} {
  const selectedKey = useDeskSelection((s) => s.selectedThreadKey)
  const expanded = useDeskSelection((s) => s.expandedGroupIds.includes(group.id))
  return { selectedKey, threads: group.collapsible && !expanded ? [] : group.threads }
}
