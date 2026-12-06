import React from 'react'
import { ChevronDown, ChevronUp, TriangleAlert, UnfoldVertical } from 'lucide-react'
import { DiffSurface } from '@terminator/extension-ui'
import { MovedRow } from '../MovedRow'
import { FoldRow } from '../FoldRow'
import { EXPAND_STEP } from '../../../review/expand-gaps'
import type { DiffItem, MovedMark } from '../../../review/diff-items'
import type { DiffHunk, DiffLine } from '../../../schemas/git.schema'
import { plural } from '@terminator/extension-sdk'
import type { PaneContext } from './types'
import { laneAt, lineNotes } from './annotations'
import { unifiedSide, wordSpansFor } from './lines'
import { LineEntry } from './LineEntry'
import { hunkContextText, symbolFromHunkHeader } from '../../../review/hunk-header'

interface ExpandButtonProps {
  label: string
  disabled: boolean
  onClick: () => void
  children: React.ReactNode
}

type ItemOf<K extends DiffItem['kind']> = Extract<DiffItem, { kind: K }>

type ItemRenderers = {
  [K in DiffItem['kind']]: (ctx: PaneContext, item: ItemOf<K>) => React.ReactNode
}

/** One surface per list entry: a hunk with no lines draws only the caller's header row. */
function HeaderSurface(props: { header: string; children: React.ReactNode }) {
  return (
    <DiffSurface hunks={[{ header: props.header, lines: [] }]} hunkHeader={() => props.children} />
  )
}

/** A code line of the diff: its selection, lane, chip and notes, as the memoised entry takes them. */
interface UnifiedLineProps {
  ctx: PaneContext
  line: DiffLine
  /** Revealed from the file text, in a gap between hunks. */
  expanded: boolean
  moved: MovedMark | null
}

function UnifiedLine(props: UnifiedLineProps) {
  const { ctx, line, moved } = props
  const at = {
    ctx,
    lineNum: line.newLineNumber ?? line.oldLineNumber ?? 0,
    side: unifiedSide(line),
  }
  const before = moved?.isStart ? <MovedRowFor ctx={ctx} mark={moved} /> : null
  return (
    <LineEntry
      line={line}
      words={wordSpansFor(ctx.diff, line)}
      expanded={props.expanded}
      toHtml={ctx.toHtml}
      selected={ctx.drag.isLineSelected(at.lineNum, at.side)}
      selectionStart={ctx.drag.isSelectionStart(at.lineNum, at.side)}
      edge={laneAt(at)}
      chip={at.side === 'RIGHT' ? (ctx.lookups.chipsByLine.get(at.lineNum) ?? null) : null}
      onGutterMouseDown={ctx.drag.onGutterMouseDown}
      onRowMouseEnter={ctx.drag.onRowMouseEnter}
      notes={lineNotes(at)}
      before={before}
    />
  )
}

