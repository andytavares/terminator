import type { DiffLine } from '../../../schemas/git.schema'
import type { LineSelection } from '../../../stores/review-ui.store'
import type { FileDiff } from '../../../schemas/git.schema'
import type { ComposerAnchor, Side } from './types'
import { highlight } from '../../../utils/syntax'
import { pairReplacedLines, wordSpans, type Span } from './word-diff'

const HIGHLIGHT_CACHE_CAP = 20_000
const highlightCache = new Map<string, string>()

/** Highlighting is pure in (language, line); a row re-renders on every selection change. */
export function cachedHighlight(content: string, language: string | undefined): string {
  const key = `${language}\u0000${content}`
  let html = highlightCache.get(key)
  if (html === undefined) {
    html = highlight(content, language)
    if (highlightCache.size >= HIGHLIGHT_CACHE_CAP) highlightCache.clear()
    highlightCache.set(key, html)
  }
  return html
}

/** The line's number on `side`: the old file's on the left, the new file's on the right. */
function lineNumberOn(line: DiffLine, side: Side): number | null | undefined {
  if (side === 'LEFT') return line.oldLineNumber
  return line.newLineNumber
}

/** True when the line's number on the selection's side lies inside it. */
export function inSelection(line: DiffLine, sel: Omit<LineSelection, 'path'>): boolean {
  const n = lineNumberOn(line, sel.side)
  return n != null && n >= sel.startLine && n <= sel.endLine
}

/** A unified row's side: removed lines are on the left. */
export function unifiedSide(line: DiffLine): Side {
  if (line.type === 'remove') return 'LEFT'
  return 'RIGHT'
}

/** The start line of a range comment, or null for a single line. */
function rangeStart(sel: { startLine: number; endLine: number }): number | null {
  if (sel.startLine === sel.endLine) return null
  return sel.startLine
}

/** An empty composer on the selection's lines. */
export function commentAnchor(sel: LineSelection): ComposerAnchor {
  return {
    line: sel.endLine,
    startLine: rangeStart(sel),
    side: sel.side,
    initialBody: '',
    fromFindingId: null,
  }
}

const wordSpansByDiff = new WeakMap<FileDiff, Map<DiffLine, Span[]>>()

function collectWordSpans(diff: FileDiff): Map<DiffLine, Span[]> {
  const byLine = new Map<DiffLine, Span[]>()
  for (const { lines } of diff.hunks) {
    for (const [removed, added] of pairReplacedLines(lines)) {
      const spans = wordSpans(lines[removed].content, lines[added].content)
      byLine.set(lines[removed], spans.old)
      byLine.set(lines[added], spans.new)
    }
  }
  return byLine
}

/** The changed-word spans of a line in a replaced pair, worked out once per diff. */
export function wordSpansFor(diff: FileDiff | null, line: DiffLine): Span[] | undefined {
  if (!diff) return undefined
  let byLine = wordSpansByDiff.get(diff)
  if (!byLine) {
    byLine = collectWordSpans(diff)
    wordSpansByDiff.set(diff, byLine)
  }
  return byLine.get(line)
}
