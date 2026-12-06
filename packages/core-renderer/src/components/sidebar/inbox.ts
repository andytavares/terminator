import { create } from 'zustand'
import { focusFirst, type WorkThread } from '../../home/work-threads'
import { isKeptAside, isSettled, type WorkMarks } from '../../home/settle'
import { threadMatches } from '../home/desk-search'
import { threadOfAsk } from '../../home/ask-threads'
import type { DeskAsk } from '../../home/core-asks'

export interface InboxSections {
  /** Asking, pinned or not. */
  needsYou: WorkThread[]
  /** Running and not pinned. */
  running: WorkThread[]
  /** Pinned work first, then waiting and quiet. */
  other: WorkThread[]
  /** Settled by hand, snoozed, or quiet for a day; most recent activity first. */
  settled: WorkThread[]
}

export interface InboxFilter {
  text: string
  /** The repo folder to keep; null keeps every repo. */
  repoRoot: string | null
}

const isPinned = (thread: WorkThread, marks: WorkMarks): boolean =>
  marks.pinned[thread.key] !== undefined

function otherOrder(marks: WorkMarks): (a: WorkThread, b: WorkThread) => number {
  return (a, b) => Number(isPinned(b, marks)) - Number(isPinned(a, marks)) || focusFirst(a, b)
}

/** Splits the threads into Needs you, Running, Other work and the settled ones below. */
export function inboxSections(
  threads: readonly WorkThread[],
  marks: WorkMarks,
  now: number
): InboxSections {
  const active = threads.filter((t) => !isSettled(t, marks, now))
  const needsYou = active.filter((t) => t.state === 'needs-you')
  const running = active.filter((t) => t.state === 'running' && !isPinned(t, marks))
  const other = active.filter((t) => !needsYou.includes(t) && !running.includes(t))
  return {
    needsYou: needsYou.sort(focusFirst),
    running: running.sort(focusFirst),
    other: other.sort(otherOrder(marks)),
    settled: threads
      .filter((t) => isSettled(t, marks, now))
      .sort((a, b) => b.lastActivity - a.lastActivity),
  }
}

/** "2 needs you · 1 running · 1 waiting": each state's count over the unsettled work, zeros left out.
 *  Empty when only needs you has work, since the Needs you heading already counts it. */
export function countLineOf({ needsYou, running, other }: InboxSections): string {
  const active = [...needsYou, ...running, ...other]
  const counts: Array<[number, string]> = [
    [needsYou.length, 'needs you'],
    [active.filter((t) => t.state === 'running').length, 'running'],
    [active.filter((t) => t.state === 'waiting').length, 'waiting'],
  ]
  if (counts.slice(1).every(([count]) => count === 0)) return ''
  return counts
    .filter(([count]) => count > 0)
    .map(([count, word]) => `${count} ${word}`)
    .join(' · ')
}

/** "api · fix-login": where a lane works. */
export function laneLabel(lane: { repoName: string; branch: string }): string {
  return `${lane.repoName} · ${lane.branch}`
}

/** The first ask of each work item, by work item key; `asks` is already in `orderAsks` order. */
export function firstAskByThread(
  asks: readonly DeskAsk[],
  threads: readonly WorkThread[]
): Map<string, DeskAsk> {
  const byThread = new Map<string, DeskAsk>()
  for (const ask of asks) {
    const thread = threadOfAsk(ask, threads)
    if (thread && !byThread.has(thread.key)) byThread.set(thread.key, ask)
  }
  return byThread
}

/** No terminal, no stored task, and every facet a pull request. */
function isOnlyPullRequests(thread: WorkThread): boolean {
  return (
    thread.sessions.length === 0 &&
    !thread.taskId &&
    thread.facets.length > 0 &&
    thread.facets.every((facet) => facet.kind === 'pull-request')
  )
}

/** The asks the Inbox shows: an agent that only ended its turn is not asking anything, so it
 *  stays out of Needs you. Home still lists it as finished. */
export function inboxAsks(asks: readonly DeskAsk[]): DeskAsk[] {
  return asks.filter((ask) => ask.kind !== 'finished')
}

/** The work the Inbox lists, in its own state; kept-aside work is left out. Work that is only a pull
 *  request shows while an ask is open on it, as its failing check is; a pull request alone never
 *  makes work Needs you. */
export function inboxView(threads: readonly WorkThread[], asks: readonly DeskAsk[]): WorkThread[] {
  const asked = firstAskByThread(asks, threads)
  return threads.flatMap((thread) => {
    const isAsked = asked.has(thread.key)
    if (isKeptAside(thread)) return []
    if (isOnlyPullRequests(thread) && !isAsked) return []
    const state = isAsked ? 'needs-you' : thread.inboxState
    return [state === thread.state ? thread : { ...thread, state }]
  })
}

/** The threads that match the search text and sit in the chosen repo. */
export function filterInbox(threads: readonly WorkThread[], filter: InboxFilter): WorkThread[] {
  return threads.filter(
    (t) =>
      threadMatches(t, filter.text) &&
      (filter.repoRoot === null || t.lanes.some((lane) => lane.repoRoot === filter.repoRoot))
  )
}

/** The filter, with a repo that is no longer a workspace dropped, so a removed workspace cannot
 *  leave the Inbox hiding every card. */
export function withKnownRepo(filter: InboxFilter, roots: readonly string[]): InboxFilter {
  if (filter.repoRoot === null || roots.includes(filter.repoRoot)) return filter
  return { ...filter, repoRoot: null }
}

export interface HiddenAsks {
  count: number
  /** Each repo the hidden asks sit in, once. */
  repoNames: string[]
}

/** The asks that match the search text but sit outside the chosen repo. */
export function asksHiddenByRepo(threads: readonly WorkThread[], filter: InboxFilter): HiddenAsks {
  const shown = new Set(filterInbox(threads, filter))
  const hidden = threads.filter(
    (t) => t.state === 'needs-you' && !shown.has(t) && threadMatches(t, filter.text)
  )
  const repoNames = new Set(hidden.flatMap((t) => t.lanes.map((lane) => lane.repoName)))
  return { count: hidden.length, repoNames: [...repoNames] }
}

/** The Inbox's search and repo filter, kept while the sidebar shows another mode. */
export const useInboxFilter = create<{
  filter: InboxFilter
  setFilter: (filter: InboxFilter) => void
}>((set) => ({
  filter: { text: '', repoRoot: null },
  setFilter: (filter) => set({ filter }),
}))
