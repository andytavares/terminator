import React from 'react'
import { AskSheet, Kbd, type AskSheetAction } from '@terminator/extension-ui'
import { TerminalPreview } from './AnswerInPlace'
import { SnoozeMenu } from './SnoozeMenu'
import type { AskHandlers, DeskCursor } from './use-desk-controller'
import { ageLabel } from '../../home/desk-order'
import { ASK_SIGNAL_REASONS, type DeskAsk } from '../../home/core-asks'
import { recordUse } from '../../usage/record'
import type { WorkKey } from '../../../../core-shared/src/schemas/home-feed.schema'
import './YourMove.css'

/** The work an extension's ask is about, as the ticket key or the branch. */
function workLabel(workKey: WorkKey | null): string {
  if (workKey === null) return ''
  return 'tracker' in workKey ? workKey.key : workKey.branch
}

/** The queue header: the keys that act on it, always listed so a new operator learns them. */
export function QueueKeyHints(): React.JSX.Element {
  return (
    <span className="move__hint">
      <span className="move__key">
        <Kbd>1</Kbd>–<Kbd>9</Kbd> answer
      </span>
      {KEY_HINTS.map(([key, action]) => (
        <span key={key} className="move__key">
          <Kbd>{key}</Kbd> {action}
        </span>
      ))}
    </span>
  )
}

/** Each key the queue takes, after 1–9, with what it does. */
const KEY_HINTS = [
  ['R', 'reply'],
  ['T', 'open terminal'],
  ['H', 'snooze'],
  ['E', 'settle'],
  ['⌘⇧A', 'from anywhere'],
] as const

export interface AskRowProps {
  ask: DeskAsk
  /** The work item the ask is about, when known; the sheet names it in its source line. */
  workTitle?: string
  now: number
  cursor: DeskCursor
  handlers: AskHandlers
  /** One line only: no answers, no terminal screen, no snooze menu. */
  compact: boolean
}

/** Core's own asks have a stock title ("Needs you"); the question or the line says more. */
const hasStockTitle = (ask: DeskAsk): boolean =>
  ask.source === 'core' && (ask.kind === 'answer' || ask.kind === 'finished')

function questionOf(ask: DeskAsk): string {
  if (!hasStockTitle(ask)) return ask.title
  return ask.kind === 'finished' ? `Finished · ${ask.detail}` : ask.detail
}

/** Under the question: the facts, then an extension's own detail. */
function detailOf(ask: DeskAsk): string | undefined {
  const lines = [ask.facts.join(' · '), hasStockTitle(ask) ? '' : ask.detail]
  return lines.filter(Boolean).join(' — ') || undefined
}

function guessedBecause(ask: DeskAsk): string | undefined {
  if (!ask.inferred) return undefined
  return ask.askSignal ? `Guessed: ${ASK_SIGNAL_REASONS[ask.askSignal]}` : 'Guessed from the screen'
}

const CHOICE_ACTION = /^choice-(\d+)$/

/** The ask's numbered answers, read from its `choice-N` actions so the keys and buttons agree. */
function choicesOf(ask: DeskAsk) {
  return ask.actions.flatMap((action) => {
    const choice = CHOICE_ACTION.exec(action.id)
    return choice ? [{ number: Number(choice[1]), label: action.label }] : []
  })
}

/** Every action that is not a numbered answer or the reply, then Open for an ask that opens elsewhere. */
function otherActionsOf(ask: DeskAsk, handlers: AskHandlers): AskSheetAction[] {
  const own = ask.actions
    .filter((action) => !CHOICE_ACTION.test(action.id) && action.id !== 'reply')
    .map((action) => ({ label: action.label, onPress: () => handlers.act(ask, action.id) }))
  const open =
    ask.kind === 'answer' ? [] : [{ label: 'Open', onPress: () => handlers.activate(ask) }]
  return [...own, ...open]
}

/** What the sheet's answer row does for this ask, through the Desk's own handlers. */
function answersOf(ask: DeskAsk, handlers: AskHandlers) {
  const canReply = ask.actions.some((action) => action.id === 'reply')
  return {
    choices: choicesOf(ask),
    onChoose: (number: number) => {
      recordUse('core.home.answer')
      handlers.act(ask, `choice-${number}`)
    },
    onReply: canReply
      ? (text: string) => {
          recordUse('core.home.answer')
          handlers.replyToAsk(ask, text)
        }
      : undefined,
    onTerminal: ask.sessionId ? () => handlers.openTerminal(ask) : undefined,
    onSnooze: () => handlers.openSnoozeMenu(ask),
    onSettle: () => handlers.settleAsk(ask),
    actions: otherActionsOf(ask, handlers),
  }
}

/** The sheet of one ask: the open one in full, a compact one as a single line. */
function AskCard(props: AskRowProps & { expanded: boolean }): React.JSX.Element {
  const { ask, now, cursor, handlers, compact, expanded } = props
  return (
    <AskSheet
      question={questionOf(ask)}
      detail={detailOf(ask)}
      task={props.workTitle}
      where={ask.where ?? workLabel(ask.workKey)}
      guessedBecause={guessedBecause(ask)}
      waiting={`waiting ${ageLabel(ask.since, now)}`}
      compact={compact}
      excerpt={expanded ? <TerminalPreview sessionId={ask.sessionId} /> : undefined}
      replying={expanded && cursor.replying}
      {...answersOf(ask, handlers)}
    />
  )
}

/** One open ask: the open one is a framed card with the agent's last screen, the rest one line. */
export function AskRow(props: AskRowProps): React.JSX.Element {
  const { ask, now, cursor, handlers, compact } = props
  const snoozing = !compact && cursor.snoozingId === ask.id
  return (
    <li
      className="move__item"
      aria-current={cursor.selectedId === ask.id || undefined}
      onClick={() => handlers.select(ask.id)}
    >
      <AskCard {...props} expanded={!compact && cursor.expandedId === ask.id} />
      {snoozing && (
        <SnoozeMenu
          now={now}
          onPick={(until) => handlers.snooze(ask, until)}
          onClose={handlers.closeSnoozeMenu}
        />
      )}
    </li>
  )
}