function ExpandButton(props: ExpandButtonProps) {
  return (
    <button
      aria-label={props.label}
      type="button"
      className="diff-gap-btn"
      disabled={props.disabled}
      title={props.label}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
}

function allLinesLabel(hidden: number | null): string {
  if (hidden == null) return 'Show all lines'
  return `Show all ${hidden} ${plural(hidden, 'line')}`
}

const STEP_BUTTONS = {
  below: { skipAt: 'top', label: `Show ${EXPAND_STEP} lines below`, Icon: ChevronDown },
  above: { skipAt: 'bottom', label: `Show ${EXPAND_STEP} lines above`, Icon: ChevronUp },
} as const

/** Reveals EXPAND_STEP more lines on one side of the gap; the file's edges have no such side. */
function StepButton(props: { ctx: PaneContext; gapKey: string; kind: 'above' | 'below' }) {
  const step = STEP_BUTTONS[props.kind]
  const { Icon } = step
  if (props.gapKey === step.skipAt) return null
  return (
    <ExpandButton
      label={step.label}
      disabled={props.ctx.gaps.fileText.status === 'loading'}
      onClick={() => props.ctx.gaps.expandGap(props.gapKey, props.kind)}
    >
      <Icon aria-hidden="true" />
    </ExpandButton>
  )
}

function UnchangedCount({ hidden }: { hidden: number | null }) {
  if (hidden == null) return null
  return (
    <span className="diff-gap-count">
      {hidden} unchanged {plural(hidden, 'line')}
    </span>
  )
}

/** A gap no bigger than one step opens in one go: a step and an "all" control would do the same. */
function ShowGapButton(props: { ctx: PaneContext; gapKey: string; hidden: number }) {
  const label = `Show ${props.hidden} unchanged ${plural(props.hidden, 'line')}`
  return (
    <ExpandButton
      label={label}
      disabled={props.ctx.gaps.fileText.status === 'loading'}
      onClick={() => props.ctx.gaps.expandGap(props.gapKey, 'all')}
    >
      <UnfoldVertical aria-hidden="true" />
      <span>{label}</span>
    </ExpandButton>
  )
}

function ExpandButtons(props: { ctx: PaneContext; gapKey: string; hidden: number | null }) {
  const { ctx, gapKey } = props
  const label = allLinesLabel(props.hidden)
  if (props.hidden != null && props.hidden <= EXPAND_STEP) {
    return <ShowGapButton ctx={ctx} gapKey={gapKey} hidden={props.hidden} />
  }
  return (
    <>
      <StepButton ctx={ctx} gapKey={gapKey} kind="below" />
      <UnchangedCount hidden={props.hidden} />
      <ExpandButton
        label={label}
        disabled={ctx.gaps.fileText.status === 'loading'}
        onClick={() => ctx.gaps.expandGap(gapKey, 'all')}
      >
        <UnfoldVertical aria-hidden="true" />
        <span>{label}</span>
      </ExpandButton>
      <StepButton ctx={ctx} gapKey={gapKey} kind="above" />
    </>
  )
}

function ExpanderContent(props: { ctx: PaneContext; gapKey: string; hidden: number | null }) {
  const { fileText, loadFileText } = props.ctx.gaps
  if (fileText.status === 'tooLarge') {
    return <span className="diff-gap-msg">This file is too large to expand here.</span>
  }
  if (fileText.status === 'error') {
    return (
      <>
        <span className="diff-gap-msg">{fileText.message}</span>
        <button type="button" className="diff-gap-btn" onClick={loadFileText}>
          Retry
        </button>
      </>
    )
  }
  return <ExpandButtons {...props} />
}

const GAP_LABEL = 'Unchanged lines'

function GapExpander(props: { ctx: PaneContext; gapKey: string; hidden: number | null }) {
  const { ctx, gapKey, hidden } = props
  const content = <ExpanderContent ctx={ctx} gapKey={gapKey} hidden={hidden} />
  return (
    <HeaderSurface header={gapKey}>
      <span role="group" aria-label={GAP_LABEL} className="diff-gap-row">
        {content}
      </span>
    </HeaderSurface>
  )
}

/** Where the hunk sits: "in <symbol>", else git's context text; the line ranges stay out of it. */
function HunkContext({ header }: { header: string }) {
  const symbol = symbolFromHunkHeader(header)
  if (symbol) {
    return (
      <>
        in <code>{symbol}</code>
      </>
    )
  }
  return hunkContextText(header)
}

function HunkViewedToggle(props: { ctx: PaneContext; header: string; viewed: boolean }) {
  const { ctx, header, viewed } = props
  return (
    <label className="rs-hunk-viewed">
      <input
        type="checkbox"
        checked={viewed}
        onChange={() => ctx.actions.toggleHunkViewed(ctx.head, ctx.file.path, header)}
      />
      Section viewed
    </label>
  )
}

function HunkBar(props: { ctx: PaneContext; hunk: DiffHunk; viewed: boolean }) {
  const { ctx, hunk, viewed } = props
  return (
    <div className="rs-hunk-bar">
      <span className="rs-hunk-bar__text">
        <HunkContext header={hunk.header} />
      </span>
      <HunkViewedToggle ctx={ctx} header={hunk.header} viewed={viewed} />
    </div>
  )
}

function PaneHunkHeader(props: { ctx: PaneContext; hunk: DiffHunk; viewed: boolean }) {
  return (
    <HeaderSurface header={props.hunk.header}>
      <HunkBar {...props} />
    </HeaderSurface>
  )
}

/** Where the moved block's other end is: its origin for a block moved here, else its destination. */
function otherEnd(mark: MovedMark): { path: string; line: number } {
  const { block } = mark
  if (mark.side === 'RIGHT') return { path: block.fromPath, line: block.fromLine }
  return { path: block.toPath, line: block.toLine }
}

function MovedRowFor(props: { ctx: PaneContext; mark: MovedMark }) {
  const { ctx, mark } = props
  const other = otherEnd(mark)
  return (
    <MovedRow
      symbol={mark.block.symbol}
      lineCount={mark.block.lineCount}
      otherPath={other.path}
      otherLine={other.line}
      direction={(mark.side === 'RIGHT' && 'here') || 'away'}
      expanded={mark.expanded}
      onToggleShow={() => ctx.actions.toggleMoved(mark.key)}
      onGoToOrigin={() => ctx.actions.goToPath(other.path)}
    />
  )
}

function FormattingNotice(props: { ctx: PaneContext; hiddenCount: number }) {
  const { ctx, hiddenCount } = props
  return (
    <div className="review-diff-formatting-notice">
      {hiddenCount} formatting-only {plural(hiddenCount, 'hunk')} hidden —{' '}
      <button
        className="review-diff-formatting-show-btn"
        onClick={ctx.actions.revealFormattingHunks}
      >
        show all
      </button>
    </div>
  )
}

function Hotspot(props: { message: string }) {
  const { message } = props
  return (
    <div className="complexity-hotspot-annotation" role="alert">
      <TriangleAlert aria-hidden="true" /> {message}
    </div>
  )
}

const ITEM_RENDERERS: ItemRenderers = {
  notice: (ctx, item) => <FormattingNotice ctx={ctx} hiddenCount={item.hiddenCount} />,
  'hunk-header': (ctx, item) => <PaneHunkHeader ctx={ctx} hunk={item.hunk} viewed={item.viewed} />,
  line: (ctx, item) => (
    <UnifiedLine ctx={ctx} line={item.line} moved={item.moved} expanded={false} />
  ),
  'gap-line': (ctx, item) => <UnifiedLine expanded ctx={ctx} line={item.line} moved={null} />,
  'gap-expander': (ctx, item) => (
    <GapExpander ctx={ctx} gapKey={item.gapKey} hidden={item.hidden} />
  ),
  hotspot: (_ctx, item) => <Hotspot message={item.message} />,
  fold: (ctx, item) => (
    <HeaderSurface header={item.key}>
      <FoldRow
        fold={item.fold}
        expanded={item.expanded}
        onToggleShow={() => ctx.actions.toggleFold(item.hunkIndex)}
        onGoToFirst={ctx.actions.goToPath}
      />
    </HeaderSurface>
  ),
}

/** One entry of the virtual list. */
export function renderDiffItem(ctx: PaneContext, item: DiffItem): React.ReactNode {
  const renderAs = ITEM_RENDERERS[item.kind] as (
    ctx: PaneContext,
    item: DiffItem
  ) => React.ReactNode
  return renderAs(ctx, item)
}
