import React, { useRef } from 'react'
import { CircleAlert } from 'lucide-react'
import './ask-sheet.css'
import './ask-dock.css'

export interface AskDockAnswer {
  /** The key that answers: 1 to 9. */
  number: number
  label: string
  /** Shown only in the tooltip, after the label. */
  description?: string
}

export interface AskDockProps {
  /** The question, in one line; it also names the dock's region. */
  question: string
  /** Where the ask comes from: "Rate limits · api-gateway/rate-limits". */
  from: string
  answers: readonly AskDockAnswer[]
  /** How many other asks are open behind this one. */
  moreCount?: number
  onAnswer: (number: number) => void
  onOpen: () => void
  onSnooze: () => void
  ref?: React.Ref<HTMLElement>
}

const ANSWER_KEY = /^[1-9]$/

/** While the dock has focus: 1 to 9 answer, and Esc gives focus back to where it came from. */
function useDockKeys({ answers, onAnswer }: Pick<AskDockProps, 'answers' | 'onAnswer'>) {
  const cameFrom = useRef<HTMLElement | null>(null)
  const onFocus = (event: React.FocusEvent<HTMLElement>): void => {
    const previous = event.relatedTarget
    if (previous instanceof HTMLElement && !event.currentTarget.contains(previous)) {
      cameFrom.current = previous
    }
  }
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key === 'Escape') {
      event.preventDefault()
      cameFrom.current?.focus()
      return
    }
    if (!ANSWER_KEY.test(event.key)) return
    if (!answers.some((answer) => answer.number === Number(event.key))) return
    event.preventDefault()
    onAnswer(Number(event.key))
  }
  return { onFocus, onKeyDown }
}

/** The oldest open ask, as a slim amber bar: where it comes from, the question, its numbered
 * answers, Open and Snooze. */
export function AskDock(props: AskDockProps): React.JSX.Element {
  const { question, from, moreCount = 0, ref } = props
  const { onFocus, onKeyDown } = useDockKeys(props)
  return (
    <section
      ref={ref}
      className="tmui-ask-dock"
      aria-label={question}
      tabIndex={-1}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
    >
      <CircleAlert aria-hidden="true" className="tmui-ask-dock__glyph" />
      <span className="tmui-ask-dock__text">
        <span className="tmui-ask-dock__from">{from}</span>
        <span className="tmui-ask-dock__question">{question}</span>
      </span>
      <AskDockAnswers {...props} />
      <AskDockQuietActions {...props} />
      {moreCount > 0 && <span className="tmui-ask-dock__more">{`+${moreCount} more`}</span>}
    </section>
  )
}

function AskDockAnswers({ answers, onAnswer }: AskDockProps): React.JSX.Element | null {
  if (answers.length === 0) return null
  return (
    <span className="tmui-ask-dock__answers">
      {answers.map(({ number, label, description }) => (
        <button
          key={number}
          type="button"
          className="tmui-ask-sheet__key tmui-ask-dock__answer"
          title={description ? `${label} — ${description}` : label}
          onClick={() => onAnswer(number)}
        >
          <kbd>{number}</kbd>
          <span className="tmui-ask-dock__answer-label">{label}</span>
        </button>
      ))}
    </span>
  )
}

function AskDockQuietActions({ onOpen, onSnooze }: AskDockProps): React.JSX.Element {
  return (
    <span className="tmui-ask-dock__actions">
      <button
        type="button"
        className="tmui-ask-sheet__key tmui-ask-sheet__key--quiet"
        onClick={onOpen}
      >
        Open
      </button>
      <button
        type="button"
        className="tmui-ask-sheet__key tmui-ask-sheet__key--quiet"
        onClick={onSnooze}
      >
        Snooze
      </button>
    </span>
  )
}
