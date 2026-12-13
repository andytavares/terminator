import React, { useState } from 'react'
import { ListChecks } from 'lucide-react'
import { Button } from '@terminator/extension-ui'
import { plural } from '@terminator/extension-sdk/plain'
import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'
import type { SessionFacts } from '../../sidebar/session-facts'
import { useSessionFacts } from '../session/useSessionFacts'
import { useHandoffsStore } from '../../stores/handoffs.store'
import { HandoffReader } from './HandoffReader'
import { markHandoffDone } from './handoff-actions'
import { handoffsOfSessions, orderHandoffs, unfinishedAfter } from './handoff-order'
import './HandoffBar.css'

/** The session's open handoffs in the order to do them, with every handoff for their after lists. */
function useSessionHandoffs(sessionId: string) {
  const handoffs = useHandoffsStore((s) => s.handoffs)
  const session = useSessionFacts().find((f) => f.sessionId === sessionId) ?? null
  const open = session === null ? [] : handoffsOfSessions(orderHandoffs(handoffs), [session])
  return { all: handoffs, open, session }
}

/** "Run the seed script · after it: Merge PR #491": the next handoff and the one after it. */
function nextWords([next, afterIt]: Handoff[]): string {
  return afterIt === undefined ? next.title : `${next.title} · after it: ${afterIt.title}`
}

interface HandoffBarCardsProps {
  open: Handoff[]
  all: Handoff[]
  session: SessionFacts | null
}

function HandoffBarCards({ open, all, session }: HandoffBarCardsProps): React.JSX.Element {
  return (
    <div className="handoff-bar__cards">
      {open.map((handoff, index) => (
        <HandoffReader
          key={handoff.id}
          handoff={handoff}
          session={session}
          waitsOn={unfinishedAfter(handoff, all).map((h) => h.title)}
          nextTitle={open[index + 1]?.title ?? null}
          onMarkDone={() => markHandoffDone(handoff)}
        />
      ))}
    </div>
  )
}

/** Under the tab strip: what the session shown waits on the operator to do. Nothing when none. */
export function HandoffBar({ sessionId }: { sessionId: string }): React.JSX.Element | null {
  const { all, open, session } = useSessionHandoffs(sessionId)
  const [shown, setShown] = useState(false)
  if (open.length === 0) return null
  return (
    <section className="handoff-bar" aria-label="Handoffs from this session">
      <div className="handoff-bar__row">
        <ListChecks aria-hidden="true" className="handoff-bar__icon" />
        <b>{`${open.length} ${plural(open.length, 'handoff')} from this session`}</b>
        <span className="handoff-bar__next">{nextWords(open)}</span>
        <Button size="sm" onClick={() => setShown(!shown)}>
          {shown ? 'Hide' : 'Show'}
        </Button>
      </div>
      {shown && <HandoffBarCards open={open} all={all} session={session} />}
    </section>
  )
}
