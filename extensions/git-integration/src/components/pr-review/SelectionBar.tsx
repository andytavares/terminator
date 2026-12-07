import React from 'react'
import { Button } from '@terminator/extension-ui'

interface Props {
  onAskAgent: () => void
  onExplain: () => void
}

/** The agent actions under a selection that cannot hold a draft, because it touches revealed
 *  lines GitHub cannot comment on. */
export function SelectionBar(props: Props) {
  return (
    <div className="rs-float" onClick={(e) => e.stopPropagation()}>
      <Button size="sm" onClick={props.onAskAgent}>
        Ask agent
      </Button>
      <Button size="sm" onClick={props.onExplain}>
        Explain
      </Button>
    </div>
  )
}
