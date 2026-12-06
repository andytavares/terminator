import React from 'react'
import { StateTag } from '@terminator/extension-ui'
import { findingLabel, findingState } from '../../review/review-state'
import { RichContent } from './RichContent'
import type { FindingSeverity } from '../../schemas/review-agent.schema'

interface Props {
  severity: FindingSeverity
  body: string
}

/** A dashed, agent-authored note in the diff (R5). Private to the reviewer. */
export function AgentNote({ severity, body }: Props) {
  return (
    <div className="rs-thread rs-thread--agent">
      <div className="rs-thread-th">
        Agent note · private ·{' '}
        <StateTag state={findingState(severity)} label={findingLabel(severity)} />
      </div>
      <div className="rs-thread-bd">
        <RichContent>{body}</RichContent>
      </div>
    </div>
  )
}
