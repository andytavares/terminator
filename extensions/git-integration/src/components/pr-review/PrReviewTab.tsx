import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { EmptyState, type DialogAction } from '@terminator/extension-ui'
import { githubAPI } from '../../api/github'
import { usePrReviewStore, sessionKey, legacySessionKey } from '../../stores/pr-review.store'
import { useReviewUiStore } from '../../stores/review-ui.store'
import { ReviewQueue } from './ReviewQueue'
import { PrReviewView } from './PrReviewView'
import type { SinceInfo } from './PrReviewView'
import { PrOverviewPanel } from './PrOverviewPanel'
import { startAtChapter } from './file-rows'
import { MergeFlowView } from '../merge-flow/MergeFlowView'
import {
  useLoadPrQueue,
  useLoadPrDetail,
  useFetchFileMetrics,
  useLoadIssueComments,
} from '../../hooks/usePrReview'
import { ReviewSessionSchema } from '../../schemas/pr-review.schema'
import type { ReviewQueuePR, PrReviewDetail } from '../../schemas/pr-review.schema'
import { choose } from '../text'
import {
  NO_REPOSITORY,
  pullRequestUrl,
  type OpenStatus,
  type OpenWhere,
} from '../../review/open-status'
import './pr-review.css'

type ReviewStore = ReturnType<typeof usePrReviewStore.getState>
type SessionStore = Pick<ReviewStore, 'initSession' | 'reconcileHead'>

interface HeadCompare {
  rewritten: boolean
  commits: number
  files: Array<{ path: string; status?: string }>
}

/** The stored session for the PR: the v2 (per-PR) key first, then the v1 (per-head) one. */
async function readStoredSession(repoRoot: string, detail: PrReviewDetail): Promise<unknown> {
  const result = await githubAPI.sessionGet(sessionKey(repoRoot, detail.number))
  const raw = (result as { session: unknown }).session
  if (raw) return raw
  const legacyKey = legacySessionKey(repoRoot, detail.number, detail.headSHA)
  const legacyResult = await githubAPI.sessionGet(legacyKey)
  return (legacyResult as { session: unknown }).session
}

/** Marks what changed between the session's head and the PR's, and says so for the S1 banner. */
function reconcileWithHead(
  target: { repoRoot: string; detail: PrReviewDetail },
  compare: HeadCompare,
  reconcileHead: SessionStore['reconcileHead']
): SinceInfo {
  const { repoRoot, detail } = target
  const changed = choose<'all' | string[]>(
    compare.rewritten,
    'all',
    compare.files.map((f) => f.path)
  )
  const added = compare.files.filter((f) => f.status === 'added').map((f) => f.path)
  reconcileHead({ repoRoot, prNumber: detail.number, headSHA: detail.headSHA }, changed, added)
  return {
    commitCount: compare.commits,
    changedCount: compare.files.length,
    historyRewritten: compare.rewritten,
  }
}

/**
 * Reads a stored session for a PR, preferring the v2 (per-PR) key and
 * falling back to the v1 (per-head) key so a push doesn't start a blank
 * session. If the session's head is stale, reconciles it against the
 * fetched detail and returns the S1 banner info to show for it. When the
 * two heads can't be compared, the review starts over at the PR's head.
 */
async function loadAndReconcileSession(
  target: { repoRoot: string; detail: PrReviewDetail },
  store: SessionStore
): Promise<SinceInfo | null> {
  const { repoRoot, detail } = target
  const raw = await readStoredSession(repoRoot, detail)
  if (!raw) return null
  const parsed = ReviewSessionSchema.safeParse(raw)
  if (!parsed.success) return null
  const storedHead = parsed.data.headSHA
  if (storedHead === detail.headSHA) {
    store.initSession(parsed.data)
    return null
  }
  const compare = await githubAPI.prCompare(repoRoot, storedHead, detail.headSHA)
  if ('error' in compare) {
    await saveFreshSession(repoRoot, detail)
    return null
  }
  store.initSession(parsed.data)
  return reconcileWithHead(target, compare, store.reconcileHead)
}

/** Saves a session at the PR's head with nothing reviewed, over any stored one. */
async function saveFreshSession(repoRoot: string, detail: PrReviewDetail): Promise<void> {
  await githubAPI.sessionSet(sessionKey(repoRoot, detail.number), {
    repoRoot,
    prNumber: detail.number,
    headSHA: detail.headSHA,
    currentChapterId: null,
    currentFilePath: null,
    viewedFiles: [],
    fileOrderOverrides: {},
    scrollPosition: null,
    pausedAt: null,
    lastAccessedAt: new Date().toISOString(),
  })
}

