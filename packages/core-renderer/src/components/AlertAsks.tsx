import React, { useMemo } from 'react'
import { CircleAlert } from 'lucide-react'
import { Button, Kbd, RelativeTime } from '@terminator/extension-ui'
import { useDeskModel } from './home/useDeskModel'
import { openAsk } from './home/desk-actions'
import { answerAsk, answersOf, questionOf } from '../shell/AskDockHost'
import type { DeskAsk } from '../home/core-asks'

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

/** An agent's question in Alerts, with a key for each answer and Open to go to it. */
export function AskAlert({ ask, onNavigate }: { ask: DeskAsk; onNavigate: () => void }) {
  return (
    <li className="notif-item notif-item--unread">
      <CircleAlert
        size={13}
        className="notif-item__type-icon notif-item__type-icon--ask"
        role="img"
        aria-label="Needs you"
      />
      <div className="notif-item__body">
        <div className="notif-item__title">{questionOf(ask)}</div>
        {ask.where && <div className="notif-item__message">{ask.where}</div>}
        <div className="notif-item__meta">
          <span className="notif-item__time">
            <RelativeTime value={ask.since} />
          </span>
        </div>
        <AskAnswers ask={ask} onNavigate={onNavigate} />
      </div>
    </li>
  )
}

function AskAnswers({ ask, onNavigate }: { ask: DeskAsk; onNavigate: () => void }) {
  const open = (): void => {
    onNavigate()
    void openAsk(ask)
  }
  return (
    <div className="notif-item__actions">
      {answersOf(ask).map(({ number, label }) => (
        <Button key={number} size="sm" onClick={() => answerAsk(ask, number)}>
          <Kbd>{number}</Kbd> {label}
        </Button>
      ))}
      <Button size="sm" variant="ghost" onClick={open}>
        Open
      </Button>
    </div>
  )
}
