import React, { useState, useEffect, useRef } from 'react'
import { ExternalLink, RefreshCw, X } from 'lucide-react'
import { Button, IconButton } from '@terminator/extension-ui'
import { usePrReviewStore } from '../../stores/pr-review.store'
import { useReviewUiStore } from '../../stores/review-ui.store'
import { sortPrs } from '../../review/sort-prs'
import { SortSelect } from './SortSelect'
import type { ReviewQueuePR } from '../../schemas/pr-review.schema'
import { PrList, PrListLegend, type PrListRow } from './PrList'
import { prRowText } from '../../review/pr-row-text'
import { openFindingsOfLatestRun } from '../../review/review-state'
import type { AgentRun } from '../../schemas/review-agent.schema'
import { choose } from '../text'
import { pullRequestUrl, type OpenStatus } from '../../review/open-status'
import './review-dashboard.css'

interface Props {
  repoRoot: string
  /** The pull request being opened, or the one that did not open. */
  openStatus?: OpenStatus
  onOpenPr: (pr: ReviewQueuePR) => void
  onRefresh: (options?: { search?: string }) => Promise<void>
  onDismissPr: (prNumber: number) => Promise<void>
  /** Opens the queue in its own window; absent where it already is one. */
  onPopOut?: () => void
}

type QueueStore = ReturnType<typeof usePrReviewStore.getState>

function searchOption(query: string): { search?: string } {
  return { search: query.trim() || undefined }
}

/** Refreshes 350ms after the search text stops changing; not on the first render. */
function useSearchRefresh(searchQuery: string, onRefresh: Props['onRefresh']): void {
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isMountedRef = useRef(false)
  useEffect(() => {
    if (!isMountedRef.current) {
      isMountedRef.current = true
      return
    }
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
    searchDebounceRef.current = setTimeout(() => {
      onRefresh(searchOption(searchQuery))
    }, 350)
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
    }
  }, [searchQuery, onRefresh])
}

function useQueueRefresh(onRefresh: Props['onRefresh']) {
  const [refreshing, setRefreshing] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  useSearchRefresh(searchQuery, onRefresh)
  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      await onRefresh(searchOption(searchQuery))
    } finally {
      setRefreshing(false)
    }
  }
  return { refreshing, searchQuery, setSearchQuery, handleRefresh }
}

type QueueRefresh = ReturnType<typeof useQueueRefresh>

/** The top bar (which repository, Pop out, Refresh), then the headline: how many are open
 *  and how many wait on you, in the same page grammar as the band's Reviews page. */
function QueueHeader(props: {
  store: QueueStore
  refresh: QueueRefresh
  repoRoot: string
  onPopOut?: () => void
}) {
  const { store, refresh } = props
  const open = store.totalPrCount ?? store.prQueue.length
  const waiting = store.prQueue.filter((pr) => isMine(pr, store.currentUserLogin)).length
  return (
    <>
      <div className="rd-bar">
        <span className="rd-t">Code reviews</span>
        <span className="rd-chip">{props.repoRoot.split('/').pop()}</span>
        <span className="rd-sp" />
        {props.onPopOut && (
          <Button variant="ghost" size="sm" icon={ExternalLink} onClick={props.onPopOut}>
            Pop out
          </Button>
        )}
        <RefreshButton refresh={refresh} />
      </div>
      <QueueHeadline open={open} waiting={waiting} />
    </>
  )
}

function QueueHeadline({ open, waiting }: { open: number; waiting: number }) {
  return (
    <header className="rd-head">
      <h1 className="rd-headline">
        <span className="rd-state">
          <span className="rd-dot" data-state={choose(waiting > 0, 'attention', 'ready')} />
          {open} open, {waiting} {choose(waiting === 1, 'needs', 'need')} you
        </span>
      </h1>
    </header>
  )
}

function RefreshButton({ refresh }: { refresh: QueueRefresh }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      icon={RefreshCw}
      className={choose(refresh.refreshing, 'pr-refresh-btn--spinning', undefined)}
      onClick={refresh.handleRefresh}
      disabled={refresh.refreshing}
      aria-label="Refresh pull requests"
    >
      Refresh
    </Button>
  )
}

function SearchRow({ refresh }: { refresh: QueueRefresh }) {
  const { queueSort, setQueueSort } = useReviewUiStore()
  return (
    <div className="pr-search-row">
      <input
        aria-label="Search pull requests"
        className="pr-search-input"
        type="search"
        placeholder="Search open PRs · is:merged for merged"
        value={refresh.searchQuery}
        onChange={(e) => refresh.setSearchQuery(e.target.value)}
      />
      <SortSelect value={queueSort} onChange={setQueueSort} />
    </div>
  )
}

function QueueBanners({ store, refresh }: { store: QueueStore; refresh: QueueRefresh }) {
  return (
    <>
      {store.rateLimitState && (
        <div className="pr-rate-limit-banner">
          GitHub API rate limit reached. Some data may be incomplete. Resets soon.
        </div>
      )}
      {store.queueError && (
        <div className="pr-queue-error">
          Failed to load queue: {store.queueError}
          <Button
            size="sm"
            icon={RefreshCw}
            onClick={refresh.handleRefresh}
            disabled={refresh.refreshing}
          >
            Retry
          </Button>
        </div>
      )}
    </>
  )
}

