import React, { useCallback } from 'react'
import { DiffSurface, linesFromTexts } from '@terminator/extension-ui'
import type { DiffSurfaceLine, Lane } from '@terminator/extension-ui'
import type { ConflictBlock, GitAuthor } from '../../schemas/merge-flow.schema'
import { extensionOfBlock, highlight } from '../../utils/syntax'
import { pairReplacedLines, wordSpans } from '../pr-review/diff-pane/word-diff'
import { choose } from '../text'

interface Props {
  block: ConflictBlock
  isRebase: boolean
  pendingStrategy: string | null
  oursAuthor?: GitAuthor
  theirsAuthor?: GitAuthor
  oursBranch?: string
  theirsBranch?: string
  onSelectMine: () => void
  onSelectTheirs: () => void
}

interface SideProps {
  side: 'ours' | 'theirs'
  lane: Extract<Lane, 'you' | 'people'>
  author?: GitAuthor
  branch?: string
  selected: boolean
  onSelect: () => void
  block: ConflictBlock
}

const LANE_LABEL: Record<SideProps['lane'], string> = { you: 'Yours', people: 'Incoming' }

function contextLines(lines: string[], firstNumber: number): DiffSurfaceLine[] {
  return lines.map((content, i) => ({
    type: 'context',
    content,
    oldLineNumber: firstNumber + i,
    newLineNumber: firstNumber + i,
  }))
}

/** Moves a line's numbers past the context drawn above it. */
function offsetLine(line: DiffSurfaceLine, offset: number): DiffSurfaceLine {
  const shift = (n: number | null) => (n === null ? null : n + offset)
  return {
    ...line,
    oldLineNumber: shift(line.oldLineNumber),
    newLineNumber: shift(line.newLineNumber),
  }
}

/** Each replaced pair gets its changed words, so the surface marks them. */
function withWords(lines: DiffSurfaceLine[]): DiffSurfaceLine[] {
  const marked = [...lines]
  for (const [removed, added] of pairReplacedLines(lines)) {
    const spans = wordSpans(lines[removed].content, lines[added].content)
    marked[removed] = { ...lines[removed], words: spans.old }
    marked[added] = { ...lines[added], words: spans.new }
  }
  return marked
}

/** The side's text against the common base, between the block's context lines. */
function sideLines(block: ConflictBlock, text: string): DiffSurfaceLine[] {
  const before = block.contextBefore.length
  // An empty base is an add/add conflict: every line of the side is new.
  const changed = linesFromTexts(block.baseText === '' ? null : block.baseText, text)
  const sideLineCount = changed.filter((line) => line.type !== 'remove').length
  return [
    ...contextLines(block.contextBefore, 1),
    ...withWords(changed.map((line) => offsetLine(line, before))),
    ...contextLines(block.contextAfter, before + sideLineCount + 1),
  ]
}

/** "main · 57f6c77": whichever of the branch and short commit is known. */
function sideOrigin(panel: SideProps): string {
  const commit = panel.author?.commitHash.slice(0, 7)
  return [panel.branch, commit].filter(Boolean).join(' · ')
}

function SideHeader({ panel }: { panel: SideProps }) {
  return (
    <div className={`conflict-panel__header conflict-panel__header--${panel.lane}`}>
      <span className="conflict-panel__lane">{LANE_LABEL[panel.lane]}</span>
      <span className="conflict-panel__origin">{sideOrigin(panel)}</span>
    </div>
  )
}

function SideDiff({ panel }: { panel: SideProps }) {
  const { block, side, lane } = panel
  const text = choose(side === 'ours', block.oursText, block.theirsText)
  const lang = extensionOfBlock(block.blockId)
  const toHtml = useCallback((code: string) => highlight(code, lang), [lang])
  const edgeFor = useCallback(
    (line: DiffSurfaceLine) => (line.type === 'add' ? lane : undefined),
    [lane]
  )
  return (
    <div className="conflict-panel__diff">
      <DiffSurface
        hunks={[{ header: '', lines: sideLines(block, text) }]}
        toHtml={toHtml}
        edgeFor={edgeFor}
      />
    </div>
  )
}

function SidePanel({ panel }: { panel: SideProps }) {
  const selected = choose(panel.selected, ' conflict-panel__side--selected', '')
  return (
    <div
      className={`conflict-panel__side conflict-panel__side--${panel.lane}${selected}`}
      role="button"
      aria-pressed={panel.selected}
      tabIndex={0}
      onClick={panel.onSelect}
      onKeyDown={(e) => e.key === 'Enter' && panel.onSelect()}
    >
      <SideHeader panel={panel} />
      <SideDiff panel={panel} />
    </div>
  )
}

export function ConflictPanel(props: Props) {
  const { block, isRebase, pendingStrategy } = props
  // In a rebase, "ours" is the branch being rebased onto: the incoming side.
  const ours: SideProps = {
    side: 'ours',
    lane: choose(isRebase, 'people', 'you'),
    author: props.oursAuthor,
    branch: props.oursBranch,
    selected: pendingStrategy === 'ours',
    onSelect: props.onSelectMine,
    block,
  }
  const theirs: SideProps = {
    side: 'theirs',
    lane: choose(isRebase, 'you', 'people'),
    author: props.theirsAuthor,
    branch: props.theirsBranch,
    selected: pendingStrategy === 'theirs',
    onSelect: props.onSelectTheirs,
    block,
  }
  return (
    <div className="conflict-panel">
      <SidePanel panel={ours} />
      <SidePanel panel={theirs} />
    </div>
  )
}
