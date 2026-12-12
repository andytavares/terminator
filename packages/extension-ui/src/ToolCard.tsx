import React, { useState } from 'react'
import { Check, Circle, CircleSlash, LoaderCircle, X } from 'lucide-react'
import { Button } from './Button'
import { Chip } from './Chip'
import './tool-card.css'

export type ToolCardStatus = 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled'

export interface ToolCardProps {
  /** A lucide icon for the kind of tool; it inherits the header's colour. Leave it out when
   * the card sits beside its own icon. */
  icon?: React.ReactNode
  title: string
  /** The command or path the tool acted on, cut to one line. */
  detail?: string | null
  status: ToolCardStatus
  /** The tool's output; past 3 lines it starts collapsed. */
  preview?: string
  children?: React.ReactNode
  /** Shows one line: the header is a button that unfolds the output. A failed call starts unfolded. */
  folded?: boolean
  /** `row`: a quiet 24px line with a status mark in place of the card and its chip. */
  density?: 'card' | 'row'
  /** A done row's result in words, such as "2 passed", shown with its check. */
  result?: string
}

const COLLAPSED_LINES = 3

const STATUS_CHIP: Record<ToolCardStatus, { icon: React.ReactNode; text: string }> = {
  pending: { icon: <Circle aria-hidden="true" />, text: 'Waiting' },
  in_progress: { icon: <LoaderCircle aria-hidden="true" className="tmui-spin" />, text: 'Running' },
  completed: { icon: <Check aria-hidden="true" />, text: 'Done' },
  failed: { icon: <X aria-hidden="true" />, text: 'Failed' },
  cancelled: { icon: <CircleSlash aria-hidden="true" />, text: 'Cancelled' },
}

const STATUS_MARK: Record<ToolCardStatus, React.ReactNode> = {
  pending: 'waiting for you',
  in_progress: (
    <>
      <LoaderCircle aria-hidden="true" className="tmui-spin" />
      now
    </>
  ),
  completed: <Check role="img" aria-label="Done" />,
  failed: (
    <>
      <X aria-hidden="true" />
      failed
    </>
  ),
  cancelled: (
    <>
      <CircleSlash aria-hidden="true" />
      cancelled
    </>
  ),
}

/** One agent tool call: what ran, its state, and its output. */
export function ToolCard(props: ToolCardProps): React.JSX.Element {
  const { title, detail, status, preview, children } = props
  const label = detail ? `${title} ${detail}` : title
  // Null until a person presses the header, so a call that fails later still unfolds.
  const [pressed, setPressed] = useState<boolean | null>(null)
  const open = !props.folded || (pressed ?? status === 'failed')
  const toggle = props.folded ? () => setPressed(!open) : undefined
  return (
    <div
      role="group"
      aria-label={label}
      className={props.density === 'row' ? 'tmui-tool-card tmui-tool-card--row' : 'tmui-tool-card'}
    >
      <ToolCardHeader {...props} label={label} open={open} onToggle={toggle} />
      {open && preview !== undefined && (
        <ToolCardPreview text={preview} open={status === 'failed'} />
      )}
      {open && children !== undefined && <div className="tmui-tool-card__body">{children}</div>}
    </div>
  )
}

/** What ran and its state; a button that folds the card when the card can fold. */
function ToolCardHeader(
  props: ToolCardProps & { label: string; open: boolean; onToggle?: () => void }
): React.JSX.Element {
  const chip = STATUS_CHIP[props.status]
  const content = (
    <>
      {props.icon}
      <span className="tmui-tool-card__title">{props.title}</span>
      <span className="tmui-tool-card__detail">{props.detail}</span>
      <ToolCardState status={props.status} row={props.density === 'row'} result={props.result} />
    </>
  )
  if (!props.onToggle) return <div className="tmui-tool-card__header">{content}</div>
  return (
    <button
      type="button"
      className="tmui-tool-card__header tmui-tool-card__header--button"
      aria-label={`${props.label}, ${chip.text}`}
      aria-expanded={props.open}
      onClick={props.onToggle}
    >
      {content}
    </button>
  )
}

/** The state at the end of the header: a chip on a card, a quiet mark on a row. */
function ToolCardState(props: {
  status: ToolCardStatus
  row: boolean
  result?: string
}): React.JSX.Element {
  if (!props.row) {
    const chip = STATUS_CHIP[props.status]
    return <Chip icon={chip.icon}>{chip.text}</Chip>
  }
  const result = props.status === 'completed' && props.result
  return (
    <span className={`tmui-tool-card__mark tmui-tool-card__mark--${props.status}`}>
      {result ? (
        <>
          <Check aria-hidden="true" />
          {result}
        </>
      ) : (
        STATUS_MARK[props.status]
      )}
    </span>
  )
}

/** The output, cut to its first lines with a fade until the reader asks for all of it. */
function ToolCardPreview(props: { text: string; open: boolean }): React.JSX.Element {
  const [expanded, setExpanded] = useState(props.open)
  const text = props.text.replace(/\n$/, '')
  const lines = text.split('\n')
  const long = lines.length > COLLAPSED_LINES
  const collapsed = long && !expanded
  const className = `tmui-tool-card__body tmui-tool-card__preview${collapsed ? ' tmui-tool-card__preview--collapsed' : ''}`
  return (
    <>
      <div className={className}>
        {collapsed ? lines.slice(0, COLLAPSED_LINES).join('\n') : text}
      </div>
      {long && (
        <div className="tmui-tool-card__toggle">
          <Button variant="ghost" size="sm" onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Show less' : `Show all ${lines.length} lines`}
          </Button>
        </div>
      )}
    </>
  )
}
