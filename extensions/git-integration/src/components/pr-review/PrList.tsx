import React, { type JSX } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@terminator/extension-ui'
import type { PrLane, PrNote, PrRowText } from '../../review/pr-row-text'
import { DiffSize } from './DiffSize'
import { ReviewEffortText } from './ReviewEffortText'

const LANE_LABEL: Record<PrLane, string> = {
  people: 'Asked by a teammate',
  you: 'Your draft waiting',
  agent: 'Agent findings',
}

const TONE_CLASS = { warning: 'rd-warn', danger: 'rd-bad', success: 'rd-good' } as const

export interface PrListRow {
  pr: {
    number: number
    title: string
    additions: number
    deletions: number
    fileCount: number
    /** Set on the cross-repository dashboard, where two repositories can share a number. */
    repo?: string
  }
  text: PrRowText
  onOpen: () => void
  testId?: string
  /** The pull request is opening: the row and its action do nothing, and the action says so. */
  busy?: boolean
  /** Takes the place of the row's own action, like "Clone and review". */
  action?: React.ReactNode
  /** After the action, like Dismiss or why a clone failed. */
  extra?: React.ReactNode
  /** Under the row, like why it did not open. */
  after?: React.ReactNode
}

function LaneDot({ lane }: { lane: PrLane | null }): JSX.Element {
  if (!lane) return <span className="rd-dot" aria-hidden="true" />
  return <span className="rd-dot" data-lane={lane} role="img" aria-label={LANE_LABEL[lane]} />
}

/** Repository, author and age, the notes that need attention, then the checks as dot and words. */
function SubLine({ text }: { text: PrRowText }): JSX.Element {
  return (
    <small data-testid="pr-meta">
      {text.sub.map((part: PrNote) => (
        <React.Fragment key={part.text}>
          <span className={part.tone && TONE_CLASS[part.tone]} title={part.title}>
            {part.text}
          </span>
          {' · '}
        </React.Fragment>
      ))}
      <span className="rd-check">
        <span className="rd-dot" data-state={text.check.state} aria-hidden="true" />
        {text.check.label}
      </span>
    </small>
  )
}

function RowAction({ row, onOpen }: { row: PrListRow; onOpen: () => void }): JSX.Element {
  if (row.action) return <>{row.action}</>
  return (
    <Button
      size="sm"
      variant="secondary"
      className="rd-row-action"
      icon={row.busy ? Loader2 : undefined}
      disabled={row.busy}
      onClick={(e) => {
        e.stopPropagation()
        onOpen()
      }}
    >
      {row.busy ? 'Opening…' : row.text.action}
    </Button>
  )
}

/** The lane dot, then "#N title" over the sub line. */
function RowTitle({ row }: { row: PrListRow }): JSX.Element {
  return (
    <span className="rd-ti">
      <LaneDot lane={row.text.lane} />
      <span className="rd-tx">
        <span className="rd-t1">
          <span className="rd-no">#{row.pr.number}</span> <span>{row.pr.title}</span>
        </span>
        <SubLine text={row.text} />
      </span>
    </span>
  )
}

function PrListItem({ row }: { row: PrListRow }): JSX.Element {
  const { pr, text } = row
  const onOpen = row.busy ? () => {} : row.onOpen
  return (
    <div
      className="rd-row rd-row--clickable"
      role="group"
      aria-label={`#${pr.number} ${pr.title}`}
      aria-busy={row.busy}
      tabIndex={0}
      data-testid={row.testId}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
    >
      <RowTitle row={row} />
      <span className="rd-side">
        {text.findings && <span className="rd-findings">{text.findings}</span>}
        <DiffSize additions={pr.additions} deletions={pr.deletions} fileCount={pr.fileCount} />
        <ReviewEffortText size={pr} />
      </span>
      <span className="rd-actions">
        <RowAction row={row} onOpen={onOpen} />
        {row.extra}
      </span>
    </div>
  )
}

/** Pull requests under one heading, each row with its lane, checks, size and one action. */
export function PrList(props: { heading: React.ReactNode; rows: PrListRow[] }): JSX.Element {
  return (
    <div className="rd-rows">
      {props.heading}
      {props.rows.map((row) => (
        <React.Fragment key={`${row.pr.repo ?? ''}#${row.pr.number}`}>
          <PrListItem row={row} />
          {row.after}
        </React.Fragment>
      ))}
    </div>
  )
}

const LEGEND: { key: string; dot: Record<string, string>; label: string }[] = [
  { key: 'people', dot: { 'data-lane': 'people' }, label: LANE_LABEL.people },
  { key: 'you', dot: { 'data-lane': 'you' }, label: LANE_LABEL.you },
  { key: 'agent', dot: { 'data-lane': 'agent' }, label: LANE_LABEL.agent },
  { key: 'blocking', dot: { 'data-state': 'blocking' }, label: 'Blocked' },
  { key: 'ready', dot: { 'data-state': 'ready' }, label: 'Ready' },
]

/** What the dots mean, taught once at the bottom of a list. */
export function PrListLegend(): JSX.Element {
  return (
    <ul className="rd-legend" aria-label="What the dots mean">
      {LEGEND.map((item) => (
        <li key={item.key}>
          <span className="rd-dot" aria-hidden="true" {...item.dot} />
          {item.label}
        </li>
      ))}
    </ul>
  )
}
