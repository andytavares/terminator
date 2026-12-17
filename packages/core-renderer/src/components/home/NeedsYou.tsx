import React from 'react'
import { CircleCheck } from 'lucide-react'
import { AskRow, QueueKeyHints } from './YourMove'
import { threadOfAsk } from '../../home/ask-threads'
import { useListedOnHome } from './asks-on-home'
import { pulseCounts } from './PulseLine'
import type { AskHandlers, DeskCursor } from './use-desk-controller'
import type { DeskState } from './useDeskModel'
import './YourMove.css'

export interface NeedsYouProps {
  desk: Pick<DeskState, 'asks' | 'now' | 'threads'>
  cursor: DeskCursor
  handlers: AskHandlers
}

/** The selected ask is the open one; with none selected, the first. */
function openAskId(desk: NeedsYouProps['desk'], cursor: DeskCursor): string | undefined {
  const selected = desk.asks.find((ask) => ask.id === cursor.selectedId)
  return (selected ?? desk.asks[0])?.id
}

/** The asked-about row is the open one: it shows its answers, and the others stay one line. */
function openCursor(desk: NeedsYouProps['desk'], cursor: DeskCursor): DeskCursor {
  const selected = desk.asks.find((ask) => ask.id === cursor.selectedId)
  const opened = selected?.kind === 'answer' ? selected.id : null
  return { ...cursor, expandedId: cursor.expandedId ?? opened }
}

/** When nothing asks, the headline says so; this line says how many tasks run meanwhile. */
function NothingNeedsYou({ running }: { running: number }): React.JSX.Element | null {
  if (running === 0) return null
  return (
    <div className="quiet">
      <CircleCheck aria-hidden="true" className="quiet__icon" />
      <span>
        {`${running} ${running === 1 ? 'task is' : 'tasks are'} running. Home tells you when ${running === 1 ? 'it needs' : 'one needs'} you.`}
      </span>
    </div>
  )
}

/** Everything waiting on the operator, one amber sheet per ask: by kind, reported before guessed,
 * then oldest first. */
export function NeedsYou({ desk, cursor, handlers }: NeedsYouProps): React.JSX.Element {
  useListedOnHome(desk.asks)
  if (desk.asks.length === 0) return <NothingNeedsYou running={pulseCounts(desk).running} />
  const shown = openCursor(desk, cursor)
  const openId = openAskId(desk, cursor)
  return (
    <section className="move" aria-label="Needs you">
      <header className="move__header">
        <h2 className="move__title">Needs you</h2>
        <span className="move__count">{desk.asks.length}</span>
        <QueueKeyHints />
      </header>
      <ul className="move__list">
        {desk.asks.map((ask) => (
          <AskRow
            key={ask.id}
            ask={ask}
            compact={ask.id !== openId}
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
