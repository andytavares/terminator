import { describe, expect, it } from 'vitest'
import { isPending, unfinishedWork } from '../../../../test-support/src/pending'
import { logStartupEnded, STARTUP_ENDED } from '../../../src/startup-ended'

describe('the startup-ended line', () => {
  it.each([
    { first: 'windowLoaded', second: 'extensionsActivated' },
    { first: 'extensionsActivated', second: 'windowLoaded' },
  ] as const)('is logged once, and not when only $first happened', async ({ first, second }) => {
    const milestones = { windowLoaded: unfinishedWork(), extensionsActivated: unfinishedWork() }
    const lines: string[] = []
    const logging = logStartupEnded(
      {
        windowLoaded: milestones.windowLoaded.done,
        extensionsActivated: milestones.extensionsActivated.done,
      },
      (line) => lines.push(line)
    )

    milestones[first].finish()
    expect(await isPending(logging)).toBe(true)
    expect(lines).toEqual([])

    milestones[second].finish()
    await logging
    expect(lines).toEqual([STARTUP_ENDED])
  })
})
