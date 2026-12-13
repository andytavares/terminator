import React from 'react'
import { CircleCheck } from 'lucide-react'
import { Button, Kbd } from '@terminator/extension-ui'
import { plural } from '@terminator/extension-sdk/plain'
import { useStartWorkStore } from './start-work'
import { openHandoffCount, useHandoffsStore } from '../../stores/handoffs.store'
import type { DeskState } from './useDeskModel'
import './YourMove.css'

/** "Nothing needs you.", or with open handoffs "No session needs you. 4 handoffs to do." */
export function QuietHeadline(): React.JSX.Element {
  const handoffs = useHandoffsStore((s) => openHandoffCount(s.handoffs))
  if (handoffs === 0) return <b>Nothing needs you.</b>
  return (
    <>
      <b>No session needs you.</b>{' '}
      <span>{`${handoffs} ${plural(handoffs, 'handoff')} to do.`}</span>
    </>
  )
}

/** What replaces the band when nothing waits on the operator. */
export function QuietDesk({
  desk,
}: {
  desk: Pick<DeskState, 'counts' | 'doneToday'>
}): React.JSX.Element {
  const working = desk.counts.agentsWorking
  return (
    <div className="quiet">
      <CircleCheck aria-hidden="true" className="quiet__icon" />
      <span>
        <QuietHeadline />{' '}
        {working > 0 && `${working} ${working === 1 ? 'agent is' : 'agents are'} working. `}
        Settled today: {desk.doneToday}.
      </span>
      <Button size="sm" onClick={() => useStartWorkStore.getState().openLauncher()}>
        Start work <Kbd>⌘N</Kbd>
      </Button>
    </div>
  )
}
