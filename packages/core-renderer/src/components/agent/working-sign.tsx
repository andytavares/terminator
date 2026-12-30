import React from 'react'
import { useNow } from '../session/useNow'
import { shortDuration } from './duration'

// Silence this long can mean a stuck agent or one long silent command; the sign says only what it saw.
const QUIET_MS = 60_000
const REFRESH_MS = 5_000

/** "quiet for 2m 0s", once a minute has passed `since` the agent last showed that it works. */
export function QuietSign({ since }: { since: number | null }): React.JSX.Element | null {
  const now = useNow(REFRESH_MS)
  const quietMs = since === null ? 0 : now - since
  if (quietMs < QUIET_MS) return null
  return <span className="agent-running__quiet">{`quiet for ${shortDuration(quietMs)}`}</span>
}

/** "waiting 3m 0s": how long an ask has waited on the person, from `since`. */
export function WaitingSign({ since }: { since: number | null }): React.JSX.Element | null {
  const now = useNow(REFRESH_MS)
  if (since === null) return null
  return (
    <span className="agent-turn__clock">{`waiting ${shortDuration(Math.max(0, now - since))}`}</span>
  )
}
