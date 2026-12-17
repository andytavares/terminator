import React, { useEffect, useRef, useState } from 'react'
import {
  Button,
  IconButton,
  RelativeTime,
  StateTag,
  Tab,
  TabList,
  TabPanel,
  TabsRoot,
} from '@terminator/extension-ui'
import { DecisionBar } from './DecisionBar'
import { Composer } from './Composer'
import { ExternalLink, RefreshCw } from 'lucide-react'
import { plural } from '@terminator/extension-sdk'
import { usePrReviewStore } from '../../stores/pr-review.store'
import { useLoadIssueComments } from '../../hooks/usePrReview'
import { usePaneWidth } from '../../hooks/usePaneWidth'
import { githubAPI } from '../../api/github'
import { mergeFlowAPI } from '../../api/merge-flow'
import { RichContent } from './RichContent'
import { OverviewSummary, useSummary, type Summary } from './OverviewSummary'
import {
  MergeStackButton,
  RevertButton,
  useRevert,
  useStackMerge,
  useStackPlan,
} from './MergeStack'
import { ReadinessStrip, type ReadinessBranch } from './ReadinessStrip'
import { ReviewPlan } from './ReviewPlan'
import { useReviewGuide } from '../../hooks/useReviewGuide'
import { PropertiesRail } from './PropertiesRail'
import { overviewTotals } from './overview-signals'
import { ReviewEffortText } from './ReviewEffortText'
import './pr-overview.css'
import type { PrReviewDetail, IssueComment } from '../../schemas/pr-review.schema'
import { choose } from '../text'
import { checkState } from '../../review/review-state'

interface Props {
  repoRoot: string
  pr: PrReviewDetail
  sessionStatus: 'not-started' | 'in-progress' | 'paused'
  onStartReview: (chapterId?: string) => void
  onClose: () => void
  onRefresh?: () => Promise<void>
  onPopOut?: () => void
  onStartMergeFlow?: (worktreePath: string) => void
}

type SessionStatus = Props['sessionStatus']

const START_LABEL: Record<SessionStatus, string> = {
  'not-started': 'Start review',
  'in-progress': 'Continue review',
  paused: 'Resume review',
}

/** "Start review", or "Resume review · 3 of 9 viewed" for a review already under way. */
function startLabel(status: SessionStatus, viewedCount: number, totalFiles: number): string {
  const base = START_LABEL[status]
  if (status === 'not-started' || totalFiles === 0) return base
  return `${base} · ${viewedCount} of ${totalFiles} viewed`
}

function isRequestedOf(pr: PrReviewDetail, login: string | null): boolean {
  if (!login) return false
  return Boolean(pr.requestedReviewers?.includes(login) || pr.assigneeLogins?.includes(login))
}

/** `> `-quoted text to reply under, with a blank line for the answer. */
function quoteForReply(body: string): string {
  const quoted = body
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')
  return `${quoted}\n\n`
}

/** A flag that is set while `action` runs. */
function useBusyFlag() {
  const [busy, setBusy] = useState(false)
  const runWhileBusy = async (action: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await action()
    } finally {
      setBusy(false)
    }
  }
  return { busy, run: runWhileBusy }
}

/** Like useBusyFlag, and keeps the problem `action` reports, or the error it throws. */
function useBusyAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const runReportingError = async (action: () => Promise<string | null>) => {
    setBusy(true)
    setError(null)
    try {
      setError(await action())
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run: runReportingError }
}

async function updateBranchFromBase(props: Props): Promise<string | null> {
  const result = await githubAPI.prUpdateBranch(props.repoRoot, props.pr.number)
  if (result && typeof result === 'object' && 'error' in result) {
    return String((result as { error: string }).error)
  }
  await props.onRefresh?.()
  return null
}

/** Merges the base into a worktree of the PR's branch and opens the merge flow on its conflicts. */
async function resolveConflicts(props: Props): Promise<string | null> {
  const { repoRoot, pr } = props
  const { path: worktreePath } = await window.electronAPI.git.suggestWorktreePath(
    repoRoot,
    pr.headRefName
  )
  const mergeResult = await mergeFlowAPI.preparePrWorktree({
    repoRoot,
    worktreePath,
    headRefName: pr.headRefName,
    baseRefName: pr.baseRefName,
  })
  if ('error' in mergeResult) return `Could not prepare merge: ${mergeResult.error}`
  if (!mergeResult.hasConflicts) return 'No conflicts found — the PR may already be clean.'
  props.onStartMergeFlow?.(worktreePath)
  return null
}

