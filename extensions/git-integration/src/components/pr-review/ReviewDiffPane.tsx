import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@terminator/extension-ui'
import { VirtualDiffList, type VirtualDiffListHandle } from './VirtualDiffList'
import { laterKey } from '../../stores/review-ui.store'
import { extensionOf } from '../../utils/syntax'
import { classifyHunk } from '../../github/pr-review-service'
import { useLoadInlineComments } from '../../hooks/usePrReview'
import type { PrChangedFile, PrReviewDetail, PrHead } from '../../schemas/pr-review.schema'
import type { FileDiff } from '../../schemas/git.schema'
import type { DiffItem } from '../../review/diff-items'
import type { ReviewBand } from '../../review/review-layout'
import { REWRITTEN_NOTE, useDiffLoad } from './diff-pane/useDiffLoad'
import { useGaps } from './diff-pane/useFileText'
import { useLineLookups } from './diff-pane/line-lookups'
import { useLineSelection } from './diff-pane/useLineSelection'
import {
  hunkMarks,
  useComposerRequest,
  useHunkNav,
  useReviewKeyEvents,
} from './diff-pane/usePaneEvents'
import {
  findChapterId,
  useAnnotating,
  useComplexityHotspots,
  useDiffItems,
  useFoldToggles,
  useMovedMarks,
  usePaneReviewStore,
  usePaneUiStore,
  useSameShapeFolds,
  useViewedHunks,
} from './diff-pane/usePaneState'
import { cachedHighlight } from './diff-pane/lines'
import { renderDiffItem } from './diff-pane/rows'
import { FileHeader } from './diff-pane/FileHeader'
import type { PaneContext } from './diff-pane/types'
import './review-surface.css'

interface Props {
  repoRoot: string
  pr: PrReviewDetail
  file: PrChangedFile
  /** Only the chapters band folds repeated and deleted-only hunks. */
  band: ReviewBand
  /** The review's one scroll element, which every file section of the stream shares. */
  scrollRef: React.RefObject<HTMLDivElement | null>
  /** Only the active section, the one at the top of the viewport, handles the review keys. */
  active: boolean
  onPrevFile: () => void
  onNextFile: () => void
}

type ReviewStore = ReturnType<typeof usePaneReviewStore>

type UiStore = ReturnType<typeof usePaneUiStore>

type DiffView = ReturnType<typeof useDiffView>

type LineState = ReturnType<typeof useLineState>

interface Wiring {
  props: Props
  store: ReviewStore
  ui: UiStore
  view: DiffView
  lines: LineState
  head: PrHead
}

interface ActionExtras {
  refreshComments: () => void
  goToPath: (path: string) => void
}

interface ContextParts {
  w: Wiring
  toHtml: PaneContext['toHtml']
  actions: PaneContext['actions']
}

type ListRef = React.RefObject<VirtualDiffListHandle | null>

type PaneState = ReturnType<typeof useReviewDiffPane>

/** Which diff to show. Only a since-range view reads when the file was last viewed: depending on
 *  the whole viewedAt map would refetch the open file every time it is marked viewed. */
function diffRequest(props: Props, store: ReviewStore, ui: UiStore) {
  const { pr, file } = props
  const changedSince = store.changedSince.has(file.path)
  const sinceSha =
    (ui.diffRange === 'since' && changedSince && store.viewedAt[file.path]) || undefined
  const range = (sinceSha && `since:${sinceSha}`) || 'whole'
  return {
    diffKey: `${pr.number}:${pr.headSHA}:${file.path}:${range}`,
    repoRoot: props.repoRoot,
    prNumber: pr.number,
    headSHA: pr.headSHA,
    baseRefName: pr.baseRefName,
    path: file.path,
    sinceSha,
  }
}

/** The reading-order uses whose definition is in an earlier step of this review. */
function useUsesWithDefinition(pr: PrReviewDetail, path: string) {
  return useMemo(() => {
    const step = pr.readingOrder.find((s) => s.path === path)
    return (step?.uses ?? []).filter((u) => u.definedInStep != null)
  }, [pr.readingOrder, path])
}

