import type { StateTagState } from '@terminator/extension-ui'
import { plural } from '@terminator/extension-sdk'
import type { DashboardPR, ReviewQueuePR, StatusCheck } from '../schemas/pr-review.schema'
import { checkState } from './review-state'

/** Who a row waits on: a teammate asked you, your review is under way, or the agent found things. */
export type PrLane = 'people' | 'you' | 'agent'

export interface PrNote {
  text: string
  tone?: 'warning' | 'danger' | 'success'
  title?: string
}

/** What a row says about a pull request, whichever list it is in. */
export interface PrRowFacts {
  author: string
  openedAt: string
  ciStatus: DashboardPR['ciStatus']
  sessionStatus: DashboardPR['sessionStatus']
  viewedFileCount: number
  fileCount: number
  waitsOnYou: boolean
  agentFindingCount: number
  repo?: string
  state?: ReviewQueuePR['state']
  isDraft?: boolean
  conflicts?: boolean
  approvedBy?: string[]
  reviewDecision?: DashboardPR['reviewDecision']
  unresolvedThreads?: number
  commitsSinceMyReview?: number
  reviewerCount?: number
  cloned?: boolean
}

export interface PrRowText {
  lane: PrLane | null
  sub: PrNote[]
  check: { state: StateTagState; label: string }
  findings: string | null
  action: string
}

const CHECK_OF_CI: Record<PrRowFacts['ciStatus'], StatusCheck['state']> = {
  passing: 'pass',
  failing: 'fail',
  pending: 'pending',
  none: 'unknown',
}

const CHECK_LABEL: Record<PrRowFacts['ciStatus'], string> = {
  passing: 'Checks pass',
  failing: 'Checks failing',
  pending: 'Checks running',
  none: 'No checks',
}

const STATE_NOTE: Partial<Record<ReviewQueuePR['state'], string>> = {
  merged: 'Merged',
  closed: 'Closed',
}

const DECISION_NOTE: Record<DashboardPR['reviewDecision'], PrNote> = {
  'changes-requested': { text: 'changes requested', tone: 'warning' },
  approved: { text: 'approved', tone: 'success' },
  'review-required': { text: 'waiting for review' },
  none: { text: 'waiting for review' },
}

/** "139d", or "today" for a pull request opened in the last day. */
function shortAge(iso: string): string {
  const days = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000))
  if (days === 0) return 'today'
  return `${days}d`
}

function hasSession(facts: PrRowFacts): boolean {
  return facts.sessionStatus !== 'not-started'
}

function prLaneOf(facts: PrRowFacts): PrLane | null {
  if (facts.waitsOnYou) return 'people'
  if (hasSession(facts)) return 'you'
  if (facts.agentFindingCount > 0) return 'agent'
  return null
}

function actionOf(facts: PrRowFacts): string {
  if (hasSession(facts)) return 'Continue review'
  if (facts.waitsOnYou) return 'Start review'
  return 'Open'
}

/** Merged, closed, draft and conflicts: what a reader must know before the author. */
function leadNotes(facts: PrRowFacts): (PrNote | false | undefined)[] {
  const stateText = facts.state && STATE_NOTE[facts.state]
  return [
    !!stateText && { text: stateText },
    facts.isDraft && { text: 'Draft' },
    facts.conflicts && {
      text: 'Conflicts',
      tone: 'warning',
      title: 'This PR has merge conflicts',
    },
  ]
}

function approvalNote(approvedBy: string[] = []): PrNote | false {
  if (approvedBy.length === 0) return false
  return { text: `${approvedBy.length} approved`, title: `Approved by: ${approvedBy.join(', ')}` }
}

function threadsNote(facts: PrRowFacts): PrNote | false {
  if (facts.reviewDecision !== 'changes-requested') return false
  const count = facts.unresolvedThreads ?? 0
  return { text: `${count} unresolved ${plural(count, 'thread')}` }
}

/** Approvals, the review decision and how far your review got: after the author and age. */
function trailNotes(facts: PrRowFacts): (PrNote | false | undefined)[] {
  const commits = facts.commitsSinceMyReview ?? 0
  const reviewers = facts.reviewerCount ?? 0
  return [
    commits > 0 && { text: `${commits} commits since your review` },
    reviewers > 1 && { text: `you are 1 of ${reviewers} reviewers` },
    facts.reviewDecision && DECISION_NOTE[facts.reviewDecision],
    threadsNote(facts),
    approvalNote(facts.approvedBy),
    hasSession(facts) && { text: `${facts.viewedFileCount} of ${facts.fileCount} viewed` },
    facts.cloned === false && { text: 'Not cloned, diff only' },
  ]
}

function subLine(facts: PrRowFacts): PrNote[] {
  const parts = [
    ...leadNotes(facts),
    !!facts.repo && { text: facts.repo },
    { text: facts.author },
    { text: shortAge(facts.openedAt) },
    ...trailNotes(facts),
  ]
  return parts.filter((part): part is PrNote => Boolean(part))
}

function findingsOf(count: number): string | null {
  if (count === 0) return null
  return `${count} ${plural(count, 'finding')}`
}

/** The words of one row in the Reviews dashboard or a repository's Code Reviews queue. */
export function prRowText(facts: PrRowFacts): PrRowText {
  return {
    lane: prLaneOf(facts),
    sub: subLine(facts),
    check: { state: checkState(CHECK_OF_CI[facts.ciStatus]), label: CHECK_LABEL[facts.ciStatus] },
    findings: findingsOf(facts.agentFindingCount),
    action: actionOf(facts),
  }
}
