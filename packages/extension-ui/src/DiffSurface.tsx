import React, { useMemo } from 'react'
import './extension-ui.css'

/** A run of a line's text, and whether it changed against the line it replaces. */
export interface DiffSurfaceSpan {
  text: string
  changed: boolean
}

/** One line of a diff. Plain data, so any source (git, ACP old and new text) can fill it. */
export interface DiffSurfaceLine {
  type: 'add' | 'remove' | 'context'
  content: string
  oldLineNumber: number | null
  newLineNumber: number | null
  /** The changed words of a replaced line, marked on top of its code. */
  words?: DiffSurfaceSpan[]
}

export interface DiffSurfaceHunk {
  /** Empty: no header row, so a virtual list can draw one line per surface. */
  header: string
  lines: DiffSurfaceLine[]
}

/** Who wrote it. A lane is a left edge, never a state. */
export type Lane = 'you' | 'agent' | 'people'
/** The colour of a line's 4px edge: a lane, or a blocking finding on the line. */
export type DiffSurfaceEdge = Lane | 'blocking'

type ToHtml = (code: string) => string

/** Extra props for a line's row: a class, `data-*` attributes, ARIA state, pointer handlers. */
export type DiffSurfaceRowProps = React.HTMLAttributes<HTMLTableRowElement> & {
  [attribute: `data-${string}`]: string | undefined
}

/** What a caller draws into the surface. Every slot is optional; none gives a read-only diff. */
interface DiffSurfaceSlots {
  /** Full-width row under the line, for its notes. */
  notesFor?: (line: DiffSurfaceLine) => React.ReactNode
  /** Full-width row above the line, such as a moved-block marker. */
  rowBefore?: (line: DiffSurfaceLine) => React.ReactNode
  /** Drawn in the line's number gutter, such as an add-comment button. */
  gutterAction?: (line: DiffSurfaceLine) => React.ReactNode
  edgeFor?: (line: DiffSurfaceLine) => DiffSurfaceEdge | undefined
  /** Replaces the header text of a hunk, such as a gap expander or a fold. */
  hunkHeader?: (hunk: DiffSurfaceHunk, index: number) => React.ReactNode
  /** Unified layout only: props merged onto the line's row, such as selection state. */
  lineProps?: (line: DiffSurfaceLine) => DiffSurfaceRowProps
}

export interface DiffSurfaceProps extends DiffSurfaceSlots {
  hunks: DiffSurfaceHunk[]
  /** Turns a line into HTML, for syntax highlighting. It must escape what it does not mark up.
   * Absent: plain, escaped text. The caller brings the highlighter. */
  toHtml?: ToHtml
  layout?: 'unified' | 'split'
  /** Row height: 20px comfortable, 18px compact. */
  density?: 'comfortable' | 'compact'
  /** Split layout only: the names of the old and new columns. */
  sideLabels?: [string, string]
}

interface RowContext {
  slots: DiffSurfaceSlots
  toHtml: ToHtml
  columns: number
}

