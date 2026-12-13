import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'
import type { SessionFacts } from '../../sidebar/session-facts'

// The order to do handoffs in, across every session.

const byAge = (a: Handoff, b: Handoff): number => a.createdAt.localeCompare(b.createdAt)

/** Open handoffs, each after the open ones in its `after`, then oldest first. A cycle is broken
 * by taking the oldest handoff left. */
export function orderHandoffs(handoffs: Handoff[]): Handoff[] {
  const waiting = handoffs.filter((h) => h.status === 'open').sort(byAge)
  const openIds = new Set(waiting.map((h) => h.id))
  const placed = new Set<string>()
  const ordered: Handoff[] = []
  while (waiting.length > 0) {
    const ready = waiting.findIndex((h) =>
      (h.after ?? []).every((id) => !openIds.has(id) || placed.has(id))
    )
    const [next] = waiting.splice(Math.max(ready, 0), 1)
    ordered.push(next)
    placed.add(next.id)
  }
  return ordered
}

/** The open handoffs this one comes after. */
export function unfinishedAfter(handoff: Handoff, handoffs: Handoff[]): Handoff[] {
  const after = new Set(handoff.after ?? [])
  return handoffs.filter((h) => h.status === 'open' && after.has(h.id))
}

/** The first step the operator has not ticked, or undefined when every step is ticked. */
export function firstUntickedStep(handoff: Handoff): Handoff['steps'][number] | undefined {
  return handoff.steps.find((_, index) => !handoff.ticked.includes(index))
}

export interface SessionGroup {
  sessionKey: string
  handoffs: Handoff[]
}

/** Handoffs grouped by the session that filed them, in the order each group first appears. */
export function groupBySession(handoffs: Handoff[]): SessionGroup[] {
  const groups = new Map<string, Handoff[]>()
  for (const handoff of handoffs) {
    const key = handoff.claudeSessionId ?? handoff.terminalId ?? handoff.projectDir
    groups.set(key, [...(groups.get(key) ?? []), handoff])
  }
  return [...groups].map(([sessionKey, grouped]) => ({ sessionKey, handoffs: grouped }))
}

/** The handoffs filed from any of these sessions: from its terminal or its Claude conversation. */
export function handoffsOfSessions(handoffs: Handoff[], sessions: SessionFacts[]): Handoff[] {
  const terminalIds = new Set(sessions.map((s) => s.sessionId))
  const conversationIds = new Set(sessions.flatMap((s) => s.agent?.sessionId ?? []))
  return handoffs.filter(
    (h) =>
      (h.terminalId !== null && terminalIds.has(h.terminalId)) ||
      (h.claudeSessionId !== null && conversationIds.has(h.claudeSessionId))
  )
}
