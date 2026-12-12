import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'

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

/** The titles of the open handoffs this one comes after. */
export function unfinishedAfter(handoff: Handoff, handoffs: Handoff[]): string[] {
  const after = new Set(handoff.after ?? [])
  return handoffs.filter((h) => h.status === 'open' && after.has(h.id)).map((h) => h.title)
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
