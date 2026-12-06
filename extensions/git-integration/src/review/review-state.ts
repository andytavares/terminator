import type { StateTagState } from '@terminator/extension-ui'
import type { AgentFinding, AgentRun, FindingSeverity } from '../schemas/review-agent.schema'
import type { StatusCheck } from '../schemas/pr-review.schema'

// Suggestions and nits block nothing, so they carry no state colour.
const FINDING_STATE: Record<FindingSeverity, StateTagState> = {
  'must-fix': 'blocking',
  question: 'attention',
  suggestion: 'neutral',
  nit: 'neutral',
}

const FINDING_LABEL: Record<FindingSeverity, string> = {
  'must-fix': 'Must fix',
  question: 'Question',
  suggestion: 'Suggestion',
  nit: 'Nit',
}

const CHECK_STATE: Record<StatusCheck['state'], StateTagState> = {
  fail: 'blocking',
  pending: 'attention',
  pass: 'ready',
  skipped: 'neutral',
  unknown: 'neutral',
}

/** Whether an agent finding blocks the merge. */
export function findingState(severity: FindingSeverity): StateTagState {
  return FINDING_STATE[severity]
}

/** A finding's severity in words: "Must fix". */
export function findingLabel(severity: FindingSeverity): string {
  return FINDING_LABEL[severity]
}

/** Whether a status check, or the summary of several, blocks the merge. */
export function checkState(state: StatusCheck['state']): StateTagState {
  return CHECK_STATE[state]
}

/** The open findings of the pull request's newest finished run. Runs are stored newest first. */
export function openFindingsOfLatestRun(runs: AgentRun[], prNumber: number): AgentFinding[] {
  const run = runs.find((r) => r.prNumber === prNumber && r.status === 'done')
  return run ? run.findings.filter((f) => !f.dismissed) : []
}