/** Saves a first session for a PR that has none, so it shows as in progress on the next load. */
async function ensureSessionSaved(repoRoot: string, detail: PrReviewDetail): Promise<void> {
  if ((await githubAPI.sessionGet(sessionKey(repoRoot, detail.number))).session) return
  await saveFreshSession(repoRoot, detail)
}

/** The PR a pop-out window was opened for, from its URL. */
function popoutPrFromUrl(): { prNumber: number; showOverview: boolean } | null {
  const urlParams = new URLSearchParams(window.location.search)
  const prNumberParam = urlParams.get('prNumber')
  if (!prNumberParam) return null
  const prNumber = parseInt(prNumberParam, 10)
  if (isNaN(prNumber)) return null
  return { prNumber, showOverview: urlParams.get('showOverview') === 'true' }
}

function popOutParams(repoRoot: string, activePr: PrReviewDetail | null, showOverview: boolean) {
  const params: Record<string, string> = { repoRoot }
  if (activePr) {
    params.prNumber = String(activePr.number)
    params.showOverview = String(showOverview)
  }
  return params
}

interface Props {
  repoRoot: string | null
}

/** Pages fetched automatically after the first, per queue load. */
const MAX_AUTO_PAGES = 10

/** Whether the review is open in its own window: this one, or one the main window heard of. */
function usePoppedOut(isPopoutWindow: boolean, activePr: PrReviewDetail | null): boolean {
  const [isPoppedOut, setIsPoppedOut] = useState(isPopoutWindow)
  useEffect(() => {
    if (!isPopoutWindow) return
    document.title = activePr ? `#${activePr.number} ${activePr.title} — Review` : 'Code Reviews'
  }, [isPopoutWindow, activePr])
  useEffect(() => {
    if (isPopoutWindow) return
    const bridge = window.electronAPI.extensionBridge
    const unsubOpen = bridge.on('window:pr-review-opened', () => setIsPoppedOut(true))
    const unsubClose = bridge.on('window:pr-review-closed', () => setIsPoppedOut(false))
    return () => {
      unsubOpen()
      unsubClose()
    }
  }, [isPopoutWindow])
  return isPoppedOut
}

/** Pages follow on their own, bounded so thousands of open PRs cannot turn one screen into
 *  hundreds of API calls; past the bound the summary states `totalCount`. Why: README.md, "Why the
 *  review screen works as it does". */
function useAutoPaging(repoRoot: string | null, loadQueue: ReturnType<typeof useLoadPrQueue>) {
  const { nextPrCursor, hasMorePrs, queueLoading, loadingMorePrs } = usePrReviewStore()
  const autoPagesRef = useRef(0)
  useEffect(() => {
    autoPagesRef.current = 0
  }, [repoRoot])
  useEffect(() => {
    if (!hasMorePrs || !nextPrCursor) return
    if (queueLoading || loadingMorePrs) return
    if (autoPagesRef.current >= MAX_AUTO_PAGES) return
    autoPagesRef.current += 1
    void loadQueue({ cursor: nextPrCursor, append: true })
  }, [hasMorePrs, nextPrCursor, queueLoading, loadingMorePrs, loadQueue])
}

function useQueue(repoRoot: string | null) {
  const loadQueue = useLoadPrQueue(repoRoot)
  useEffect(() => {
    if (repoRoot) loadQueue()
  }, [repoRoot, loadQueue])
  useAutoPaging(repoRoot, loadQueue)
  // A review submitted in the pop-out window (window:review-submitted) changes this list.
  useEffect(
    () => window.electronAPI.extensionBridge.on('reviews:changed', () => void loadQueue()),
    [loadQueue]
  )
  const handleRefreshQueue = useCallback(
    async (options?: { search?: string }) => {
      await loadQueue({ search: options?.search })
    },
    [loadQueue]
  )
  return { loadQueue, handleRefreshQueue }
}

