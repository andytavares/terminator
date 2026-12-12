import React from 'react'
import { LoaderCircle } from 'lucide-react'
import { useNow } from '../session/useNow'
import { shortDuration } from './duration'

// Silence this long can mean a stuck agent or one long silent command; the sign says only what it saw.
const QUIET_MS = 60_000
const REFRESH_MS = 5_000

interface WorkingSignProps {
  updatedAt: number | null
  /** An ask is open: the agent waits on a person, which is not silence. */
  asking: boolean
}

/** Turns while updates keep arriving; after a quiet minute, says how long it has been quiet. */
export function WorkingSign({ updatedAt, asking }: WorkingSignProps): React.JSX.Element {
  const now = useNow(REFRESH_MS)
  const quietMs = updatedAt === null || asking ? 0 : now - updatedAt
  if (quietMs < QUIET_MS)
    return (
      <LoaderCircle role="img" aria-label="Still working" className="tmui-spin agent-work__sign" />
    )
  return <span className="agent-work__quiet">{`quiet for ${shortDuration(quietMs)}`}</span>
}

/** "waiting 3m 0s": how long an ask has waited on the person, from `since`. */
export function WaitingSign({ since }: { since: number | null }): React.JSX.Element | null {
  const now = useNow(REFRESH_MS)
  if (since === null) return null
  return (
    <span className="agent-turn__clock">{`waiting ${shortDuration(Math.max(0, now - since))}`}</span>
  )
}
