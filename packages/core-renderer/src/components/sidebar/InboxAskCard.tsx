import React from 'react'
import { Button, Kbd } from '@terminator/extension-ui'
import { ASK_SIGNAL_REASONS, type DeskAsk } from '../../home/core-asks'
import { askingLaneOf } from '../../home/ask-threads'
import type { WorkThread } from '../../home/work-threads'
import { openAsk, runAskAction } from '../home/desk-actions'
import { ageLabel } from '../../home/desk-order'
import { StateGlyph } from '../home/StateGlyph'
import { laneLabel } from './inbox'

const MAX_CHOICES = 4
const ASKING_PREFIX = /^Needs you: /

/** The numbered choices the card offers; past four the card shows only Open. */
export function visibleChoices(ask: DeskAsk | undefined): NonNullable<DeskAsk['choices']> {
  const choices = ask?.choices ?? []
  return choices.length > MAX_CHOICES ? [] : choices
}

function questionOf(thread: WorkThread, ask: DeskAsk | undefined): string {
  return ask?.detail || thread.nowLine.replace(ASKING_PREFIX, '')
}

/** The name of the terminal that asks: the ask's own session, else the lane's open one. */
function askingTerminalOf(thread: WorkThread, ask: DeskAsk | undefined): string | undefined {
  const ids = ask?.sessionId ? [ask.sessionId] : (askingLaneOf(thread, ask)?.sessionIds ?? [])
  return thread.sessions.find((s) => !s.isClosed && ids.includes(s.sessionId))?.name
}

/** "Rate limits", then "guessed: a numbered choice is on screen" when core only inferred the ask;
 *  empty when the title is only the branch the top line already names. */
function taskLineOf(thread: WorkThread, ask: DeskAsk | undefined): string {
  const inferred = ask?.inferred ?? thread.inferred
  if (!inferred && thread.title === askingLaneOf(thread, ask)?.branch) return ''
  if (!inferred) return thread.title
  const reason = ask?.askSignal ? `: ${ASK_SIGNAL_REASONS[ask.askSignal]}` : ''
  return `${thread.title} · guessed${reason}`
}

interface AskBodyProps {
  thread: WorkThread
  ask: DeskAsk | undefined
  now: number
}

/** The glyph, the asking lane and the wait, the full question and the work item; what a click opens. */
export function AskBody({ thread, ask, now }: AskBodyProps): React.JSX.Element {
  const lane = askingLaneOf(thread, ask)
  const since = ask ? ask.since : new Date(thread.lastActivity).toISOString()
  const terminal = askingTerminalOf(thread, ask)
  const task = taskLineOf(thread, ask)
  return (
    <>
      <StateGlyph state={thread.state} inferred={thread.inferred} />
      <span className="inbox-ask__top">
        <span className="inbox-ask__lane">{lane ? laneLabel(lane) : thread.title}</span>
        {terminal && <span className="inbox-ask__terminal">{terminal}</span>}
        <span>{`waiting ${ageLabel(since, now)}`}</span>
      </span>
      <span className="inbox-ask__question">{questionOf(thread, ask)}</span>
      {task && <span className="inbox-ask__task">{task}</span>}
    </>
  )
}

interface AskActionsProps {
  ask: DeskAsk | undefined
  /** Opens the work item when no ask is known. */
  onOpenThread: () => void
}

/** What the card can do in place: each numbered choice (or an extension ask's primary action), then Open. */
export function AskActions({ ask, onOpenThread }: AskActionsProps): React.JSX.Element {
  const choices = visibleChoices(ask)
  const primary =
    ask && ask.source !== 'core' && !ask.choices ? ask.actions.find((a) => a.primary) : undefined
  return (
    <div className="inbox-ask__actions">
      {ask &&
        choices.map((choice) => (
          <Button
            key={choice.number}
            size="sm"
            onClick={() => void runAskAction(ask, `choice-${choice.number}`)}
          >
            <Kbd>{choice.number}</Kbd>
            {choice.label}
          </Button>
        ))}
      {ask && primary && (
        <Button size="sm" onClick={() => void runAskAction(ask, primary.id)}>
          {primary.label}
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={() => (ask ? void openAsk(ask) : onOpenThread())}>
        Open
      </Button>
    </div>
  )
}
