import { plural } from '@terminator/extension-sdk/plain'
import type { WorkThread } from '../../home/work-threads'
import type { ThreadFacet } from '../../../../core-shared/src/schemas/home-feed.schema'
import type { IssueSummary } from '../../../../core-shared/src/types/index'
import { STATE_LABELS } from '../../home/task-state'

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

/** "now", "4 m", "2 h" or "1 d": the Last column. */
export function compactAge(elapsedMs: number): string {
  if (elapsedMs < MINUTE_MS) return 'now'
  if (elapsedMs < HOUR_MS) return `${Math.floor(elapsedMs / MINUTE_MS)} m`
  if (elapsedMs < DAY_MS) return `${Math.floor(elapsedMs / HOUR_MS)} h`
  return `${Math.floor(elapsedMs / DAY_MS)} d`
}

/** "20 minutes", "3 hours" or "1 day": how long a thread has waited, in words.
 * @internal */
export function ageInWords(elapsedMs: number): string {
  const [count, unit]: [number, string] =
    elapsedMs < HOUR_MS
      ? [Math.max(1, Math.floor(elapsedMs / MINUTE_MS)), 'minute']
      : elapsedMs < DAY_MS
        ? [Math.floor(elapsedMs / HOUR_MS), 'hour']
        : [Math.floor(elapsedMs / DAY_MS), 'day']
  return `${count} ${plural(count, unit)}`
}

/** The state in words: "Running", "Waiting on others · 1 day". */
export function stateCaption(thread: WorkThread, now: number): string {
  const label = STATE_LABELS[thread.state]
  if (thread.state === 'waiting') return `${label} · ${ageInWords(now - thread.lastActivity)}`
  return label
}

export interface PullRequestSummary {
  number: number
  /** The repository name, read from the pull request's address; empty when it has none. */
  repo: string
  /** What the facet says after the number: "draft", "merged", "checks failing". */
  state: string
  isDraft: boolean
  url: string | undefined
  checks: NonNullable<WorkThread['facets'][number]['checks']>
}

const PULL_REQUEST_LINE = /#(\d+)\s*(.*)/

/** The repo in a github.com/<owner>/<repo>/pull/<n> address; none for an address that isn't a full URL. */
const repoOf = (url: string | undefined): string =>
  url && URL.canParse(url) ? (new URL(url).pathname.split('/')[2] ?? '') : ''

function pullRequestOf(facet: ThreadFacet): PullRequestSummary[] {
  const match = PULL_REQUEST_LINE.exec(facet.line)
  if (!match) return []
  return [
    {
      number: Number(match[1]),
      repo: repoOf(facet.url),
      state: match[2],
      isDraft: /\bdraft\b/i.test(facet.line),
      url: facet.url,
      checks: facet.checks ?? [],
    },
  ]
}

/** Every pull request of the thread, on any lane, read from the facets an extension published. */
export function pullRequestsOf(thread: WorkThread): PullRequestSummary[] {
  return thread.facets.filter((f) => f.kind === 'pull-request').flatMap(pullRequestOf)
}

/** "<repo> · <state>", the muted words after a pull request's number. */
export const pullRequestDetail = (pr: PullRequestSummary): string =>
  [pr.repo, pr.state].filter(Boolean).join(' · ')

/** One result of a task that opens in the browser; the kind picks its icon. */
export interface TaskOutput {
  kind: 'pull-request' | 'merged-pull-request' | 'page' | 'ticket'
  label: string
  /** Muted text after the label: "<repo> · <state>" for a pull request. */
  detail?: string
  url: string
}

const TRACKER_NAMES: Record<string, string> = { linear: 'Linear' }

function pullRequestOutput(pr: PullRequestSummary): TaskOutput[] {
  if (!pr.url) return []
  const merged = /\bmerged\b/i.test(pr.state)
  return [
    {
      kind: merged ? 'merged-pull-request' : 'pull-request',
      label: `#${pr.number}`,
      detail: pullRequestDetail(pr),
      url: pr.url,
    },
  ]
}

/**
 * Every output of a task, one per address: its pull requests, what its agents recorded,
 * the links its facets publish, then its ticket.
 */
export function taskOutputsOf(
  thread: WorkThread,
  ticket: Pick<IssueSummary, 'tracker' | 'url'> | undefined
): TaskOutput[] {
  const outputs: TaskOutput[] = [
    ...pullRequestsOf(thread).flatMap(pullRequestOutput),
    ...thread.sessions.flatMap((s) => s.outputs),
    ...thread.links.map((link) => ({ kind: 'page' as const, label: link.label, url: link.url })),
    ...(ticket
      ? [
          {
            kind: 'ticket' as const,
            label: `Open in ${TRACKER_NAMES[ticket.tracker] ?? 'tracker'}`,
            url: ticket.url,
          },
        ]
      : []),
  ]
  const byUrl = new Map<string, TaskOutput>()
  for (const output of outputs) if (!byUrl.has(output.url)) byUrl.set(output.url, output)
  return [...byUrl.values()]
}
