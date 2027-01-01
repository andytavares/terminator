import { onTurnChange } from './agent-turns.js'

// Waiting for the turn that takes a message from another session.

/** Claude Code drops a stdio tool call that is silent for 30 minutes
 * (https://code.claude.com/docs/en/mcp), so a wait ends before that. */
const WAIT_LIMIT_MS = 25 * 60 * 1000

/** Claude Code starts the turn of a queued message right after the one before it ends. No turn
 * within this time means the message went into the turn that ended. */
const QUEUED_TURN_START_MS = 3000

/** An idle agent starts on a message in under a second. One that did not, never read it as a prompt. */
const TURN_START_MS = 10_000

export type WaitOutcome = 'ended' | 'closed' | 'not-taken' | 'still-working'

type Settle = (outcome: WaitOutcome) => void
type Stop = () => void

/** The first outcome that what `watch` starts reports, or `still-working` at the limit. Every
 * watch and timer is stopped then. */
export function firstOutcome(watch: (settle: Settle) => Stop[]): Promise<WaitOutcome> {
  return new Promise((resolve) => {
    const stops: Stop[] = []
    const settle: Settle = (outcome) => {
      for (const stop of stops.splice(0)) stop()
      resolve(outcome)
    }
    const limit = setTimeout(() => settle('still-working'), WAIT_LIMIT_MS)
    stops.push(() => clearTimeout(limit), ...watch(settle))
  })
}

/** Reports the end of the turn that takes a message written to a terminal now. `behind` says that a
 * turn runs: Claude Code either adds the message to it, or queues it for a turn of its own. */
export function watchTerminalTurn(sessionId: string, behind: boolean, ended: () => void): Stop {
  let queued = behind
  let running = behind
  let noQueuedTurn: NodeJS.Timeout | undefined
  const stopListening = onTurnChange((changedId, inTurn) => {
    if (changedId !== sessionId) return
    clearTimeout(noQueuedTurn)
    if (inTurn) {
      if (!running) queued = false
      running = true
      return
    }
    if (!running) return
    running = false
    if (queued) noQueuedTurn = setTimeout(ended, QUEUED_TURN_START_MS)
    else ended()
  })
  return () => {
    clearTimeout(noQueuedTurn)
    stopListening()
  }
}

/** Reports whether an idle session starts a turn on the message typed into it now. */
export function watchTurnStart(sessionId: string, settle: (started: boolean) => void): Stop {
  const stop = (): void => {
    clearTimeout(limit)
    stopListening()
  }
  const report = (started: boolean): void => {
    stop()
    settle(started)
  }
  const limit = setTimeout(() => report(false), TURN_START_MS)
  const stopListening = onTurnChange((changedId, inTurn) => {
    if (changedId === sessionId && inTurn) report(true)
  })
  return stop
}

/** Calls `ended` at each end of the session's turns, until stopped. */
export function watchTurnEnds(sessionId: string, ended: () => void): Stop {
  return onTurnChange((changedId, inTurn) => {
    if (changedId === sessionId && !inTurn) ended()
  })
}
