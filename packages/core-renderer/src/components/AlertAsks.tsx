import React, { useMemo } from 'react'
import { CircleAlert } from 'lucide-react'
import { Button, Kbd } from '@terminator/extension-ui'
import { useDeskModel } from './home/useDeskModel'
import { openAsk, runAskAction } from './home/desk-actions'
import { useDismissalsStore } from '../home/dismissals'
import { settleSignature } from '../home/desk-order'
import { AlertArrow, AlertText } from './AlertText'
import type { DeskAsk } from '../home/core-asks'

const CHOICE_ACTION = /^choice-(\d+)$/

/** The agents' open questions, oldest first. */
export function useOpenAsks(): DeskAsk[] {
  const { asks } = useDeskModel()
  return useMemo(
    () =>
      asks
        .filter((ask) => ask.kind === 'answer')
        .sort((a, b) => Date.parse(a.since) - Date.parse(b.since)),
    [asks]
  )
}

/** An agent's question in Alerts: a key for each answer, and the rest of the row goes to it. */
export function AskAlert({ ask, onNavigate }: { ask: DeskAsk; onNavigate: () => void }) {
  const open = (): void => {
    onNavigate()
    void openAsk(ask)
  }
  return (
    <li className="notif-item notif-item--unread">
      <CircleAlert
        size={13}
        className="notif-item__type-icon notif-item__type-icon--ask"
        role="img"
        aria-label="Needs you"
      />
      <div className="notif-item__body">
        <AlertText title={questionOf(ask)} message={ask.where} at={ask.since} onOpen={open} />
        <AskAnswers ask={ask} />
      </div>
      <AlertArrow />
    </li>
  )
}

/** Core's own asks have a stock title ("Needs you"); the question is in the detail. */
function questionOf(ask: DeskAsk): string {
  return ask.source === 'core' ? ask.detail || ask.title : ask.title
}

/** The ask's numbered choices, as the keys that answer them. */
function answersOf(ask: DeskAsk): { number: number; label: string }[] {
  return ask.actions.flatMap((action) => {
    const choice = CHOICE_ACTION.exec(action.id)
    return choice ? [{ number: Number(choice[1]), label: action.label }] : []
  })
}

/** Answers as Home's row does: the choice runs, and an answer that ends the ask marks it done. */
function answerAsk(ask: DeskAsk, number: number): void {
  const actionId = `choice-${number}`
  void runAskAction(ask, actionId)
  if (ask.actions.some((action) => action.id === actionId && action.dismiss)) {
    useDismissalsStore.getState().settle(ask.id, settleSignature(ask))
  }
}

function AskAnswers({ ask }: { ask: DeskAsk }): React.JSX.Element | null {
  const answers = answersOf(ask)
  if (answers.length === 0) return null
  return (
    <div className="notif-item__actions">
      {answers.map(({ number, label }) => (
        <Button key={number} size="sm" onClick={() => answerAsk(ask, number)}>
          <Kbd>{number}</Kbd> {label}
        </Button>
      ))}
    </div>
  )
}