/** Opening another file of the PR, in its own chapter. */
function useGoToPath(pr: PrReviewDetail, store: ReviewStore) {
  const { setCurrentChapter, setCurrentFile } = store
  return useCallback(
    (path: string) => {
      const chapterId = findChapterId(pr.chapters, path)
      if (chapterId) setCurrentChapter(chapterId)
      setCurrentFile(path)
    },
    [pr.chapters, setCurrentChapter, setCurrentFile]
  )
}

/** The file's highlighter. Stable per language, so memoised line entries skip re-rendering. */
function useToHtml(path: string): PaneContext['toHtml'] {
  const language = extensionOf(path)
  return useCallback((code: string) => cachedHighlight(code, language), [language])
}

/** Formatting-only hunks stay hidden until the reviewer reveals them for the open file. */
function useFormattingReveal(path: string) {
  const [revealedPath, setRevealedPath] = useState<string | null>(null)
  return {
    hideFormattingHunks: revealedPath !== path,
    revealFormattingHunks: () => setRevealedPath(path),
  }
}

/** Tells the review the file's hunk headers once its diff loads, for chapter progress. Hidden
 *  formatting-only hunks and a binary file's none do not count. */
function useRegisterFileHunks(
  file: PrChangedFile,
  diff: FileDiff | null,
  setFileHunks: UiStore['setFileHunks']
) {
  const { path, isBinary } = file
  useEffect(() => {
    if (isBinary) setFileHunks(path, [])
    else if (diff)
      setFileHunks(
        path,
        diff.hunks.filter((h) => classifyHunk(h) === 'semantic').map((h) => h.header)
      )
  }, [path, isBinary, diff, setFileHunks])
}

const NO_GROUPS: PrReviewDetail['sameShape'] = []

/** The fold inputs of the list. Same-shape hunk indexes count hunks of the whole diff, so a
 *  since-range diff folds none. */
function useFolds(props: Props, sinceSha: string | undefined) {
  const toggles = useFoldToggles()
  const groups = sinceSha ? NO_GROUPS : props.pr.sameShape
  const sameShape = useSameShapeFolds(groups, props.file.path)
  return { band: props.band, sameShape, ...toggles }
}

/** The diff, its gaps and the list's entries for the file shown. */
function useDiffView(props: Props, store: ReviewStore, ui: UiStore) {
  const { pr, file } = props
  const request = diffRequest(props, store, ui)
  const loaded = useDiffLoad(request, Boolean(file.isBinary))
  const { diff } = loaded
  const hotspots = useComplexityHotspots(diff, file.path)
  const formatting = useFormattingReveal(file.path)
  const target = {
    repoRoot: props.repoRoot,
    prNumber: pr.number,
    headSHA: pr.headSHA,
    path: file.path,
  }
  const gaps = useGaps({ target, diff, isBinary: file.isBinary, diffKey: request.diffKey })
  const moved = useMovedMarks(pr.movedBlocks, file.path)
  const folds = useFolds(props, request.sinceSha)
  const items = useDiffItems({
    diff,
    hotspots,
    hideFormattingHunks: formatting.hideFormattingHunks,
    gapViews: gaps.gapViews,
    movedMark: moved.movedMark,
    viewedHunks: useViewedHunks(store.viewedHunks[file.path]),
    band: folds.band,
    sameShape: folds.sameShape,
    expandedFolds: folds.expandedFolds,
  })
  useRegisterFileHunks(file, loaded.diff, ui.setFileHunks)
  return { request, loaded, gaps, moved, folds, items, formatting }
}

