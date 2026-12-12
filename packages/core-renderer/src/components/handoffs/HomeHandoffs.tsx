import React, { useMemo } from 'react'
import { ListChecks } from 'lucide-react'
import { Button } from '@terminator/extension-ui'
import { useSessionFacts } from '../session/useSessionFacts'
import { useHandoffsStore } from '../../stores/handoffs.store'
import { useExtensionRegistry } from '../../extensions/registry'
import { HandoffCard, sessionOfHandoff } from './HandoffCard'
import { orderHandoffs, unfinishedAfter } from './handoff-order'
import '../home/YourMove.css'
import './HomeHandoffs.css'

function SeeAllHandoffs(): React.JSX.Element {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="home-handoffs__see-all"
      onClick={() => useExtensionRegistry.getState().setActiveGlobalTab('core.handoffs')}
    >
      See all
    </Button>
  )
}

/** Home's list of open handoffs, in the order to do them, the first one opened. Nothing when none. */
export function HomeHandoffs(): React.JSX.Element | null {
  const handoffs = useHandoffsStore((s) => s.handoffs)
  const open = useMemo(() => orderHandoffs(handoffs), [handoffs])
  const facts = useSessionFacts()
  if (open.length === 0) return null
  return (
    <section className="move" aria-label="Handoffs">
      <header className="move__header">
        <ListChecks aria-hidden="true" className="move__header-icon" />
        <h2 className="move__title">Handoffs · {open.length}</h2>
        <SeeAllHandoffs />
      </header>
      <div className="home-handoffs__list">
        {open.map((handoff, index) => (
          <HandoffCard
            key={handoff.id}
            handoff={handoff}
            session={sessionOfHandoff(handoff, facts)}
            waitsOn={unfinishedAfter(handoff, handoffs)}
            initiallyOpen={index === 0}
          />
        ))}
      </div>
    </section>
  )
}
