import { describe, it, expect } from 'vitest'
import { checkState, findingLabel, findingState } from '../../src/review/review-state'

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
