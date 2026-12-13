import React, { useMemo } from 'react'
import { Check, ListChecks } from 'lucide-react'
import { Button } from '@terminator/extension-ui'
import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'
import { useHandoffsStore } from '../../stores/handoffs.store'
import { useExtensionRegistry } from '../../extensions/registry'
import { firstUntickedStep, orderHandoffs } from './handoff-order'
import { markHandoffDone, openOnHandoffsScreen } from './handoff-actions'
import { blockerNumberOf } from './use-handoff-queue'
import { HandoffRow } from './HandoffRow'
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

/** Under the first row: its next step, and the buttons to settle it or open it in full. */
function NextStep({ handoff, waits }: { handoff: Handoff; waits: boolean }) {
  const next = firstUntickedStep(handoff)
  return (
    <div className="home-handoffs__next">
      <span className="home-handoffs__next-words">
        {next !== undefined && `Next: ${next.action}`}
      </span>
      {!waits && (
        <Button variant="primary" size="sm" icon={Check} onClick={() => markHandoffDone(handoff)}>
          Mark done
        </Button>
      )}
      <Button size="sm" onClick={() => openOnHandoffsScreen(handoff)}>
        Open
      </Button>
    </div>
  )
}

function HomeHandoffRows({ open, all }: { open: Handoff[]; all: Handoff[] }): React.JSX.Element {
  return (
    <ul className="home-handoffs__list">
      {open.map((handoff, index) => {
        const blockerNumber = blockerNumberOf(handoff, all, open)
        return (
          <li key={handoff.id}>
            <HandoffRow
              handoff={handoff}
              number={index + 1}
              blockerNumber={blockerNumber}
              showPlace
              selected={false}
              onSelect={() => openOnHandoffsScreen(handoff)}
            />
            {index === 0 && <NextStep handoff={handoff} waits={blockerNumber !== null} />}
          </li>
        )
      })}
    </ul>
  )
}

/** Home's list of open handoffs as compact rows, in the order to do them. Nothing when none. */
export function HomeHandoffs(): React.JSX.Element | null {
  const handoffs = useHandoffsStore((s) => s.handoffs)
  const open = useMemo(() => orderHandoffs(handoffs), [handoffs])
  if (open.length === 0) return null
  return (
    <section className="move" aria-label="Handoffs">
      <header className="move__header">
        <ListChecks aria-hidden="true" className="move__header-icon" />
        <h2 className="move__title">Handoffs · {open.length}</h2>
        <SeeAllHandoffs />
      </header>
      <HomeHandoffRows open={open} all={handoffs} />
    </section>
  )
}
