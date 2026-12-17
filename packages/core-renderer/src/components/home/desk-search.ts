import { matchesText } from './desk-filter'
import type { WorkThread } from '../../home/work-threads'
import type { IssueSummary } from '../../../../core-shared/src/types/index'

export type SearchHit =
  | { kind: 'thread'; key: string; label: string; detail: string }
  | { kind: 'ticket'; issue: IssueSummary; label: string; detail: string }

export interface WorkToSearch {
  threads: readonly WorkThread[]
  tickets: readonly IssueSummary[]
}

const threadHit = (t: WorkThread): SearchHit => ({
  kind: 'thread',
  key: t.key,
  label: t.title,
  detail: [t.ticketKey, t.lanes[0]?.repoName].filter(Boolean).join(' · '),
})

const ticketHit = (issue: IssueSummary): SearchHit => ({
  kind: 'ticket',
  issue,
  label: issue.title,
  detail: issue.key,
})

/** True when the text matches the thread's title, ticket, repos or branches. */
export function threadMatches(t: WorkThread, text: string): boolean {
  return matchesText(
    [t.title, t.ticketKey, ...t.lanes.flatMap((l) => [l.repoName, l.branch])],
    text
  )
}

/** Every thread, then your tickets that no thread has yet. */
export function workHits({ threads, tickets }: WorkToSearch): SearchHit[] {
  const threadTickets = new Set(threads.map((t) => t.ticketKey))
  return [
    ...threads.map(threadHit),
    ...tickets.filter((i) => !threadTickets.has(i.key)).map(ticketHit),
  ]
}
