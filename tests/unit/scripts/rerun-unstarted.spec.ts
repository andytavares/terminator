import { describe, expect, it } from 'vitest'
import { MAX_ATTEMPTS, shouldRerun } from '../../../scripts/rerun-unstarted.mjs'

// The annotations GitHub left on Package and macOS Start in CI run 49852636674.
const NOT_ACQUIRED = [
  'The job was not acquired by Runner of type hosted even after multiple attempts',
  'Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.',
]
const passed = (name: string) => ({ name, conclusion: 'success', annotations: [] })
const skipped = (name: string) => ({ name, conclusion: 'skipped', annotations: [] })
const neverStarted = (name: string) => ({
  name,
  conclusion: 'cancelled',
  annotations: NOT_ACQUIRED,
})

// Run 49852636674: every check passed, both macOS jobs waited 15 minutes and never got a runner.
const STARVED_RUN = [
  passed('Check'),
  passed('E2E (1/3)'),
  neverStarted('macOS Start'),
  neverStarted('Package'),
  skipped('Publish'),
]

describe('shouldRerun', () => {
  it('reruns a run whose only unfinished jobs never got a runner', () => {
    expect(shouldRerun(STARVED_RUN, 1)).toBe(true)
  })

  it('keeps a run with a failed check, because that check has its verdict', () => {
    const jobs = [...STARVED_RUN, { name: 'E2E (2/3)', conclusion: 'failure', annotations: [] }]
    expect(shouldRerun(jobs, 1)).toBe(false)
  })

  it('keeps a run a person cancelled, because GitHub left no runner annotation', () => {
    const jobs = [passed('Check'), { name: 'Package', conclusion: 'cancelled', annotations: [] }]
    expect(shouldRerun(jobs, 1)).toBe(false)
  })

  it(`stops once the run has had ${MAX_ATTEMPTS} attempts`, () => {
    expect(shouldRerun(STARVED_RUN, MAX_ATTEMPTS - 1)).toBe(true)
    expect(shouldRerun(STARVED_RUN, MAX_ATTEMPTS)).toBe(false)
  })
})