function escapeHtml(code: string): string {
  return code
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// ── Word marks ────────────────────────────────────────────────────────────────

const HTML_UNIT = /<[^>]*>|&#?\w+;|[^<&]|&/gu

/** UTF-16 units a unit stands for in the span text: an entity is one character, an astral character two. */
function textWidth(unit: string): number {
  return unit.startsWith('&') && unit.length > 1 ? 1 : unit.length
}

function markBoundary(marking: boolean, wantMark: boolean, className: string): string {
  if (marking === wantMark) return ''
  return wantMark ? `<span class="${className}">` : '</span>'
}

/** Wraps the changed characters of the line's HTML in `<span class>`; a mark never spans a tag. */
function markChangedWords(html: string, spans: DiffSurfaceSpan[], className: string): string {
  const changedAt = spans.flatMap((span) => new Array<boolean>(span.text.length).fill(span.changed))
  let position = 0
  let marking = false
  let marked = ''
  for (const unit of html.match(HTML_UNIT) ?? []) {
    const isTag = unit.startsWith('<')
    const wantMark = !isTag && changedAt[position] === true
    marked += markBoundary(marking, wantMark, className) + unit
    marking = wantMark
    if (!isTag) position += textWidth(unit)
  }
  return marking ? `${marked}</span>` : marked
}

function codeHtml(line: DiffSurfaceLine, toHtml: ToHtml): string {
  const html = toHtml(line.content)
  if (!line.words) return html
  return markChangedWords(html, line.words, `tmui-diff__word--${line.type}`)
}

// ── Cells ─────────────────────────────────────────────────────────────────────

const SIGN: Record<DiffSurfaceLine['type'], string> = { add: '+', remove: '-', context: ' ' }

function hasContent(node: React.ReactNode): boolean {
  return node !== null && node !== undefined && node !== false && node !== ''
}

function EdgeCell({ line, ctx }: { line: DiffSurfaceLine; ctx: RowContext }) {
  const lane = ctx.slots.edgeFor?.(line)
  const className = lane ? `tmui-diff__edge tmui-diff__edge--${lane}` : 'tmui-diff__edge'
  return <td className={className} />
}

function NumberCell(props: { value: number | null; action?: React.ReactNode }) {
  return (
    <td className="tmui-diff__num">
      {props.value ?? ''}
      {props.action}
    </td>
  )
}

function SignAndCode({ line, ctx }: { line: DiffSurfaceLine; ctx: RowContext }) {
  const { toHtml } = ctx
  const html = useMemo(() => codeHtml(line, toHtml), [line, toHtml])
  return (
    <>
      <td className={`tmui-diff__sign tmui-diff__sign--${line.type}`}>{SIGN[line.type]}</td>
      <td className={`tmui-diff__code tmui-diff__code--${line.type}`}>
        <pre dangerouslySetInnerHTML={{ __html: html }} />
      </td>
    </>
  )
}

function WideRow(props: { node: React.ReactNode; columns: number; className: string }) {
  if (!hasContent(props.node)) return null
  return (
    <tr className={props.className}>
      <td colSpan={props.columns}>{props.node}</td>
    </tr>
  )
}

function HunkHeaderRow(props: { hunk: DiffSurfaceHunk; index: number; ctx: RowContext }) {
  const { hunk, index, ctx } = props
  const node = ctx.slots.hunkHeader ? ctx.slots.hunkHeader(hunk, index) : hunk.header
  return <WideRow node={node} columns={ctx.columns} className="tmui-diff__hunk" />
}

function NotesRow({ line, ctx }: { line: DiffSurfaceLine | null; ctx: RowContext }) {
  const node = line && ctx.slots.notesFor?.(line)
  return <WideRow node={node} columns={ctx.columns} className="tmui-diff__notes" />
}

function BeforeRow({ line, ctx }: { line: DiffSurfaceLine | null; ctx: RowContext }) {
  const node = line && ctx.slots.rowBefore?.(line)
  return <WideRow node={node} columns={ctx.columns} className="tmui-diff__before" />
}

// ── Unified layout ────────────────────────────────────────────────────────────

function UnifiedLine({ line, ctx }: { line: DiffSurfaceLine; ctx: RowContext }) {
  const action = ctx.slots.gutterAction?.(line)
  const onOldSide = line.type === 'remove'
  const { className, ...rowProps } = ctx.slots.lineProps?.(line) ?? {}
  const classes = `tmui-diff__line tmui-diff__line--${line.type}${className ? ` ${className}` : ''}`
  return (
    <>
      <BeforeRow line={line} ctx={ctx} />
      <tr {...rowProps} className={classes}>
        <EdgeCell line={line} ctx={ctx} />
        <NumberCell value={line.oldLineNumber} action={onOldSide ? action : undefined} />
        <NumberCell value={line.newLineNumber} action={onOldSide ? undefined : action} />
        <SignAndCode line={line} ctx={ctx} />
      </tr>
      <NotesRow line={line} ctx={ctx} />
    </>
  )
}

function UnifiedHunk(props: { hunk: DiffSurfaceHunk; index: number; ctx: RowContext }) {
  const { hunk, ctx } = props
  return (
    <>
      <HunkHeaderRow hunk={hunk} index={props.index} ctx={ctx} />
      {hunk.lines.map((line, li) => (
        <UnifiedLine key={li} line={line} ctx={ctx} />
      ))}
    </>
  )
}

// ── Split layout ──────────────────────────────────────────────────────────────

interface SplitPair {
  oldLine: DiffSurfaceLine | null
  newLine: DiffSurfaceLine | null
}

/** The lines of `type` starting at `start`. */
function runOf(lines: DiffSurfaceLine[], start: number, type: DiffSurfaceLine['type']) {
  const run: DiffSurfaceLine[] = []
  while (lines[start + run.length]?.type === type) run.push(lines[start + run.length])
  return run
}

/** Removed and added lines side by side, row by row; the longer side runs on alone.
 *  A context line sits on both sides. */
function splitPairs(lines: DiffSurfaceLine[]): SplitPair[] {
  const pairs: SplitPair[] = []
  let i = 0
  while (i < lines.length) {
    if (lines[i].type === 'context') {
      pairs.push({ oldLine: lines[i], newLine: lines[i++] })
      continue
    }
    const removes = runOf(lines, i, 'remove')
    const adds = runOf(lines, i + removes.length, 'add')
    const count = Math.max(removes.length, adds.length)
    for (let j = 0; j < count; j++) {
      pairs.push({ oldLine: removes[j] ?? null, newLine: adds[j] ?? null })
    }
    i += removes.length + adds.length
  }
  return pairs
}

function EmptySide() {
  return (
    <>
      <td className="tmui-diff__edge" />
      <td className="tmui-diff__num" />
      <td className="tmui-diff__sign" />
      <td className="tmui-diff__code tmui-diff__code--empty" />
    </>
  )
}

function SplitSide(props: { line: DiffSurfaceLine | null; side: 'old' | 'new'; ctx: RowContext }) {
  const { line, side, ctx } = props
  if (!line) return <EmptySide />
  const value = side === 'old' ? line.oldLineNumber : line.newLineNumber
  return (
    <>
      <EdgeCell line={line} ctx={ctx} />
      <NumberCell value={value} action={ctx.slots.gutterAction?.(line)} />
      <SignAndCode line={line} ctx={ctx} />
    </>
  )
}

function SplitRow({ pair, ctx }: { pair: SplitPair; ctx: RowContext }) {
  const { oldLine, newLine } = pair
  const second = newLine === oldLine ? null : newLine
  return (
    <>
      <BeforeRow line={oldLine} ctx={ctx} />
      <BeforeRow line={second} ctx={ctx} />
      <tr className="tmui-diff__line">
        <SplitSide line={oldLine} side="old" ctx={ctx} />
        <SplitSide line={newLine} side="new" ctx={ctx} />
      </tr>
      <NotesRow line={oldLine} ctx={ctx} />
      <NotesRow line={second} ctx={ctx} />
    </>
  )
}

function SplitHunk(props: { hunk: DiffSurfaceHunk; index: number; ctx: RowContext }) {
  const { hunk, ctx } = props
  return (
    <>
      <HunkHeaderRow hunk={hunk} index={props.index} ctx={ctx} />
      {splitPairs(hunk.lines).map((pair, pi) => (
        <SplitRow key={pi} pair={pair} ctx={ctx} />
      ))}
    </>
  )
}

// ── Surface ───────────────────────────────────────────────────────────────────

const UNIFIED_COLUMNS = ['edge', 'num', 'num', 'sign', 'code']
const SPLIT_COLUMNS = ['edge', 'num', 'sign', 'code', 'edge', 'num', 'sign', 'code']

function SideLabels({ labels }: { labels: [string, string] }) {
  return (
    <thead>
      <tr>
        <th colSpan={4}>{labels[0]}</th>
        <th colSpan={4}>{labels[1]}</th>
      </tr>
    </thead>
  )
}

function tableClassName(props: DiffSurfaceProps): string {
  const layout = props.layout ?? 'unified'
  const compact = props.density === 'compact' ? ' tmui-diff--compact' : ''
  return `tmui-diff tmui-diff--${layout}${compact}`
}

/** The rows of a diff, unified or split. Only `toHtml` or escaped text reaches the HTML.
 *  Columns have fixed widths, so surfaces stacked in a virtual list line up. */
export function DiffSurface(props: DiffSurfaceProps): React.JSX.Element {
  const { hunks, toHtml = escapeHtml, layout = 'unified', sideLabels, ...slots } = props
  const columns = layout === 'split' ? SPLIT_COLUMNS : UNIFIED_COLUMNS
  const ctx: RowContext = { slots, toHtml, columns: columns.length }
  const Hunk = layout === 'split' ? SplitHunk : UnifiedHunk
  return (
    <table className={tableClassName(props)}>
      <colgroup>
        {columns.map((column, ci) => (
          <col key={ci} className={`tmui-diff__col--${column}`} />
        ))}
      </colgroup>
      {layout === 'split' && sideLabels && <SideLabels labels={sideLabels} />}
      <tbody>
        {hunks.map((hunk, hi) => (
          <Hunk key={hi} hunk={hunk} index={hi} ctx={ctx} />
        ))}
      </tbody>
    </table>
  )
}

// ── Lane note ─────────────────────────────────────────────────────────────────

export interface LaneNoteProps {
  lane: Lane
  /** Who wrote it, and any state tag or title. */
  header: React.ReactNode
  children: React.ReactNode
  actions?: React.ReactNode
}

/** A note in a lane's colour: a 3px left edge; an agent's note is dashed, because it is private. */
export function LaneNote(props: LaneNoteProps): React.JSX.Element {
  return (
    <div role="note" className="tmui-lane-note" data-lane={props.lane}>
      <div className="tmui-lane-note__header">{props.header}</div>
      <div className="tmui-lane-note__body">{props.children}</div>
      {props.actions && <div className="tmui-lane-note__actions">{props.actions}</div>}
    </div>
  )
}