function useOverviewActions(props: Props, loadIssueComments: (prNumber: number) => Promise<void>) {
  const refresh = useBusyFlag()
  const markReady = useBusyFlag()
  const update = useBusyAction()
  const merge = useBusyAction()
  const { repoRoot, pr, onRefresh } = props
  const plan = useStackPlan(repoRoot, pr)
  const stackMerge = useStackMerge(props)
  const revert = useRevert(repoRoot, pr)
  return {
    plan,
    stackMerge,
    revert,
    refresh,
    markReady,
    update,
    merge,
    handleRefresh: () =>
      refresh.run(() => Promise.all([onRefresh?.(), loadIssueComments(pr.number)])),
    handleMarkReady: () =>
      markReady.run(async () => {
        await githubAPI.prMarkReady(repoRoot, pr.number)
        await onRefresh?.()
      }),
    handleUpdateBranch: () => update.run(() => updateBranchFromBase(props)),
    handleResolveConflicts: () => merge.run(() => resolveConflicts(props)),
  }
}

type OverviewActions = ReturnType<typeof useOverviewActions>

/** Posts the comment to the PR's conversation, then reloads it; throws what GitHub refused. */
async function postPullRequestComment(props: Props, body: string): Promise<void> {
  const result = await githubAPI.prIssueCommentAdd({
    repoRoot: props.repoRoot,
    prNumber: props.pr.number,
    body,
  })
  if ('error' in result) throw new Error((result as { error: string }).error)
}

/** The discussion's comment box: its text, tab, sending state and the reply-by-quoting action. */
function useIssueComment(props: Props, loadIssueComments: (prNumber: number) => Promise<void>) {
  const [commentBody, setCommentBody] = useState('')
  const send = useBusyAction()
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const handleCommentSubmit = async () => {
    if (!commentBody.trim()) return
    await send.run(async () => {
      await postPullRequestComment(props, commentBody)
      setCommentBody('')
      await loadIssueComments(props.pr.number)
      return null
    })
  }
  const handleReply = (comment: IssueComment) => {
    setCommentBody(quoteForReply(comment.body))
    setTimeout(() => focusAtEnd(composerRef.current), 0)
  }
  const box = {
    commentBody,
    setCommentBody,
    submitting: send.busy,
    commentError: send.error,
    handleCommentSubmit,
    handleReply,
  }
  return { box, composerRef }
}

type IssueCommentBox = ReturnType<typeof useIssueComment>['box']
type ComposerRef = React.RefObject<HTMLTextAreaElement | null>

function focusAtEnd(box: HTMLTextAreaElement | null): void {
  box?.focus()
  const len = box?.value.length ?? 0
  box?.setSelectionRange(len, len)
}
function DiscussionComposer({
  box,
  composerRef,
}: {
  box: IssueCommentBox
  composerRef: ComposerRef
}) {
  return (
    <div className="pr-issue-composer">
      <Composer
        value={box.commentBody}
        onChange={box.setCommentBody}
        onSubmit={box.handleCommentSubmit}
        submitLabel={choose(box.submitting, 'Submitting…', 'Comment')}
        hint="Posted to the conversation now"
        busy={box.submitting}
        error={box.commentError}
        textareaRef={composerRef}
      />
    </div>
  )
}

interface HeaderProps {
  props: Props
  actions: OverviewActions
  label: string
}

const STATE_LABEL = { merged: 'Merged', closed: 'Closed', draft: 'Draft', open: 'Open' } as const

/** What the pill says: a merged or closed pull request is that, whatever its draft flag. */
function stateOf(pr: PrReviewDetail): keyof typeof STATE_LABEL {
  if (pr.state === 'merged' || pr.state === 'closed') return pr.state
  return choose(pr.isDraft, 'draft', 'open')
}

function ReviewActions({ props, actions, label }: HeaderProps) {
  if (props.pr.state === 'merged') return <RevertButton revert={actions.revert} />
  return (
    <>
      {props.pr.isDraft && (
        <Button variant="ghost" onClick={actions.handleMarkReady} disabled={actions.markReady.busy}>
          {choose(actions.markReady.busy, 'Marking ready…', 'Mark as ready')}
        </Button>
      )}
      {actions.plan && <MergeStackButton plan={actions.plan} merge={actions.stackMerge} />}
      <Button variant="primary" onClick={() => props.onStartReview()}>
        {label}
      </Button>
    </>
  )
}

