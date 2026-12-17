import React from 'react'
import { LaneNote, StateTag } from '@terminator/extension-ui'
import { findingLabel, findingState } from '../../review/review-state'
import { useReviewUiStore, type ComposerRequest } from '../../stores/review-ui.store'
import { RichContent } from './RichContent'
import type { AgentFinding } from '../../schemas/review-agent.schema'

/** The comment composer on the finding's lines, pre-filled with it. */
export function findingComposer(finding: AgentFinding): ComposerRequest {
  return {
    path: finding.path,
    side: finding.side,
    line: finding.endLine,
    startLine: finding.startLine !== finding.endLine ? finding.startLine : null,
    body: `${finding.title}\n\n${finding.body}`,
    fromFindingId: finding.id,
  }
}

/** A dashed, agent-authored note in the diff (R5). Private to the reviewer until it becomes a
 *  comment. */
export function AgentNote({ finding }: { finding: AgentFinding }) {
  const requestComposer = useReviewUiStore((s) => s.requestComposer)
  const header = (
    <>
      Agent note · private ·{' '}
      <StateTag state={findingState(finding.severity)} label={findingLabel(finding.severity)} />
    </>
  )
  const actions = (
    <button
      type="button"
      className="rs-btn"
      onClick={() => requestComposer(findingComposer(finding))}
    >
      Turn into a comment
    </button>
  )
  return (
    <LaneNote lane="agent" header={header} actions={actions}>
      <RichContent>{finding.body}</RichContent>
    </LaneNote>
  )
}
