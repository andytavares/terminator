import React, { useState } from 'react'
import { Button } from '@terminator/extension-ui'
import { ChoiceList, ReplyField } from './AnswerInPlace'
import { useNow } from '../session/useNow'
import { useDismissalsStore } from '../../home/dismissals'
import { orderAsks } from '../../home/desk-order'
import { recordUse } from '../../usage/record'
import { askingLaneOf } from '../../home/ask-threads'
import { coreAsksFrom } from '../../home/core-asks'
import { replyToSession, runAskAction } from './desk-actions'
import type { IssueTitles } from '../../sidebar/session-filter'
import type { DeskAsk } from '../../home/core-asks'
import type { WorkThread } from '../../home/work-threads'

const NO_TITLES: IssueTitles = new Map()

function DrawerAskAnswers({ ask }: { ask: DeskAsk }): React.JSX.Element {
  const [replying, setReplying] = useState(false)
  const sessionId = ask.sessionId
  return (
    <>
      <div className="desk-dr-ask__answers">
        <ChoiceList ask={ask} onChoose={(action) => void runAskAction(ask, action)} />
        {sessionId && (
          <Button size="sm" variant="ghost" onClick={() => setReplying(true)}>
            Reply
          </Button>
        )}
      </div>
      {replying && sessionId && (
        <ReplyField
          replying
          onSend={(text) => {
            recordUse('core.home.answer')
            replyToSession(sessionId, text)
          }}
        />
      )}
    </>
  )
}

/** The task's open question with its answer buttons, first under the header buttons. */
export function OpenAskSection({ thread }: { thread: WorkThread }): React.JSX.Element | null {
  const now = useNow()
  const dismissals = useDismissalsStore((state) => state.entries)
  const asks = orderAsks(coreAsksFrom(thread.sessions, NO_TITLES), dismissals, now)
  const ask = asks.find((a) => a.kind === 'answer')
  if (!ask) return null
  const repoName = askingLaneOf(thread, ask)?.repoName ?? 'An agent'
  return (
    <section className="desk-dr-ask" aria-label="Open ask">
      <p className="desk-dr-ask__q">{`${repoName} asks: ${ask.detail}`}</p>
      <DrawerAskAnswers key={ask.id} ask={ask} />
    </section>
  )
}