/** What every queue row shares. */
interface QueueRowContext {
  repoRoot: string
  openStatus: OpenStatus
  currentUserLogin: string | null
  agentRuns: AgentRun[]
  onOpen: Props['onOpenPr']
  onDismiss: Props['onDismissPr']
}

/** True when the viewer was asked to review the PR or is assigned to it. */
function isMine(pr: ReviewQueuePR, login: string | null): boolean {
  if (login === null) return false
  return pr.requestedReviewers.includes(login) || pr.assigneeLogins.includes(login)
}

function queueRowText(pr: ReviewQueuePR, row: QueueRowContext) {
  return prRowText({
    ...pr,
    conflicts: pr.mergeStateStatus === 'dirty',
    waitsOnYou: isMine(pr, row.currentUserLogin),
    agentFindingCount: openFindingsOfLatestRun(row.agentRuns, pr.number).length,
  })
}

function queueListRow(pr: ReviewQueuePR, row: QueueRowContext): PrListRow {
  const status = choose(row.openStatus?.prNumber === pr.number, row.openStatus, null)
  return {
    pr,
    text: queueRowText(pr, row),
    onOpen: () => row.onOpen(pr),
    busy: status?.state === 'opening',
    extra: pr.sessionStatus !== 'not-started' && (
      <DismissButton prNumber={pr.number} onDismiss={row.onDismiss} />
    ),
    after: status?.state === 'failed' && <OpenFailure row={row} pr={pr} message={status.message} />,
  }
}

function QueueRows(props: { store: QueueStore; row: QueueRowContext; searchQuery: string }) {
  const { store, row } = props
  const { prQueue } = store
  const { queueSort } = useReviewUiStore()
  if (store.queueLoading) return <div className="pr-queue-loading">Loading pull requests…</div>
  if (prQueue.length === 0) {
    const text = choose(props.searchQuery, 'No matching pull requests.', 'No open pull requests.')
    return <div className="pr-queue-empty">{text}</div>
  }
  const heading = (
    <h3 className="rd-grp">
      <span>Open pull requests</span>
      <span className="rd-ct">{store.totalPrCount ?? prQueue.length}</span>
    </h3>
  )
  const rows = sortPrs(prQueue, queueSort, (pr) => pr).map((pr) => queueListRow(pr, row))
  return <PrList heading={heading} rows={rows} />
}

function useRowContext(props: Props, store: QueueStore): QueueRowContext {
  const { agentRuns } = useReviewUiStore()
  return {
    repoRoot: props.repoRoot,
    openStatus: props.openStatus ?? null,
    currentUserLogin: store.currentUserLogin,
    agentRuns,
    onOpen: props.onOpenPr,
    onDismiss: props.onDismissPr,
  }
}

export function ReviewQueue(props: Props) {
  const store = usePrReviewStore()
  const row = useRowContext(props, store)
  const refresh = useQueueRefresh(props.onRefresh)
  const { searchQuery } = refresh
  return (
    <div className="pr-review-queue">
      <QueueHeader
        store={store}
        refresh={refresh}
        repoRoot={props.repoRoot}
        onPopOut={props.onPopOut}
      />
      <QueueBanners store={store} refresh={refresh} />
      <SearchRow refresh={refresh} />
      <div className="pr-sections">
        <QueueRows store={store} row={row} searchQuery={searchQuery} />
      </div>
      {/* Pages arrive on their own; this only says so while one is in flight. */}
      {store.loadingMorePrs && !searchQuery && <p className="pr-loading-rest">Loading the rest…</p>}
      <PrListLegend />
    </div>
  )
}

function DismissButton(props: {
  prNumber: number
  onDismiss: (prNumber: number) => Promise<void>
}) {
  return (
    <IconButton
      icon={X}
      size="sm"
      onClick={(e) => {
        e.stopPropagation()
        void props.onDismiss(props.prNumber)
      }}
      label={`Dismiss PR #${props.prNumber} from in-progress`}
    />
  )
}

/** Why the row's pull request did not open, with the ways to try again. */
function OpenFailure(props: { row: QueueRowContext; pr: ReviewQueuePR; message: string }) {
  const { row, pr, message } = props
  const url = pullRequestUrl(row.repoRoot, pr.number)
  return (
    <div className="pr-open-failure" role="alert">
      <span>
        Could not open #{pr.number}. {message}
      </span>
      <Button size="sm" icon={RefreshCw} onClick={() => row.onOpen(pr)}>
        Retry
      </Button>
      {url && (
        <Button
          size="sm"
          variant="ghost"
          icon={ExternalLink}
          onClick={() => window.electronAPI.shell.openExternal(url).catch(() => {})}
        >
          Open on GitHub
        </Button>
      )}
    </div>
  )
}
