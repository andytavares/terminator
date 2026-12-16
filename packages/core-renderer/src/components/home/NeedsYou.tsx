import React from 'react'
import { MessageCircleQuestion, CircleCheck } from 'lucide-react'
import { AskRow, QueueKeyHints } from './YourMove'
import { threadOfAsk } from '../../home/ask-threads'
import { useListedOnHome } from './asks-on-home'
import { QuietHeadline } from './QuietDesk'
import { pulseCounts } from './PulseLine'
import type { AskHandlers, DeskCursor } from './use-desk-controller'
import type { DeskState } from './useDeskModel'
import './YourMove.css'

export interface NeedsYouProps {
  desk: Pick<DeskState, 'asks' | 'now' | 'threads'>
  cursor: DeskCursor
  handlers: AskHandlers
}

/** The asked-about row is the open one: it shows its answers, and the others stay one line. */
function openCursor(desk: NeedsYouProps['desk'], cursor: DeskCursor): DeskCursor {
  const selected = desk.asks.find((ask) => ask.id === cursor.selectedId)
  const opened = selected?.kind === 'answer' ? selected.id : null
  return { ...cursor, expandedId: cursor.expandedId ?? opened }
}

/** One calm line when nothing asks: status by exception, and how many tasks run meanwhile. */
function NothingNeedsYou({ running }: { running: number }): React.JSX.Element {
  return (
    <div className="quiet">
      <CircleCheck aria-hidden="true" className="quiet__icon" />
      <QuietHeadline />
      {running > 0 && (
        <span>
          {`${running} ${running === 1 ? 'task is' : 'tasks are'} running. Home tells you when ${running === 1 ? 'it needs' : 'one needs'} you.`}
        </span>
      )}
    </div>
  )
}

/** Everything waiting on the operator, across every task, reported asks before guessed ones. */
export function NeedsYou({ desk, cursor, handlers }: NeedsYouProps): React.JSX.Element {
  useListedOnHome(desk.asks)
  if (desk.asks.length === 0) return <NothingNeedsYou running={pulseCounts(desk).running} />
  const shown = openCursor(desk, cursor)
  return (
    <section className="move" aria-label="Needs you">
      <header className="move__header">
        <MessageCircleQuestion aria-hidden="true" className="move__header-icon" />
        <h2 className="move__title">Needs you</h2>
        <span className="move__count">{desk.asks.length}</span>
        <QueueKeyHints />
      </header>
      <ul className="move__list">
        {desk.asks.map((ask) => (
          <AskRow
            key={ask.id}
            ask={ask}
            now={desk.now}
            cursor={shown}
            handlers={handlers}
            workTitle={threadOfAsk(ask, desk.threads)?.title}
          />
        ))}
      </ul>
    </section>
  )
}