function IconActions({ props, actions }: Omit<HeaderProps, 'label'>) {
  const { refresh } = actions
  return (
    <>
      <IconButton
        icon={RefreshCw}
        className={choose(refresh.busy, 'pr-refresh-btn--spinning', undefined)}
        onClick={actions.handleRefresh}
        disabled={refresh.busy}
        label="Reload pull request"
      />
      {props.onPopOut && (
        <IconButton icon={ExternalLink} label="Open in focused window" onClick={props.onPopOut} />
      )}
    </>
  )
}

function OverviewHeader(header: HeaderProps) {
  const { pr } = header.props
  const state = stateOf(pr)
  return (
    <DecisionBar
      title={pr.title}
      prNumber={pr.number}
      states={
        <>
          <StateTag state="neutral" label={STATE_LABEL[state]} />
          <ReviewEffortText size={overviewTotals(pr)} />
        </>
      }
      branch={`${pr.headRefName} → ${pr.baseRefName}`}
      actions={
        <>
          <IconActions props={header.props} actions={header.actions} />
          <span className="pr-overview-review-actions">
            <ReviewActions {...header} />
          </span>
        </>
      }
      onClose={header.props.onClose}
      closeLabel="Close"
    />
  )
}

/** "3 files change, +85 −32, in 1 chapter.": the size of the change, as the page's headline. */
function OverviewHeadline({ pr }: { pr: PrReviewDetail }) {
  const { fileCount, additions, deletions } = overviewTotals(pr)
  const chapters = pr.chapters.length
  return (
    <p className="pr-overview-headline">
      {fileCount.toLocaleString('en-US')} {plural(fileCount, 'file')} change, +
      {additions.toLocaleString('en-US')} −{deletions.toLocaleString('en-US')}, in {chapters}{' '}
      {plural(chapters, 'chapter')}.
    </p>
  )
}

/** Narrow panes move the review actions here (see pr-overview.css); the header hides its copy. */
function OverviewFooter(footer: HeaderProps) {
  return (
    <footer className="pr-overview-footer" role="group" aria-label="Review actions">
      <ReviewActions {...footer} />
    </footer>
  )
}

interface ReadingProps {
  text: string
  /** The class of the box that holds the text; the clamp class is added to it. */
  className: string
  /** The button that lifts the clamp: "Show full description". */
  expandLabel: string
}

/** The clamp, and the fade at its foot only when the text runs past it. */
function readingClass(className: string, expanded: boolean, overflows: boolean): string {
  if (expanded) return className
  const fade = choose(overflows, ' pr-overview-reading--overflows', '')
  return `${className} pr-overview-reading--clamped${fade}`
}

/** Text clamped to its stylesheet's height, with a button to read it all when it overflows. */
function Reading({ text, className, expandLabel }: ReadingProps) {
  const [expanded, setExpanded] = useState(false)
  const [overflows, setOverflows] = useState(false)
  const readingRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = readingRef.current
    if (!expanded && element) setOverflows(element.scrollHeight > element.clientHeight)
  }, [expanded, text])
  return (
    <>
      <div
        ref={readingRef}
        className={readingClass(className, expanded, overflows)}
        data-testid="reading"
      >
        <RichContent>{text}</RichContent>
      </div>
      {(expanded || overflows) && (
        <Button variant="ghost" size="sm" onClick={() => setExpanded(!expanded)}>
          {choose(expanded, 'Show less', expandLabel)}
        </Button>
      )}
    </>
  )
}

type CheckState = NonNullable<PrReviewDetail['statusChecks']>[number]['state']

const CHECK_WORDS: Record<CheckState, string> = {
  pass: 'Passed',
  fail: 'Failed',
  pending: 'Running',
  skipped: 'Skipped',
  unknown: 'Unknown',
}

/** Each check on its own hairline row: a dot for its state, then its name. */
function ChecksSection({ pr }: { pr: PrReviewDetail }) {
  const checks = pr.statusChecks ?? []
  if (checks.length === 0) return null
  return (
    <section className="pr-overview-section">
      <div className="pr-overview-section-head">
        <h2>Checks</h2>
        <span className="pr-overview-byline">{checks.length}</span>
      </div>
      <ul className="pr-overview-checks" aria-label="Checks">
        {checks.map((check) => (
          <li key={check.name}>
            <span
              className="rd-dot"
              data-state={checkState(check.state)}
              role="img"
              aria-label={CHECK_WORDS[check.state]}
            />
            {check.name}
          </li>
        ))}
      </ul>
    </section>
  )
}