/** A pop-out opened for a PR starts on its opening screen; with no repository, that has failed. */
function initialOpenStatus(isPopoutWindow: boolean, repoRoot: string | null): OpenStatus {
  const target = isPopoutWindow ? popoutPrFromUrl() : null
  if (!target) return null
  const { prNumber } = target
  if (!repoRoot) return { prNumber, state: 'failed', message: NO_REPOSITORY, where: 'window' }
  return { prNumber, state: 'opening', where: 'window' }
}

/** The view state of the tab: the open PR's overview flag, its queue row, banner info, merge flow
 *  and where opening a PR stands. */
function useTabView(initialOpen: () => OpenStatus) {
  const [openStatus, setOpenStatus] = useState<OpenStatus>(initialOpen)
  const [showOverview, setShowOverview] = useState(false)
  const [activeQueuePr, setActiveQueuePr] = useState<ReviewQueuePR | null>(null)
  const [mergeFlowWorktree, setMergeFlowWorktree] = useState<string | null>(null)
  const [sinceInfo, setSinceInfo] = useState<SinceInfo | null>(null)
  return {
    showOverview,
    setShowOverview,
    activeQueuePr,
    setActiveQueuePr,
    mergeFlowWorktree,
    setMergeFlowWorktree,
    sinceInfo,
    setSinceInfo,
    openStatus,
    setOpenStatus,
  }
}

type TabView = ReturnType<typeof useTabView>

/** The data loaders the tab uses for an opened PR. */
function usePrLoaders(repoRoot: string | null) {
  return {
    loadPrDetail: useLoadPrDetail(repoRoot),
    fetchFileMetrics: useFetchFileMetrics(repoRoot),
    loadIssueComments: useLoadIssueComments(repoRoot),
  }
}

type PrLoaders = ReturnType<typeof usePrLoaders>

interface TabContext {
  repoRoot: string
  store: ReviewStore
  view: TabView
  loaders: PrLoaders
}

/** Shows an opened PR: its session first, then the overview, with metrics and comments loading behind. */
async function showOpenedPr(ctx: TabContext, pr: ReviewQueuePR, detail: PrReviewDetail) {
  const { repoRoot, store, view, loaders } = ctx
  const since = await loadAndReconcileSession({ repoRoot, detail }, store)
  view.setSinceInfo(since)
  if (!since) await ensureSessionSaved(repoRoot, detail)
  // Persist the PR snapshot so it always appears in the in-progress section,
  // even if it falls beyond the first page on next load.
  void githubAPI.saveActiveReview(repoRoot, pr)
  // Immediately reflect in-progress in the queue without waiting for a refresh.
  store.markPrInProgress(pr.number)
  useReviewUiStore.getState().resetForPr()
  store.setActivePr(detail)
  view.setShowOverview(true)
  // Kick off risk score computation in the background (non-blocking).
  loaders.fetchFileMetrics(detail)
  // Load conversation comments in the background (pass prNumber directly to avoid stale closure).
  void loaders.loadIssueComments(detail.number)
}

/** Leaves the PR. The store writes the whole session (notes, drafts, viewed marks) before reset(),
 *  so mergeSessionStatuses on the next queue load finds it paused. */
function closePr(ctx: TabContext, loadQueue: ReturnType<typeof useLoadPrQueue>): void {
  const { repoRoot, store, view } = ctx
  const { activePr } = store
  if (activePr) {
    const head = { repoRoot, prNumber: activePr.number, headSHA: activePr.headSHA }
    store.setPaused(head, new Date().toISOString())
  }
  view.setShowOverview(false)
  view.setActiveQueuePr(null)
  store.setActivePr(null)
  view.setSinceInfo(null)
  view.setOpenStatus(null)
  store.reset()
  useReviewUiStore.getState().resetForPr()
  void loadQueue({ search: undefined })
}

/** Shows the PR as opening until `load` resolves, then clears that or says why it failed. A PR
 *  that opened clears any status; a failure is kept only while no later open owns the status. */
async function trackOpen(
  view: TabView,
  target: { prNumber: number; where: OpenWhere },
  load: () => Promise<string | null>
) {
  view.setOpenStatus({ ...target, state: 'opening' })
  const message = await load()
  if (message === null) return view.setOpenStatus(null)
  const failed: OpenStatus = { ...target, state: 'failed', message }
  view.setOpenStatus((current) => (current?.prNumber === target.prNumber ? failed : current))
}

type PopoutTarget = NonNullable<ReturnType<typeof popoutPrFromUrl>>

