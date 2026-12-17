import React, { useMemo, useState } from 'react'
import { Button, Kbd } from '@terminator/extension-ui'
import { PREVIEW_LINES, terminalExcerpt } from './desk-actions'
import { recordUse } from '../../usage/record'
import type { DeskAsk } from '../../home/core-asks'

/** The last 4 lines of the agent's screen, or all of it once asked for; the screen is read once. */
export function TerminalPreview({
  sessionId,
}: {
  sessionId: string | undefined
}): React.JSX.Element {
  const screen = useMemo(() => terminalExcerpt(sessionId), [sessionId])
  const [whole, setWhole] = useState(false)
  const lines = whole ? screen : screen.slice(-PREVIEW_LINES)
  return (
    <div className="answer__preview">
      <pre className="answer__term" aria-label="Terminal excerpt">
        {lines.length > 0 ? lines.join('\n') : 'The terminal has nothing to show.'}
      </pre>
      {!whole && screen.length > PREVIEW_LINES && (
        <Button size="sm" variant="ghost" onClick={() => setWhole(true)}>
          Show the whole screen
        </Button>
      )}
    </div>
  )
}

/** The ask's numbered answers as buttons; each records a use, then answers with `choice-N`. */
export function ChoiceList(props: {
  ask: DeskAsk
  onChoose: (action: string) => void
}): React.JSX.Element {
  const { ask, onChoose } = props
  return (
    <>
      {(ask.choices ?? []).map((choice) => (
        <Button
          key={choice.number}
          onClick={() => {
            recordUse('core.home.answer')
            onChoose(`choice-${choice.number}`)
          }}
        >
          <Kbd>{choice.number}</Kbd>
          {choice.label}
        </Button>
      ))}
    </>
  )
}

export function ReplyField(props: {
  replying: boolean
  onSend: (text: string) => void
}): React.JSX.Element {
  const [text, setText] = useState('')
  return (
    <label className="desk-field">
      <input
        type="text"
        aria-label="Reply in your own words"
        placeholder="Reply in your own words…"
        autoFocus={props.replying}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && text.trim() !== '') props.onSend(text)
        }}
      />
      <Kbd>R</Kbd>
    </label>
  )
}