/** The line lookups, drag selection and composers for the file shown. */
function useLineState(src: { props: Props; store: ReviewStore; ui: UiStore }) {
  const { props, store, ui } = src
  const { pr, file } = props
  const fileThreads = useMemo(() => store.threads[file.path] ?? [], [store.threads, file.path])
  const lookups = useLineLookups({
    path: file.path,
    fileThreads,
    agentRuns: ui.agentRuns,
    drafts: store.drafts,
    insights: pr.insights,
    currentUserLogin: store.currentUserLogin,
  })
  const annot = useAnnotating()
  const drag = useLineSelection({
    path: file.path,
    selection: ui.selection,
    setSelection: ui.setSelection,
  })
  useComposerRequest({
    path: file.path,
    composerRequest: ui.composerRequest,
    requestComposer: ui.requestComposer,
    setComposerAnchor: annot.setComposerAnchor,
  })
  return { lookups, drag, annot }
}

/** Opens the file defining the first symbol this file uses from an earlier step. */
function peekFirstDefinition(
  usesWithDef: ReturnType<typeof useUsesWithDefinition>,
  goToPath: (path: string) => void
): void {
  const use = usesWithDef[0]
  if (use?.definedInPath) goToPath(use.definedInPath)
}

/** Marks the file read, or unread again. */
function toggleFileRead(w: Wiring): void {
  const { store, head } = w
  const { path } = w.props.file
  if (store.viewedFiles.has(path)) store.unmarkFileViewed(head, path)
  else store.markFileViewed(head, path)
}

/** What Space and `l` do to the pane's current hunk. */
function paneHunkMarks(w: Wiring, nav: Parameters<typeof hunkMarks>[0]) {
  return hunkMarks(nav, {
    head: w.head,
    path: w.props.file.path,
    laterKey: laterKey(w.head.repoRoot, w.head.prNumber),
    toggleHunkViewed: w.store.toggleHunkViewed,
    deferHunk: w.ui.deferHunk,
  })
}

/** The review key events the surface raises for this pane: hunk moves, Space, `l`, `c` and `v`. */
function useHunkKeys(w: Wiring, listRef: React.RefObject<VirtualDiffListHandle | null>): void {
  const { props, ui, view } = w
  const path = props.file.path
  const nav = useHunkNav({
    items: view.items,
    diffKey: view.request.diffKey,
    path,
    onPrevFile: props.onPrevFile,
    onNextFile: props.onNextFile,
    listRef,
    revisitHunk: ui.revisitHunk,
    clearRevisitHunk: ui.clearRevisitHunk,
  })
  useReviewKeyEvents({
    toggleFileRead: () => toggleFileRead(w),
    enabled: props.active,
    selection: ui.selection,
    path,
    scrollHunkIntoView: nav.scrollHunkIntoView,
    ...paneHunkMarks(w, nav),
    selectionTouchesRevealed: view.gaps.selectionTouchesRevealed,
    setComposerAnchor: w.lines.annot.setComposerAnchor,
  })
}

/** Hunk keys and the review key events the surface raises for this pane. */
function useNavigation(
  w: Wiring,
  usesWithDef: ReturnType<typeof useUsesWithDefinition>,
  listRef: React.RefObject<VirtualDiffListHandle | null>
) {
  const goToPath = useGoToPath(w.props.pr, w.store)
  useHunkKeys(w, listRef)
  const peekDefinition = () => peekFirstDefinition(usesWithDef, goToPath)
  return { goToPath, peekDefinition }
}

function paneActions(w: Wiring, extra: ActionExtras) {
  const { store, ui } = w
  return {
    ...extra,
    revealFormattingHunks: w.view.formatting.revealFormattingHunks,
    openAgentPanel: ui.openAgentPanel,
    updateDraft: store.updateDraft,
    removeDraft: store.removeDraft,
    toggleMoved: w.view.moved.toggleMoved,
    toggleFold: w.view.folds.toggleFold,
    clearSelection: () => ui.setSelection(null),
  }
}

function paneContext(parts: ContextParts): PaneContext {
  const { w, toHtml, actions } = parts
  const { props, ui, lines, view } = w
  return {
    repoRoot: props.repoRoot,
    pr: props.pr,
    file: props.file,
    head: w.head,
    diff: view.loaded.diff,
    toHtml,
    selection: ui.selection,
    lookups: lines.lookups,
    drag: lines.drag,
    annot: lines.annot,
    gaps: view.gaps,
    actions,
  }
}