/** Opens the PR a pop-out window was opened for. */
function openPopoutPr(ctx: TabContext, target: PopoutTarget) {
  const { repoRoot, store, view, loaders } = ctx
  return trackOpen(view, { prNumber: target.prNumber, where: 'window' }, () =>
    loaders.loadPrDetail(target.prNumber, async (detail) => {
      view.setSinceInfo(await loadAndReconcileSession({ repoRoot, detail }, store))
      useReviewUiStore.getState().resetForPr()
      store.setActivePr(detail)
      view.setShowOverview(target.showOverview)
      loaders.fetchFileMetrics(detail)
    })
  )
}

/** A pop-out window opened with a PR number in its URL opens that PR. */
function usePopoutAutoOpen(ctx: TabContext | null, isPopoutWindow: boolean) {
  useEffect(() => {
    if (!isPopoutWindow || !ctx) return
    const target = popoutPrFromUrl()
    if (target) void openPopoutPr(ctx, target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}

function usePrReviewTab(repoRoot: string | null) {
  const store = usePrReviewStore()
  const isPopoutWindow = new URLSearchParams(window.location.search).get('view') === 'pr-review'
  const isPoppedOut = usePoppedOut(isPopoutWindow, store.activePr)
  const view = useTabView(() => initialOpenStatus(isPopoutWindow, repoRoot))
  const { loadQueue, handleRefreshQueue } = useQueue(repoRoot)
  const loaders = usePrLoaders(repoRoot)
  const ctx: TabContext | null = repoRoot ? { repoRoot, store, view, loaders } : null
  usePopoutAutoOpen(ctx, isPopoutWindow)
  const { dismissPr } = store
  const handleDismissPr = useCallback(
    async (prNumber: number) => {
      if (!repoRoot) return
      dismissPr(prNumber)
      await githubAPI.removeActiveReview(repoRoot, prNumber)
    },
    [repoRoot, dismissPr]
  )
  return {
    store,
    isPopoutWindow,
    isPoppedOut,
    view,
    loadQueue,
    handleRefreshQueue,
    loaders,
    ctx,
    handleDismissPr,
  }
}

type PrReviewTabState = ReturnType<typeof usePrReviewTab>

/** The tab's handlers for an open project. */
function tabHandlers(t: PrReviewTabState, ctx: TabContext) {
  const { store, view, loaders } = t
  const handleClosePr = () => closePr(ctx, t.loadQueue)
  return {
    handleOpenPr: async (pr: ReviewQueuePR) => {
      view.setActiveQueuePr(pr)
      await trackOpen(view, { prNumber: pr.number, where: 'row' }, () =>
        loaders.loadPrDetail(pr.number, (detail) => showOpenedPr(ctx, pr, detail))
      )
    },
    handleClosePr,
    handleApproved: () => {
      void window.electronAPI.extensionBridge.invoke('window:review-submitted', {})
      // The pop-out sits over the main window's review list, so closing it is the way back.
      if (t.isPopoutWindow) return window.close()
      handleClosePr()
    },
    handleRefreshPr: async () => {
      if (!store.activePr) return
      await loaders.loadPrDetail(store.activePr.number, async (detail) => {
        store.setActivePr(detail)
        loaders.fetchFileMetrics(detail)
      })
    },
    handlePopOut: () => {
      const params = popOutParams(ctx.repoRoot, store.activePr, view.showOverview)
      void window.electronAPI.extensionBridge.invoke('window:open-pr-review', params)
    },
  }
}

type TabHandlers = ReturnType<typeof tabHandlers>

function popOutHandler(t: PrReviewTabState, h: TabHandlers) {
  if (t.isPoppedOut) return undefined
  return h.handlePopOut
}

interface OpenPrProps {
  t: PrReviewTabState
  h: TabHandlers
  repoRoot: string
  pr: PrReviewDetail
}

function OverviewScreen({ t, h, repoRoot, pr }: OpenPrProps) {
  const { view } = t
  return (
    <PrOverviewPanel
      repoRoot={repoRoot}
      pr={pr}
      sessionStatus={view.activeQueuePr?.sessionStatus ?? 'not-started'}
      onStartReview={(chapterId) => {
        if (chapterId) startAtChapter(t.store, pr.chapters, chapterId)
        view.setShowOverview(false)
      }}
      onClose={h.handleClosePr}
      onRefresh={h.handleRefreshPr}
      onPopOut={popOutHandler(t, h)}
      onStartMergeFlow={(worktreePath) => view.setMergeFlowWorktree(worktreePath)}
    />
  )
}

function OpenPr(props: OpenPrProps) {
  const { t, h, repoRoot, pr } = props
  const { view } = t
  if (view.showOverview) return <OverviewScreen {...props} />
  return (
    <PrReviewView
      key={pr.number}
      repoRoot={repoRoot}
      pr={pr}
      onClose={h.handleClosePr}
      onRefresh={h.handleRefreshPr}
      onShowOverview={() => view.setShowOverview(true)}
      onPopOut={popOutHandler(t, h)}
      onApproved={h.handleApproved}
      sinceInfo={view.sinceInfo}
    />
  )
}

function QueueScreen(props: { t: PrReviewTabState; h: TabHandlers; repoRoot: string }) {
  const { t, h } = props
  return (
    <div className="pr-review-tab-wrap">
      <ReviewQueue
        repoRoot={props.repoRoot}
        openStatus={t.view.openStatus}
        onOpenPr={h.handleOpenPr}
        onRefresh={t.handleRefreshQueue}
        onDismissPr={t.handleDismissPr}
        onPopOut={t.isPoppedOut ? undefined : h.handlePopOut}
      />
    </div>
  )
}

function ProjectTab({ t, ctx }: { t: PrReviewTabState; ctx: TabContext }) {
  const h = tabHandlers(t, ctx)
  const { mergeFlowWorktree, setMergeFlowWorktree } = t.view
  const { activePr } = t.store
  if (mergeFlowWorktree) {
    return <MergeFlowView repoRoot={mergeFlowWorktree} onExit={() => setMergeFlowWorktree(null)} />
  }
  if (activePr) return <OpenPr t={t} h={h} repoRoot={ctx.repoRoot} pr={activePr} />
  return <QueueScreen t={t} h={h} repoRoot={ctx.repoRoot} />
}

/** The status of the PR this pop-out was opened for, while no PR is open. */
function popoutOpenStatus(t: PrReviewTabState): NonNullable<OpenStatus> | null {
  const { openStatus } = t.view
  if (!t.isPopoutWindow || !openStatus || t.store.activePr) return null
  return choose(openStatus.where === 'window', openStatus, null)
}

function PopoutOpening({ prNumber }: { prNumber: number }) {
  return (
    <div className="pr-open-screen" role="status" aria-busy="true">
      <Loader2 aria-hidden="true" className="pr-open-spinner" />
      <h3>Opening pull request #{prNumber}</h3>
      <p>Loading files, checks and chapters</p>
    </div>
  )
}

/** Retry when a repository is known, and Open on GitHub when its address is. */
function recoveryActions(t: PrReviewTabState, prNumber: number): DialogAction[] {
  const { ctx } = t
  const target = popoutPrFromUrl()
  const url = pullRequestUrl(ctx?.repoRoot ?? null, prNumber)
  const actions: DialogAction[] = []
  if (ctx && target) {
    actions.push({ label: 'Retry', tone: 'primary', onSelect: () => openPopoutPr(ctx, target) })
  }
  if (url) {
    const open = () => void window.electronAPI.shell.openExternal(url).catch(() => {})
    actions.push({ label: 'Open on GitHub', onSelect: open })
  }
  return actions
}

function PopoutOpenScreen({ t, status }: { t: PrReviewTabState; status: NonNullable<OpenStatus> }) {
  if (status.state === 'opening') return <PopoutOpening prNumber={status.prNumber} />
  const showAll: DialogAction = {
    label: 'Show all pull requests',
    onSelect: () => t.view.setOpenStatus(null),
  }
  return (
    <div className="pr-open-screen">
      <EmptyState
        heading={`Could not open pull request #${status.prNumber}`}
        description={status.message}
        actions={[showAll, ...recoveryActions(t, status.prNumber)]}
      />
    </div>
  )
}

export function PrReviewTab({ repoRoot }: Props) {
  const t = usePrReviewTab(repoRoot)
  const popoutStatus = popoutOpenStatus(t)
  if (popoutStatus) return <PopoutOpenScreen t={t} status={popoutStatus} />
  if (!t.ctx) {
    return (
      <div className="pr-review-empty">
        <p>Open a project to view pull requests.</p>
      </div>
    )
  }
  return <ProjectTab t={t} ctx={t.ctx} />
}
