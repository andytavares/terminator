import type { DeskAsk } from './core-asks'
import { laneKeyOf } from './task-lanes'
import { workKeyId, type WorkThread } from './work-threads'
import type { SessionFacts } from '../sidebar/session-facts'

function holdsSession(thread: WorkThread, sessionId: string): boolean {
  return thread.sessions.some((s) => s.sessionId === sessionId)
}

function holdsWork(thread: WorkThread, id: string): boolean {
  return (
    thread.key === id ||
    thread.ticketKey === id ||
    thread.lanes.some((lane) => laneKeyOf(lane.repoRoot, lane.branch) === id) ||
    thread.facets.some((facet) => workKeyId(facet.workKey) === id)
  )
}

/** The work item an ask is about, or undefined. */
export function threadOfAsk(ask: DeskAsk, threads: readonly WorkThread[]): WorkThread | undefined {
  const bySession = ask.sessionId
    ? threads.find((thread) => holdsSession(thread, ask.sessionId as string))
    : undefined
  if (bySession || !ask.workKey) return bySession
  const id = workKeyId(ask.workKey)
  return threads.find((thread) => holdsWork(thread, id))
}

/** The open session to show first: the one that most recently did something. */
export function leadSessionOf(thread: WorkThread): SessionFacts | undefined {
  return thread.sessions
    .filter((s) => !s.isClosed)
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt)[0]
}

type Lane = WorkThread['lanes'][number]

/** The lane the ask itself came from: the one holding its session, else the one its work key names. */
function laneOfAsk(thread: WorkThread, ask: DeskAsk): Lane | undefined {
  const bySession = ask.sessionId
    ? thread.lanes.find((lane) => lane.sessionIds.includes(ask.sessionId as string))
    : undefined
  if (bySession || !ask.workKey) return bySession
  const id = workKeyId(ask.workKey)
  return thread.lanes.find((lane) => laneKeyOf(lane.repoRoot, lane.branch) === id)
}

/** The lane that asks: the ask's own lane when given, else the needs-you lane, else the lead
 *  session's lane, else the first. */
export function askingLaneOf(thread: WorkThread, ask?: DeskAsk): Lane | undefined {
  const own = ask && laneOfAsk(thread, ask)
  if (own) return own
  const needsYou = thread.lanes.find((lane) => lane.state === 'needs-you')
  if (needsYou) return needsYou
  const lead = leadSessionOf(thread)
  const ofLead = lead && thread.lanes.find((lane) => lane.sessionIds.includes(lead.sessionId))
  return ofLead ?? thread.lanes[0]
}
