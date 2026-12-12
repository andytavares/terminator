import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import { HandoffInputSchema } from '../../../../src/schemas/handoff.schema'

const mergeStep = {
  action: 'Merge the pull request',
  where: { kind: 'mac-terminal', folder: '/Users/me/repos/terminator' },
  command: 'gh pr merge 487 --squash',
  expect: 'Merged pull request #487',
  ifNot: 'Paste the error into the agent terminal',
}

const handoff = {
  title: 'Merge PR 487',
  why: 'The release waits on it',
  steps: [mergeStep],
  doneWhen: 'gh pr view 487 says MERGED',
}

const refusal = (input: unknown) => {
  const result = HandoffInputSchema.safeParse(input)
  return result.success ? null : z.prettifyError(result.error)
}

describe('HandoffInputSchema', () => {
  it('accepts a full handoff and trims its strings', () => {
    const parsed = HandoffInputSchema.parse({ ...handoff, title: '  Merge PR 487  ' })
    expect(parsed.title).toBe('Merge PR 487')
    expect(parsed.steps[0].where.folder).toBe('/Users/me/repos/terminator')
  })

  it('refuses a handoff with no steps', () => {
    expect(refusal({ ...handoff, steps: [] })).toContain('steps')
  })

  it('refuses a title that is only spaces', () => {
    expect(refusal({ ...handoff, title: '   ' })).toContain('title')
  })
})

describe('HandoffInputSchema step places', () => {
  it('refuses a command step with no folder and names the field', () => {
    const step = { ...mergeStep, where: { kind: 'mac-terminal' } }
    expect(refusal({ ...handoff, steps: [step] })).toContain(
      'steps[0].where.folder: give the absolute folder the command runs in'
    )
  })

  it('refuses a command step whose folder is relative', () => {
    const step = { ...mergeStep, where: { kind: 'mac-terminal', folder: 'repos/terminator' } }
    expect(refusal({ ...handoff, steps: [step] })).toContain('steps[0].where.folder')
  })

  it('accepts a command step with no folder when it runs in the environment', () => {
    const step = { ...mergeStep, where: { kind: 'environment' } }
    expect(refusal({ ...handoff, steps: [step] })).toBeNull()
  })

  it('accepts a step with no command and no folder', () => {
    const step = { ...mergeStep, command: undefined, where: { kind: 'app' } }
    expect(refusal({ ...handoff, steps: [step] })).toBeNull()
  })

  it('refuses a Mac terminal step with no folder, even without a command', () => {
    const step = { ...mergeStep, command: undefined, where: { kind: 'mac-terminal' } }
    expect(refusal({ ...handoff, steps: [step] })).toContain('steps[0].where.folder')
  })

  it('refuses a browser step with no url and names the field', () => {
    const step = { ...mergeStep, command: undefined, where: { kind: 'browser' } }
    expect(refusal({ ...handoff, steps: [mergeStep, step] })).toContain('steps[1].where.url')
  })
})
