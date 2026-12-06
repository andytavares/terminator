import React from 'react'
import { LaneNote, type DiffSurfaceEdge } from '@terminator/extension-ui'
import { InlineCommentThread } from '../InlineCommentThread'
import { RichContent } from '../RichContent'
import { CommentComposer } from '../CommentComposer'
import { AgentNote } from '../AgentNote'
import { SelectionBar } from '../SelectionBar'
import type { DraftComment, Thread } from '../../../schemas/pr-review.schema'
import type { LineSelection } from '../../../stores/review-ui.store'
import type { ComposerAnchor, PaneContext, Side } from './types'
import { commentAnchor } from './lines'

interface LineRef {
  ctx: PaneContext
  lineNum: number
  side: Side
}

/** The selection ending on this line, once the drag is over. */
function selectionEndingAt(props: LineRef): LineSelection | null {
  const { ctx, lineNum, side } = props
  const sel = ctx.selection
  if (!sel || sel.path !== ctx.file.path || sel.side !== side) return null
  if (sel.endLine !== lineNum || ctx.drag.dragPreview !== null) return null
  return sel
}

/** The draft open on this line: the one asked for, else one on the selection ending here.
 *  A selection over revealed lines gets none, because GitHub cannot comment there. */
function draftAnchorAt(props: LineRef): ComposerAnchor | null {
  const { ctx, lineNum, side } = props
  const anchor = ctx.annot.composerAnchor
  if (anchor) return anchor.line === lineNum && anchor.side === side ? anchor : null
  const sel = selectionEndingAt(props)
  if (!sel || ctx.gaps.selectionTouchesRevealed(sel)) return null
  return commentAnchor(sel)
}

function composerOpenAt(props: LineRef): boolean {
  return draftAnchorAt(props) !== null
}

/** True when the line has a composer, a thread, an agent finding or a draft. */
function hasAnnotations(at: LineRef): boolean {
  const { lookups } = at.ctx
  const { lineNum, side } = at
  return (
    composerOpenAt(at) ||
    lookups.threadsForLine(lineNum, side).length > 0 ||
    lookups.findingsForLine(lineNum, side).length > 0 ||
    lookups.draftsForLine(lineNum, side).length > 0
  )
}

type LineRange = Pick<LineSelection, 'startLine' | 'endLine' | 'side'>

function linesScope(ctx: PaneContext, range: LineRange) {
  const { startLine, endLine, side } = range
  return { kind: 'lines' as const, path: ctx.file.path, startLine, endLine, side, chapter: null }
}

function rangeOf(anchor: ComposerAnchor): LineRange {
  return { startLine: anchor.startLine ?? anchor.line, endLine: anchor.line, side: anchor.side }
}

function OpenComposer(props: { ctx: PaneContext; anchor: ComposerAnchor }) {
  const { ctx, anchor } = props
  const { actions } = ctx
  const scope = linesScope(ctx, rangeOf(anchor))
  const close = () => {
    ctx.annot.closeComposer()
    actions.clearSelection()
  }
  return (
    <CommentComposer
      repoRoot={ctx.repoRoot}
      prNumber={ctx.pr.number}
      commitId={ctx.pr.headSHA}
      path={ctx.file.path}
      line={anchor.line}
      startLine={anchor.startLine ?? undefined}
      side={anchor.side}
      initialBody={anchor.initialBody}
      fromFindingId={anchor.fromFindingId}
      onSubmitted={close}
      onCancel={close}
      onAskAgent={() => actions.openAgentPanel(scope, 'review')}
      onExplain={() => actions.openAgentPanel(scope, 'explain', true)}
    />
  )
}

function ThreadWithReply(props: { ctx: PaneContext; thread: Thread }) {
  const { ctx, thread } = props
  const { annot } = ctx
  const replied = () => {
    annot.setReplyTarget(null)
    ctx.actions.refreshComments()
  }
  return (
    <>
      <InlineCommentThread
        thread={thread}
        onReply={(tid) =>
          annot.setReplyTarget({ threadId: tid, inReplyToId: thread.comments[0].id })
        }
      />
      {annot.replyTarget?.threadId === thread.id && (
        <CommentComposer
          repoRoot={ctx.repoRoot}
          prNumber={ctx.pr.number}
          inReplyToId={annot.replyTarget.inReplyToId}
          onSubmitted={replied}
          onCancel={() => annot.setReplyTarget(null)}
        />
      )}
    </>
  )
}

