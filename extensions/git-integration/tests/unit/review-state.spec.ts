import { describe, it, expect } from 'vitest'
import type { AgentFinding, AgentRun } from '../../src/schemas/review-agent.schema'
import {
  checkState,
  findingLabel,
  findingState,
  openFindingsOfLatestRun,
} from '../../src/review/review-state'

describe('findingState()', () => {
  it.each([
    { severity: 'must-fix', state: 'blocking' },
    { severity: 'question', state: 'attention' },
    { severity: 'suggestion', state: 'neutral' },
    { severity: 'nit', state: 'neutral' },
  ] as const)('answers $state for a $severity finding', ({ severity, state }) => {
    expect(findingState(severity)).toBe(state)
  })
})

describe('findingLabel()', () => {
  it.each([
    { severity: 'must-fix', label: 'Must fix' },
    { severity: 'question', label: 'Question' },
    { severity: 'suggestion', label: 'Suggestion' },
    { severity: 'nit', label: 'Nit' },
  ] as const)('names a $severity finding "$label"', ({ severity, label }) => {
    expect(findingLabel(severity)).toBe(label)
  })
})

describe('checkState()', () => {
  it.each([
    { check: 'fail', state: 'blocking' },
    { check: 'pending', state: 'attention' },
    { check: 'pass', state: 'ready' },
    { check: 'skipped', state: 'neutral' },
    { check: 'unknown', state: 'neutral' },
  ] as const)('answers $state for a $check check', ({ check, state }) => {
    expect(checkState(check)).toBe(state)
  })
})

function finding(id: string, dismissed = false): AgentFinding {
  return { id, dismissed } as AgentFinding
}

function run(id: string, overrides: Partial<AgentRun>): AgentRun {
  return { id, prNumber: 7, status: 'done', findings: [], ...overrides } as AgentRun
}

describe('openFindingsOfLatestRun()', () => {
  // Runs are stored newest first.
  it('counts only the newest finished run of the pull request, not every run', () => {
    const runs = [
      run('running', { status: 'running', findings: [finding('r')] }),
      run('newest', { findings: [finding('a'), finding('b', true)] }),
      run('older', { findings: [finding('c'), finding('d')] }),
      run('other-pr', { prNumber: 8, findings: [finding('e')] }),
    ]
    expect(openFindingsOfLatestRun(runs, 7).map((f) => f.id)).toEqual(['a'])
  })

  it('finds nothing for a pull request with no finished run', () => {
    expect(openFindingsOfLatestRun([run('failed', { status: 'failed' })], 7)).toEqual([])
  })
})
