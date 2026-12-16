import React from 'react'
import { plural } from '@terminator/extension-sdk/plain'
import { openHandoffCount, useHandoffsStore } from '../../stores/handoffs.store'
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