function editDraftComment(ctx: PaneContext, draft: DraftComment): void {
  const next = prompt('Edit draft', draft.body)
  if (next != null) ctx.actions.updateDraft(ctx.head, draft.id, next)
}

function PendingDraft(props: { ctx: PaneContext; draft: DraftComment }) {
  const { ctx, draft } = props
  const actions = (
    <>
      <button type="button" className="rs-btn" onClick={() => editDraftComment(ctx, draft)}>
        Edit
      </button>
      <button
        type="button"
        className="rs-btn"
        onClick={() => ctx.actions.removeDraft(ctx.head, draft.id)}
      >
        Delete
      </button>
    </>
  )
  return (
    <LaneNote lane="you" header="Pending · sent when you submit your review" actions={actions}>
      <RichContent>{draft.body}</RichContent>
    </LaneNote>
  )
}

/** The annotations for one line and side: composer, threads, agent notes, drafts. */
function AnnotationContent(at: LineRef) {
  const { ctx, lineNum, side } = at
  const { lookups } = ctx
  const anchor = draftAnchorAt(at)
  return (
    <>
      {anchor && <OpenComposer ctx={ctx} anchor={anchor} />}
      {lookups.threadsForLine(lineNum, side).map((thread) => (
        <ThreadWithReply key={thread.id} ctx={ctx} thread={thread} />
      ))}
      {lookups.findingsForLine(lineNum, side).map((f) => (
        <AgentNote key={f.id} severity={f.severity} body={f.body} />
      ))}
      {lookups.draftsForLine(lineNum, side).map((d) => (
        <PendingDraft key={d.id} ctx={ctx} draft={d} />
      ))}
    </>
  )
}

function FloatBar(props: { ctx: PaneContext; sel: LineSelection }) {
  const { ctx } = props
  const scope = linesScope(ctx, props.sel)
  return (
    <SelectionBar
      onAskAgent={() => ctx.actions.openAgentPanel(scope, 'review')}
      onExplain={() => ctx.actions.openAgentPanel(scope, 'explain', true)}
    />
  )
}

/** A selection that touches revealed lines cannot hold a draft, so the agent actions sit under
 *  its last line instead. */
function barAt(props: LineRef): LineSelection | null {
  const sel = selectionEndingAt(props)
  if (!sel || props.ctx.annot.composerAnchor !== null) return null
  return props.ctx.gaps.selectionTouchesRevealed(sel) ? sel : null
}

/** Under a line: the float bar for a selection ending there, then the line's annotations.
 *  Null when it has neither, so the memoised line entry skips rendering. */
export function lineNotes(at: LineRef): React.ReactNode {
  const sel = barAt(at)
  const annotated = hasAnnotations(at)
  if (!sel && !annotated) return null
  return (
    <div className="rs-hunk-anchor">
      {sel && <FloatBar ctx={at.ctx} sel={sel} />}
      {annotated && <AnnotationContent ctx={at.ctx} lineNum={at.lineNum} side={at.side} />}
    </div>
  )
}

/** Whether the line holds something of yours: the selection, the open composer or a draft. */
function yoursAt(at: LineRef): boolean {
  const { ctx, lineNum, side } = at
  return (
    ctx.drag.isLineSelected(lineNum, side) ||
    composerOpenAt(at) ||
    ctx.lookups.draftsForLine(lineNum, side).length > 0
  )
}

/** The line's 4px edge: a must-fix finding blocks, then your work, the agent's, other people's. */
export function laneAt(at: LineRef): DiffSurfaceEdge | undefined {
  const { lookups } = at.ctx
  const findings = lookups.findingsForLine(at.lineNum, at.side)
  const threadLane = lookups.threadLaneAt(at.lineNum, at.side)
  if (findings.some((finding) => finding.severity === 'must-fix')) return 'blocking'
  if (yoursAt(at) || threadLane === 'you') return 'you'
  if (findings.length > 0) return 'agent'
  return threadLane
}