function DescriptionSection({ pr }: { pr: PrReviewDetail }) {
  return (
    <section className="pr-overview-section">
      <div className="pr-overview-section-head">
        <h2>Description</h2>
        {pr.body && <span className="pr-overview-byline">{pr.author} wrote</span>}
      </div>
      {!pr.body && <p className="pr-overview-no-desc">No description provided.</p>}
      {pr.body && (
        <Reading
          text={pr.body}
          className="pr-overview-reading"
          expandLabel="Show full description"
        />
      )}
    </section>
  )
}

interface OverviewBodyProps {
  repoRoot: string
  pr: PrReviewDetail
  comments: IssueComment[]
  box: IssueCommentBox
  composerRef: ComposerRef
  onStartReview: Props['onStartReview']
}

/** The change: Brief, review plan and description, a rule between each. */
function ChangeContent(props: OverviewBodyProps & { summary: Summary }) {
  const { pr, summary } = props
  const { viewedFiles } = usePrReviewStore()
  const guide = useReviewGuide(props.repoRoot, pr)
  return (
    <div className="pr-overview-column pr-overview-column--change">
      <OverviewSummary subject={{ kind: 'description', body: pr.body }} summary={summary} />
      <ReviewPlan
        chapters={pr.chapters}
        guide={guide}
        viewedFiles={viewedFiles}
        onStartAt={props.onStartReview}
      />
      <DescriptionSection pr={pr} />
      <ChecksSection pr={pr} />
    </div>
  )
}

type CommentProps = { comment: IssueComment; onReply: (comment: IssueComment) => void }

function IssueCommentHeader({ comment, onReply }: CommentProps) {
  return (
    <div className="pr-issue-comment-header">
      <strong className="inline-comment-author">{comment.author}</strong>
      <time className="inline-comment-time" dateTime={comment.createdAt}>
        <RelativeTime value={comment.createdAt} />
      </time>
      <Button variant="ghost" size="sm" onClick={() => onReply(comment)}>
        Reply
      </Button>
    </div>
  )
}

function IssueCommentItem(props: CommentProps) {
  const { comment } = props
  return (
    <div className="pr-issue-comment">
      <img
        src={comment.authorAvatarUrl}
        alt={comment.author}
        className="pr-issue-comment-avatar"
        width={26}
        height={26}
      />
      <div>
        <IssueCommentHeader {...props} />
        <Reading
          text={comment.body}
          className="pr-issue-comment-body"
          expandLabel="Show full comment"
        />
      </div>
    </div>
  )
}

/** How many of the latest comments show before "Show N earlier comments". */
const LATEST_COMMENTS = 3

/** The latest comments, oldest first, behind one row that shows the earlier ones. */
function CommentTimeline({
  comments,
  onReply,
}: {
  comments: IssueComment[]
  onReply: CommentProps['onReply']
}) {
  const [showEarlier, setShowEarlier] = useState(false)
  const earlier = choose(showEarlier, 0, Math.max(0, comments.length - LATEST_COMMENTS))
  if (comments.length === 0) return null
  return (
    <div>
      {earlier > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="pr-issue-earlier"
          onClick={() => setShowEarlier(true)}
        >
          Show {earlier} earlier {plural(earlier, 'comment')}
        </Button>
      )}
      <div className="pr-issue-comment-list">
        {comments.slice(earlier).map((comment) => (
          <IssueCommentItem key={comment.id} comment={comment} onReply={onReply} />
        ))}
      </div>
    </div>
  )
}

/** The discussion as a timeline. Its Brief sits above it, compact, so it never hides the thread. */
function DiscussionContent(props: OverviewBodyProps & { summary: Summary }) {
  const { comments, box } = props
  return (
    <div className="pr-overview-column">
      <OverviewSummary subject={{ kind: 'discussion', comments }} summary={props.summary} />
      <CommentTimeline comments={comments} onReply={box.handleReply} />
      <DiscussionComposer box={box} composerRef={props.composerRef} />
    </div>
  )
}

type OverviewTab = 'change' | 'discussion' | 'properties'