/** The pane's stores, diff and line state, wired together. */
function useWiring(props: Props): Wiring {
  const { repoRoot, pr } = props
  const store = usePaneReviewStore()
  const ui = usePaneUiStore()
  const head = useMemo(
    () => ({ repoRoot, prNumber: pr.number, headSHA: pr.headSHA }),
    [repoRoot, pr.number, pr.headSHA]
  )
  const view = useDiffView(props, store, ui)
  const lines = useLineState({ props, store, ui })
  return { props, store, ui, view, lines, head }
}

function useReviewDiffPane(props: Props, listRef: ListRef) {
  const w = useWiring(props)
  const { pr, file } = props
  const usesWithDef = useUsesWithDefinition(pr, file.path)
  const nav = useNavigation(w, usesWithDef, listRef)
  const refreshComments = useLoadInlineComments(props.repoRoot)
  const toHtml = useToHtml(file.path)
  const actions = paneActions(w, { refreshComments, goToPath: nav.goToPath })
  return { ctx: paneContext({ w, toHtml, actions }), w, usesWithDef, nav }
}

function PaneDiffBody(props: { pane: PaneState; scrollRef: Props['scrollRef']; listRef: ListRef }) {
  const { ctx, w } = props.pane
  const { diff, diffLoading, diffError } = w.view.loaded
  if (ctx.file.isBinary)
    return <div className="review-diff-binary">Binary file — diff not available.</div>
  if (diffLoading) return <div className="review-diff-loading">Loading diff…</div>
  if (diffError) return <div className="review-diff-error">Failed to load diff: {diffError}</div>
  if (!diff) return null
  return (
    <div className="review-diff-table-wrap">
      <VirtualDiffList
        items={w.view.items}
        scrollRef={props.scrollRef}
        renderItem={(item: DiffItem) => renderDiffItem(ctx, item)}
        handleRef={props.listRef}
      />
    </div>
  )
}

/** The note beside the view menu: the diff's own note, else the rewritten-history note. */
function menuNote(pane: PaneState): string | null {
  const { store } = pane.w
  const path = pane.ctx.file.path
  const historyNote =
    (store.historyRewritten && store.changedSince.has(path) && REWRITTEN_NOTE) || null
  return pane.w.view.loaded.sinceNote ?? historyNote
}

function PaneHeader({ pane, props }: { pane: PaneState; props: Props }) {
  const { store, ui } = pane.w
  const { file } = props
  return (
    <FileHeader
      file={file}
      viewedFiles={store.viewedFiles}
      showChangedSince={store.changedSince.has(file.path) && ui.diffRange === 'since'}
      usesWithDef={pane.usesWithDef}
      menuNote={menuNote(pane)}
      onPeekDefinition={pane.nav.peekDefinition}
      onToggleRead={() => toggleFileRead(pane.w)}
    />
  )
}

/** Whether a test file shows only its header, until the reviewer asks for its diff. */
function useMinimizedTest(file: PrChangedFile, ui: UiStore) {
  const [diffAsked, setDiffAsked] = useState(false)
  const minimized = ui.minimizeTests && file.role === 'test' && !diffAsked
  return { minimized, showDiff: () => setDiffAsked(true) }
}

/** One file of the review stream: its header and its diff, scrolled by the stream. */
export function ReviewDiffPane(props: Props) {
  const listRef = useRef<VirtualDiffListHandle>(null)
  const pane = useReviewDiffPane(props, listRef)
  const test = useMinimizedTest(props.file, pane.w.ui)
  return (
    <div className="review-diff-pane" onClick={pane.ctx.drag.clearSelectionOnBackgroundClick}>
      <PaneHeader pane={pane} props={props} />
      {test.minimized ? (
        <Button size="sm" variant="ghost" onClick={test.showDiff}>
          Show diff
        </Button>
      ) : (
        <PaneDiffBody pane={pane} scrollRef={props.scrollRef} listRef={listRef} />
      )}
    </div>
  )
}
