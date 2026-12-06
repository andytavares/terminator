import React from 'react'
import { LaneNote, StateTag } from '@terminator/extension-ui'
import { findingLabel, findingState } from '../../review/review-state'
import { RichContent } from './RichContent'
import type { FindingSeverity } from '../../schemas/review-agent.schema'

interface Props {
  severity: FindingSeverity
  body: string
}

/** A dashed, agent-authored note in the diff (R5). Private to the reviewer. */
export function AgentNote({ severity, body }: Props) {
  const header = (
    <>
      Agent note · private ·{' '}
      <StateTag state={findingState(severity)} label={findingLabel(severity)} />
    </>
  )
  return (
    <LaneNote lane="agent" header={header}>
      <RichContent>{body}</RichContent>
    </LaneNote>
  )
}
