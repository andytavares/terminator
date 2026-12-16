import React from 'react'
import {
  CircleCheck,
  CircleX,
  ExternalLink,
  Eye,
  Flag,
  ListTodo,
  MessageCircleQuestion,
  type LucideIcon,
} from 'lucide-react'
import { Button, Chip, Kbd } from '@terminator/extension-ui'
import { AnswerInPlace } from './AnswerInPlace'
import { SnoozeMenu } from './SnoozeMenu'
import type { AskHandlers, DeskCursor } from './use-desk-controller'
import { ageLabel, isHot } from '../../home/desk-order'
import { ASK_SIGNAL_REASONS, type DeskAsk } from '../../home/core-asks'
import { StateGlyph } from './StateGlyph'
import type { HomeAsk, WorkKey } from '../../../../core-shared/src/schemas/home-feed.schema'
import './YourMove.css'

const KIND_ICONS: Record<HomeAsk['kind'], LucideIcon> = {
  answer: MessageCircleQuestion,
  fix: CircleX,
  review: Eye,
  decide: Flag,
  finished: CircleCheck,
  task: ListTodo,
}

/** The work an extension's ask is about, as the ticket key or the branch. */
function workLabel(workKey: WorkKey | null): string {
  if (workKey === null) return ''
  return 'tracker' in workKey ? workKey.key : workKey.branch
}

/** The queue header: the keys that act on it, always listed so a new operator learns them. */
export function QueueKeyHints(): React.JSX.Element {
  return (
    <span className="move__hint">
      <span>
        <Kbd>1</Kbd>–<Kbd>9</Kbd> answer · <Kbd>R</Kbd> reply · <Kbd>T</Kbd> open terminal ·{' '}
        <Kbd>H</Kbd> snooze
      </span>{' '}
      ·{' '}
      <span>
        <Kbd>⌘⇧A</Kbd> from anywhere
      </span>
    </span>
  )
}

export interface AskRowProps {
  ask: DeskAsk
  /** The work item the ask is about, when known; the row names it under the question. */
  workTitle?: string
  now: number
  cursor: DeskCursor
  handlers: AskHandlers
}

export function AskRow(props: AskRowProps): React.JSX.Element {
  const { ask, now, cursor, handlers } = props
  const expanded = cursor.expandedId === ask.id
  return (
    <li className="move__item">
      <div
        className="mi"
        data-expanded={expanded || undefined}
        aria-current={cursor.selectedId === ask.id || undefined}
        onClick={() => handlers.select(ask.id)}
      >
        <AskSummary ask={ask} workTitle={props.workTitle} now={now} />
        {!expanded && <AskRowActions ask={ask} handlers={handlers} />}
      </div>
      <AskExtras {...props} />
    </li>
  )
}

/** What opens under the row: the answer in place, and the snooze menu. */
function AskExtras(props: AskRowProps): React.JSX.Element {
  const { ask, now, cursor, handlers } = props
  return (
    <>
      {cursor.expandedId === ask.id && (
        <AnswerInPlace ask={ask} cursor={cursor} handlers={handlers} />
      )}
      {cursor.snoozingId === ask.id && (
        <SnoozeMenu
          now={now}
          onPick={(until) => handlers.snooze(ask, until)}
          onClose={handlers.closeSnoozeMenu}
        />
      )}
    </>
  )
}

interface AskSummaryProps {
  ask: DeskAsk
  workTitle?: string
  now: number
}

/** Core's own asks have a stock title ("Needs you"); the question or the line says more. */
const hasStockTitle = (ask: DeskAsk): boolean =>
  ask.source === 'core' && (ask.kind === 'answer' || ask.kind === 'finished')

function leadOf(ask: DeskAsk): string {
  if (!hasStockTitle(ask)) return ask.title
  return ask.kind === 'finished' ? `Finished · ${ask.detail}` : ask.detail
}

/** Under the question: the task, where it runs, why core only guesses it asks, and how long ago. */
function AskMeta({ ask, workTitle, now }: AskSummaryProps): React.JSX.Element {
  const where = ask.where ?? workLabel(ask.workKey)
  return (
    <small className="mi__meta">
      {workTitle && <b>{workTitle}</b>}
      {where && <span className="mi__where">{where}</span>}
      {ask.inferred && (
        <span title={ask.askSignal ? `Guessed: ${ASK_SIGNAL_REASONS[ask.askSignal]}` : undefined}>
          <Chip tone="waiting">Guessed from the screen</Chip>
        </span>
      )}
      <span className="mi__age" data-hot={isHot(ask, now) || undefined}>
        {`asked ${ageLabel(ask.since, now)} ago`}
      </span>
    </small>
  )
}

/** The kind's icon, then what the ask says, led by the question. */
function AskSummary(props: AskSummaryProps): React.JSX.Element {
  const { ask } = props
  const Icon = KIND_ICONS[ask.kind]
  const guessed = ask.inferred === true
  return (
    <>
      <span className={`mi__icon mi__icon--${ask.kind}`}>
        {guessed ? <StateGlyph state="needs-you" inferred /> : <Icon aria-hidden="true" />}
      </span>
      <QuestionFirst {...props} />
    </>
  )
}

function QuestionFirst(props: AskSummaryProps): React.JSX.Element {
  const { ask } = props
  return (
    <span className="mi__lead">
      <b className="mi__question" title={ask.detail || undefined}>
        {leadOf(ask)}
      </b>
      {ask.facts.length > 0 && <em>{ask.facts.join(' · ')}</em>}
      {!hasStockTitle(ask) && ask.detail && <span className="mi__detail">{ask.detail}</span>}
      <AskMeta {...props} />
    </span>
  )
}

const CHOICE_ACTION = /^choice-(\d+)$/

function AskRowActions({
  ask,
  handlers,
}: Pick<AskRowProps, 'ask' | 'handlers'>): React.JSX.Element {
  return (
    <span className="mi__actions">
      {ask.actions.map((action) => {
        const choice = CHOICE_ACTION.exec(action.id)
        const quiet = !choice && !action.primary
        return (
          <Button
            key={action.id}
            size="sm"
            variant={quiet ? 'ghost' : 'secondary'}
            icon={action.url ? ExternalLink : undefined}
            onClick={() => handlers.act(ask, action.id)}
          >
            {choice && <Kbd>{choice[1]}</Kbd>}
            {action.label}
            {action.id === 'reply' && !action.primary ? '…' : ''}
          </Button>
        )
      })}
      <Button size="sm" variant="ghost" onClick={() => handlers.activate(ask)}>
        Open
      </Button>
    </span>
  )
}
