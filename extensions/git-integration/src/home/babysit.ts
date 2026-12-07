import type { DashboardCheck, DashboardPR } from '../schemas/pr-review.schema.js'
import { eventText, sentByTerminator, type WatchComment } from './pr-watch.js'

// The pure part of babysit mode (ADR 163): is the pull request ready to merge, what is left to do,
// and the words sent to the agent. Nothing here reads GitHub or prompts an agent.

/** A pull request gets at most this many babysit prompts. */
const BABYSIT_ROUND_LIMIT = 30

/** An unresolved review thread: where it is and its first comment. */
interface BabysitThread {
  path: string
  line: number | null
  author: string
  body: string
}

/** What babysit reads of the pull request from the branch of a session's folder. */
export interface BabysitFacts {
  repo: string
  number: number
  state: 'open' | 'merged' | 'closed'
  isDraft: boolean
  mergeStateStatus: NonNullable<DashboardPR['mergeStateStatus']>
  changesRequested: boolean
  checks: DashboardCheck[]
  /** Unresolved threads only. */
  threads: BabysitThread[]
  /** Top-level comments and review bodies, mine included. */
  comments: WatchComment[]
}

/** What babysit keeps for one pull request, in the `pr-watch` store. */
export interface BabysitState {
  /** Comments made after this time, when babysit turned on, can ask for an answer. */
  startedAt: string
  rounds: number
}

export type BabysitItem =
  | { kind: 'check-failed'; check: DashboardCheck }
  | { kind: 'thread'; thread: BabysitThread }
  | { kind: 'comment'; comment: WatchComment }
  | { kind: 'changes-requested' }
  | { kind: 'conflict' }
  | { kind: 'behind' }
  | { kind: 'draft' }

export type BabysitVerdict =
  | { kind: 'no-pr' }
  | { kind: 'ended' }
  | { kind: 'waiting'; pending: number }
  | { kind: 'act'; items: BabysitItem[] }
  | { kind: 'stopped' }
  | { kind: 'ready' }

export interface BabysitJudgement {
  facts: BabysitFacts | null
  me: string
  state: BabysitState
}

const BABYSIT_RULE =
  'Babysit mode: fix the cause of each item, push, reply to or resolve each review thread you addressed, and keep going until the pull request is green. Never merge the pull request, and never rerun a check to hide a flaky failure.'

/** Comments by someone else, made after babysit started and after my latest comment. */
function unansweredComments(
  comments: WatchComment[],
  { me, startedAt }: { me: string; startedAt: string }
) {
  const answeredAt = comments
    .filter((c) => c.author === me)
    .reduce((latest, c) => (c.createdAt > latest ? c.createdAt : latest), startedAt)
  return comments.filter((c) => c.author !== me && c.createdAt > answeredAt)
}

/** Everything that keeps the pull request from merging, in the order the prompt lists it. */
function itemsOf(facts: BabysitFacts, judgement: Omit<BabysitJudgement, 'facts'>): BabysitItem[] {
  const comments = unansweredComments(facts.comments, {
    me: judgement.me,
    startedAt: judgement.state.startedAt,
  })
  const flags: BabysitItem[] = [
    ...(facts.changesRequested ? [{ kind: 'changes-requested' as const }] : []),
    ...(facts.mergeStateStatus === 'dirty' ? [{ kind: 'conflict' as const }] : []),
    ...(facts.mergeStateStatus === 'behind' ? [{ kind: 'behind' as const }] : []),
    ...(facts.isDraft ? [{ kind: 'draft' as const }] : []),
  ]
  return [
    ...facts.checks
      .filter((c) => c.state === 'failed')
      .map((check) => ({ kind: 'check-failed' as const, check })),
    ...facts.threads.map((thread) => ({ kind: 'thread' as const, thread })),
    ...comments.map((comment) => ({ kind: 'comment' as const, comment })),
    ...flags,
  ]
}

/** Act on what is left; else wait on running checks; else ready. */
export function babysitVerdict({ facts, ...judgement }: BabysitJudgement): BabysitVerdict {
  if (!facts) return { kind: 'no-pr' }
  if (facts.state !== 'open') return { kind: 'ended' }
  const items = itemsOf(facts, judgement)
  if (items.length > 0) {
    return judgement.state.rounds >= BABYSIT_ROUND_LIMIT
      ? { kind: 'stopped' }
      : { kind: 'act', items }
  }
  const pending = facts.checks.filter((c) => c.state === 'running').length
  return pending > 0 ? { kind: 'waiting', pending } : { kind: 'ready' }
}

const STATUSES: {
  [K in BabysitVerdict['kind']]: (v: Extract<BabysitVerdict, { kind: K }>) => string | null
} = {
  'no-pr': () => 'No pull request for this branch',
  ended: () => null,
  waiting: (v) => `Waiting on ${v.pending} checks`,
  act: (v) => `Working on ${v.items.length} items`,
  stopped: () => `Stopped after ${BABYSIT_ROUND_LIMIT} rounds — needs you`,
  ready: () => 'Ready to merge',
}

/** The line under the session's Babysit toggle; null clears it. */
export function babysitStatus(verdict: BabysitVerdict): string | null {
  return (STATUSES[verdict.kind] as (v: BabysitVerdict) => string | null)(verdict)
}

export interface BabysitRound {
  number: number
  round: number
  items: BabysitItem[]
  logs: Record<string, string>
}

const where = ({ path, line }: BabysitThread) => (line === null ? path : `${path}:${line}`)

const FLAG_TEXTS = {
  'changes-requested': 'A reviewer requested changes. Address each of their points.',
  behind: 'The branch is behind its base. Update it from the base and push.',
  draft: 'The pull request is a draft. Mark it ready for review once the other items are done.',
}

function itemText(item: BabysitItem, logs: Record<string, string>): string {
  if (item.kind === 'check-failed')
    return eventText({ kind: 'check-failed', checks: [item.check], logs })
  if (item.kind === 'comment') return eventText({ kind: 'comments', comments: [item.comment] })
  if (item.kind === 'conflict') return eventText({ kind: 'conflict' })
  if (item.kind === 'thread') {
    return `Unresolved review thread on ${where(item.thread)}. ${item.thread.author} wrote:\n${item.thread.body}`
  }
  return FLAG_TEXTS[item.kind]
}

/** The prompt: the Terminator header, one paragraph per item, then the babysit rule. */
export function babysitMessage({ number, round, items, logs }: BabysitRound): string {
  const header = sentByTerminator(number, `babysit round ${round}`)
  return [header, ...items.map((item) => itemText(item, logs)), BABYSIT_RULE].join('\n\n')
}