function DiscussionTab({ count }: { count: number }) {
  return (
    <Tab id="discussion" accessibleName={`Discussion, ${count}`}>
      Discussion <span className="tmui-tabs__count">· {count}</span>
    </Tab>
  )
}

/** Change and Discussion, one at a time, and Properties while the pane is too narrow for the
 *  rail. Each summary lives here, so it outlasts a tab switch and goes with the overview. */
function OverviewTabs(props: OverviewBodyProps & { narrow: boolean }) {
  const [chosen, setTab] = useState<OverviewTab>('change')
  const tab = choose(chosen === 'properties' && !props.narrow, 'change', chosen)
  const descriptionSummary = useSummary(props.repoRoot, props.pr.number)
  const discussionSummary = useSummary(props.repoRoot, props.pr.number)
  return (
    <div className="pr-overview-main">
      <TabsRoot selectedId={tab} onSelect={setTab}>
        <TabList label="Pull request sections" className="pr-overview-tabs">
          <Tab id="change">Change</Tab>
          <DiscussionTab count={props.comments.length} />
          {props.narrow && <Tab id="properties">Properties</Tab>}
        </TabList>
        <TabPanel id="change" className="pr-overview-tab-panel">
          <ChangeContent {...props} summary={descriptionSummary} />
        </TabPanel>
        <TabPanel id="discussion" className="pr-overview-tab-panel">
          <DiscussionContent {...props} summary={discussionSummary} />
        </TabPanel>
        <TabPanel id="properties" className="pr-overview-tab-panel">
          <PropertiesRail pr={props.pr} />
        </TabPanel>
      </TabsRoot>
    </div>
  )
}

/** The narrowest pane that draws the rail beside the tabs; narrower, the rail is the Properties
 *  tab. pr-overview.css switches its grid at the same width. */
const RAIL_MIN_PANE_WIDTH = 900

/** The tabs, and the rail beside them while the pane is wide enough. The body spans the
 *  overview's width, so it measures what the `pr-overview` container query measures. */
function OverviewBody(props: OverviewBodyProps) {
  const { paneRef, width } = usePaneWidth()
  const narrow = width !== null && width < RAIL_MIN_PANE_WIDTH
  return (
    <div className="pr-overview-body" ref={paneRef}>
      <OverviewTabs {...props} narrow={narrow} />
      {!narrow && <PropertiesRail pr={props.pr} />}
    </div>
  )
}

/** Loads the pull request's conversation when it opens and when another pull request replaces it. */
function useLoadOnOpen(load: (prNumber: number) => Promise<void>, prNumber: number) {
  useEffect(() => {
    load(prNumber)
  }, [load, prNumber])
}

function branchOf(actions: OverviewActions): ReadinessBranch {
  return {
    updating: actions.update.busy,
    resolving: actions.merge.busy,
    error: actions.update.error ?? actions.merge.error,
    onUpdate: actions.handleUpdateBranch,
    onResolve: actions.handleResolveConflicts,
  }
}

function PrStatusStrip({ pr, actions }: { pr: PrReviewDetail; actions: OverviewActions }) {
  const { currentUserLogin } = usePrReviewStore()
  return (
    <ReadinessStrip
      pr={pr}
      youAreRequested={isRequestedOf(pr, currentUserLogin)}
      branch={branchOf(actions)}
      stack={actions.plan}
      notice={actions.stackMerge.message ?? actions.revert.message}
    />
  )
}

export function PrOverviewPanel(props: Props) {
  const { repoRoot, pr } = props
  const { viewedFiles, issueComments } = usePrReviewStore()
  const loadIssueComments = useLoadIssueComments(repoRoot)
  const actions = useOverviewActions(props, loadIssueComments)
  const { box, composerRef } = useIssueComment(props, loadIssueComments)
  useLoadOnOpen(loadIssueComments, pr.number)
  const label = startLabel(props.sessionStatus, viewedFiles.size, overviewTotals(pr).fileCount)
  return (
    <div className="pr-overview">
      <OverviewHeader props={props} actions={actions} label={label} />
      <OverviewHeadline pr={pr} />
      <PrStatusStrip pr={pr} actions={actions} />
      <OverviewBody
        key={pr.number}
        repoRoot={repoRoot}
        pr={pr}
        comments={issueComments}
        box={box}
        composerRef={composerRef}
        onStartReview={props.onStartReview}
      />
      <OverviewFooter props={props} actions={actions} label={label} />
    </div>
  )
}
