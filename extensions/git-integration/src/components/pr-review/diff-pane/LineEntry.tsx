import React, { memo } from 'react'
import { Plus } from 'lucide-react'
import { DiffSurface, type DiffSurfaceEdge } from '@terminator/extension-ui'
import type { DiffLine } from '../../../schemas/git.schema'
import { unifiedSide } from './lines'
import type { GutterChip } from './line-lookups'
import type { Side } from './types'
import type { Span } from './word-diff'

/** What a line entry shows. It is memoised, so callers pass primitives, stable callbacks, and
 *  null for a line with no notes and no moved marker. */
interface LineEntryProps {
  line: DiffLine
  words: Span[] | undefined
  expanded: boolean
  toHtml: (code: string) => string
  selected: boolean
  /** The first line of the selection, the one row that keeps the comment button shown. */
  selectionStart: boolean
  edge: DiffSurfaceEdge | undefined
  chip: GutterChip | null
  onGutterMouseDown: (e: React.MouseEvent, lineNum: number, side: Side) => void
  onRowMouseEnter: (lineNum: number, side: Side) => void
  notes: React.ReactNode
  before: React.ReactNode
}

function rowClassName(props: LineEntryProps): string {
  const classes = [
    props.expanded && 'rs-line--expanded',
    props.selected && 'rs-line--selected',
    props.selectionStart && 'rs-line--selection-start',
  ]
  return classes.filter(Boolean).join(' ')
}

function GutterButton(props: LineEntryProps & { lineNum: number; side: Side }) {
  const { lineNum, side, chip } = props
  return (
    <>
      {chip && <span className={`rs-gutter-chip rs-gutter-chip--${chip.kind}`}>{chip.label}</span>}
      <button
        className="diff-gutter-btn"
        aria-label="Add comment"
        onMouseDown={(e) => props.onGutterMouseDown(e, lineNum, side)}
      >
        <Plus aria-hidden="true" />
      </button>
    </>
  )
}

/** One code line of the review: a one-line DiffSurface with the review's gutter, lane and notes. */
export const LineEntry = memo(function LineEntry(props: LineEntryProps) {
  const { line } = props
  const lineNum = line.newLineNumber ?? line.oldLineNumber ?? 0
  const side = unifiedSide(line)
  return (
    <DiffSurface
      hunks={[{ header: '', lines: [{ ...line, words: props.words }] }]}
      toHtml={props.toHtml}
      edgeFor={() => props.edge}
      gutterAction={() => <GutterButton {...props} lineNum={lineNum} side={side} />}
      notesFor={() => props.notes}
      rowBefore={() => props.before}
      lineProps={() => ({
        className: rowClassName(props),
        'aria-selected': props.selected,
        'data-expanded': props.expanded ? 'true' : undefined,
        'data-new-line': line.newLineNumber?.toString(),
        'data-old-line': line.oldLineNumber?.toString(),
        onMouseEnter: () => props.onRowMouseEnter(lineNum, side),
      })}
    />
  )
})
