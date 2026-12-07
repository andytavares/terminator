import type { ExtensionAPI } from '@terminator/extension-sdk'
import type { DashboardCheck, DashboardPR } from '../schemas/pr-review.schema.js'
import {
  babysitMessage,
  babysitStatus,
  babysitVerdict,
  type BabysitFacts,
  type BabysitItem,
  type BabysitState,
  type BabysitVerdict,
} from './babysit.js'
import { pullRequestId } from './feed.js'

// Babysit mode (ADR 163): while a session's Babysit toggle is on, judge its pull request when the
// toggle turns on, when the session goes idle, when running checks may have finished, and when the
// pull request watch (ADR 142) sees an event; prompt the session with what is left.

/** How long babysit waits before it reads running checks again. @internal */
export const BABYSIT_POLL_MS = 60 * 1000

/** What babysit reads from GitHub; the GitHub handlers supply it. */
export interface BabysitReads {
  viewer(): Promise<string>
  /** The newest pull request from the branch checked out in `cwd`, else null. */
  pullRequestIn(cwd: string): Promise<BabysitFacts | null>
  /** The log of the job behind a failed check, or '' when it has none. */
  failedLog(cwd: string, check: DashboardCheck): Promise<string>
}

/** The per-pull-request state, kept next to the watch's in the `pr-watch` store. @internal */
export interface BabysitStore {
  get(key: string): Promise<BabysitState | undefined>
  set(key: string, state: BabysitState): Promise<void>
  delete(key: string): Promise<void>
}

interface BabysitDeps {
  api: ExtensionAPI
  store: BabysitStore
  reads: BabysitReads
}

/** A babysat session: its folder, its pull request once read, its poll and its listeners. */
interface Session {
  cwd: string
  startedAt: string
  prKey?: string
  timer?: ReturnType<typeof setTimeout>
  stopListening: () => void
}

interface Babysit extends BabysitDeps {
  sessions: Map<string, Session>
}

export function createBabysit(deps: BabysitDeps) {
  const babysit: Babysit = { ...deps, sessions: new Map() }
  const offBabysit = deps.api.agents.onBabysit(({ sessionId, cwd, on }) =>
    on ? turnOn(babysit, { sessionId, cwd }) : turnOff(babysit, sessionId)
  )
  return {
    /** Judges each babysat session on `pr` again; true when one exists, so the watch prompts no one. */
    handOff(pr: Pick<DashboardPR, 'repo' | 'number'>): boolean {
      const key = pullRequestId(pr)
      const babysat = [...babysit.sessions].filter(([, session]) => session.prKey === key)
      for (const [sessionId] of babysat) judgeSoon(babysit, sessionId)
      return babysat.length > 0
    },
    dispose(): void {
      offBabysit()
      for (const sessionId of [...babysit.sessions.keys()]) turnOff(babysit, sessionId)
    },
  }
}

function turnOn(babysit: Babysit, { sessionId, cwd }: { sessionId: string; cwd: string }): void {
  turnOff(babysit, sessionId)
  const { agents } = babysit.api
  const offIdle = agents.onIdle(sessionId, () => judgeSoon(babysit, sessionId))
  const offEnd = agents.onEnd(sessionId, () => turnOff(babysit, sessionId))
  const stopListening = () => {
    offIdle()
    offEnd()
  }
  babysit.sessions.set(sessionId, { cwd, startedAt: new Date().toISOString(), stopListening })
  judgeSoon(babysit, sessionId)
}

function turnOff(babysit: Babysit, sessionId: string): void {
  const session = babysit.sessions.get(sessionId)
  if (!session) return
  clearTimeout(session.timer)
  session.stopListening()
  babysit.sessions.delete(sessionId)
  babysit.api.agents.setBabysitStatus(sessionId, null)
}

function judgeSoon(babysit: Babysit, sessionId: string): void {
  void judge(babysit, sessionId).catch((error) =>
    babysit.api.log.warn(`home: babysit failed for session ${sessionId}: ${error}`)
  )
}

/** Reads the pull request, judges it, acts on the verdict and shows its status. */
async function judge(babysit: Babysit, sessionId: string): Promise<void> {
  const session = babysit.sessions.get(sessionId)
  if (!session) return
  clearTimeout(session.timer)
  const { reads } = babysit
  const [facts, me] = await Promise.all([reads.pullRequestIn(session.cwd), reads.viewer()])
  if (babysit.sessions.get(sessionId) !== session) return
  const state = facts ? await stateOf(babysit, session, facts) : freshState(session)
  const verdict = babysitVerdict({ facts, me, state })
  if (facts) await follow(babysit, { sessionId, session, facts, state, verdict })
  babysit.api.agents.setBabysitStatus(sessionId, babysitStatus(verdict))
}

const freshState = (session: Session): BabysitState => ({ startedAt: session.startedAt, rounds: 0 })

/** Where babysit keeps a pull request's state: the watch's key, prefixed, in the watch's store. */
const stateKey = (pr: BabysitFacts) => `babysit:${pullRequestId(pr)}`

/** The pull request's saved state; turning babysit on starts it again at round 0. */
async function stateOf(babysit: Babysit, session: Session, facts: BabysitFacts) {
  const saved =
    session.prKey === pullRequestId(facts) ? await babysit.store.get(stateKey(facts)) : undefined
  session.prKey = pullRequestId(facts)
  const state = saved ?? freshState(session)
  if (!saved) await babysit.store.set(stateKey(facts), state)
  return state
}

interface Round {
  sessionId: string
  session: Session
  facts: BabysitFacts
  state: BabysitState
  verdict: BabysitVerdict
}

async function follow(babysit: Babysit, round: Round): Promise<void> {
  const { sessionId, session, facts, verdict } = round
  if (verdict.kind === 'ended') return babysit.store.delete(stateKey(facts))
  if (verdict.kind === 'waiting') {
    session.timer = setTimeout(() => judgeSoon(babysit, sessionId), BABYSIT_POLL_MS)
  }
  if (verdict.kind === 'act') await act(babysit, round, verdict.items)
}

/** Sends one round to the session and counts it. */
async function act(babysit: Babysit, round: Round, items: BabysitItem[]): Promise<void> {
  const { sessionId, session, facts, state } = round
  const logs: Record<string, string> = {}
  for (const item of items) {
    if (item.kind === 'check-failed') {
      logs[item.check.name] = await babysit.reads.failedLog(session.cwd, item.check)
    }
  }
  const rounds = state.rounds + 1
  void babysit.api.agents.prompt(
    sessionId,
    babysitMessage({ number: facts.number, round: rounds, items, logs })
  )
  await babysit.store.set(stateKey(facts), { ...state, rounds })
}
