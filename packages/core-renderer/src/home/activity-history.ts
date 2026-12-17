/** How far back a task row's activity line reaches. */
export const ACTIVITY_MINUTES = 30
const MINUTE_MS = 60_000

/** Per session, the output stamps in each minute (minute number since the epoch → count).
 * The controller stamps at most once a second while output streams, so a count is seconds busy. */
const minutesBySession = new Map<string, Map<number, number>>()

export function recordActivity(sessionId: string, at: number): void {
  const minute = Math.floor(at / MINUTE_MS)
  const minutes = minutesBySession.get(sessionId) ?? new Map<number, number>()
  minutes.set(minute, (minutes.get(minute) ?? 0) + 1)
  for (const old of minutes.keys()) if (old <= minute - ACTIVITY_MINUTES) minutes.delete(old)
  minutesBySession.set(sessionId, minutes)
}

export function forgetActivity(sessionId: string): void {
  minutesBySession.delete(sessionId)
}

/** The sessions' output per minute over the window, oldest first; empty when they had none. */
export function activityLine(sessionIds: readonly string[], now: number): number[] {
  const last = Math.floor(now / MINUTE_MS)
  const line = Array.from({ length: ACTIVITY_MINUTES }, (_, index) => {
    const minute = last - ACTIVITY_MINUTES + 1 + index
    return sessionIds.reduce((sum, id) => sum + (minutesBySession.get(id)?.get(minute) ?? 0), 0)
  })
  return line.some((count) => count > 0) ? line : []
}
