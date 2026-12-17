import React, { useEffect, useRef, useState } from 'react'
import './ask-sheet.css'

export interface AskSheetChoice {
  number: number
  label: string
}

/** A button in the answer row with no key of its own: "Start review", "Open". */
export interface AskSheetAction {
  label: string
  onPress: () => void
}

export interface AskSheetProps {
  /** What the agent asks, as one sentence. Also names the sheet's region. */
  question: string
  /** A line under the question: an extension's detail, or the facts of a finished run. */
  detail?: string
  /** The task the ask belongs to. */
  task?: string
  /** Where it runs: "api-gateway / rate-limits". */
  where?: string
  /** Set when the ask is guessed from the screen; the text says why, on hover. */
  guessedBecause?: string
  /** "asked 1 min ago". */
  asked: string
  /** The agent's last lines, drawn dark in both themes. */
  excerpt?: React.ReactNode
  choices?: readonly AskSheetChoice[]
  onChoose?: (number: number) => void
  /** Draws "Reply in your own words" with R; Enter sends a typed reply. */
  onReply?: (text: string) => void
  /** The reply field takes focus when it is drawn. */
  replying?: boolean
  onTerminal?: () => void
  onSnooze?: () => void
  /** More buttons in the answer row, such as an extension's own actions. */
  actions?: readonly AskSheetAction[]
}

/** One key cap and a label, in the amber's own button style. */
function SheetKey(props: {
  keyName?: string
  label: string
  quiet?: boolean
  onPress: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={`tmui-ask-sheet__key${props.quiet ? ' tmui-ask-sheet__key--quiet' : ''}`}
      aria-keyshortcuts={props.keyName}
      onClick={props.onPress}
    >
      {props.keyName && <kbd>{props.keyName}</kbd>} {props.label}
    </button>
  )
}

function ReplyInOwnWords(props: {
  onReply: (text: string) => void
  replying?: boolean
}): React.JSX.Element {
  const [text, setText] = useState('')
  const field = useRef<HTMLInputElement>(null)
  // R asks for a reply after the field is drawn, so autoFocus alone would miss it.
  useEffect(() => {
    if (props.replying) field.current?.focus()
  }, [props.replying])
  return (
    <label className="tmui-ask-sheet__reply">
      <input
        ref={field}
        type="text"
        aria-label="Reply in your own words"
        placeholder="Reply in your own words…"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && text.trim() !== '') props.onReply(text)
        }}
      />
      <kbd>R</kbd>
    </label>
  )
}

/** The task, where it runs, the guess and the age, in one mono line. */
function SheetSource(props: AskSheetProps): React.JSX.Element {
  return (
    <div className="tmui-ask-sheet__source">
      {props.task && <b>{props.task}</b>}
      {props.where && <span>{props.where}</span>}
      {props.guessedBecause && (
        <span className="tmui-ask-sheet__tag" title={props.guessedBecause}>
          Guessed from the screen
        </span>
      )}
      <span className="tmui-ask-sheet__age">{props.asked}</span>
    </div>
  )
}

function SheetAnswers(props: AskSheetProps): React.JSX.Element {
  const { onChoose, onReply, onTerminal, onSnooze } = props
  return (
    <div className="tmui-ask-sheet__answers">
      {onChoose &&
        props.choices?.map((choice) => (
          <SheetKey
            key={choice.number}
            keyName={String(choice.number)}
            label={choice.label}
            onPress={() => onChoose(choice.number)}
          />
        ))}
      {props.actions?.map((action) => (
        <SheetKey key={action.label} label={action.label} quiet onPress={action.onPress} />
      ))}
      {onReply && <ReplyInOwnWords onReply={onReply} replying={props.replying} />}
      {onTerminal && <SheetKey keyName="T" label="Terminal" quiet onPress={onTerminal} />}
      {onSnooze && <SheetKey keyName="H" label="Snooze" quiet onPress={onSnooze} />}
    </div>
  )
}

/** An open ask as an amber card: where it comes from, the question, the screen, and the answers. */
export function AskSheet(props: AskSheetProps): React.JSX.Element {
  return (
    <section className="tmui-ask-sheet" aria-label={props.question}>
      <SheetSource {...props} />
      <h3 className="tmui-ask-sheet__question">{props.question}</h3>
      {props.detail && (
        <p className="tmui-ask-sheet__detail" title={props.detail}>
          {props.detail}
        </p>
      )}
      {props.excerpt && <div className="tmui-ask-sheet__term">{props.excerpt}</div>}
      <SheetAnswers {...props} />
    </section>
  )
}
