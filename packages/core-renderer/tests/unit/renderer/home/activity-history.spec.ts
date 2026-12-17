import { describe, it, expect, beforeEach } from 'vitest'
import {
  ACTIVITY_MINUTES,
  activityLine,
  forgetActivity,
  recordActivity,
} from '../../../../src/home/activity-history'

const MINUTE = 60_000
const now = Date.UTC(2026, 11, 17, 10, 30)

beforeEach(() => {
  forgetActivity('claude-1')
  forgetActivity('claude-2')
})

describe('activityLine', () => {
  it('counts each minute of output, oldest minute first and this minute last', () => {
    recordActivity('claude-1', now - 2 * MINUTE)
    recordActivity('claude-1', now - 2 * MINUTE + 1000)
    recordActivity('claude-1', now)

    const line = activityLine(['claude-1'], now)

    expect(line).toHaveLength(ACTIVITY_MINUTES)
    expect(line.slice(-3)).toEqual([2, 0, 1])
  })

  it('adds up every session of a task', () => {
    recordActivity('claude-1', now)
    recordActivity('claude-2', now)

    expect(activityLine(['claude-1', 'claude-2'], now).at(-1)).toBe(2)
  })

  it('drops output older than the window', () => {
    recordActivity('claude-1', now - ACTIVITY_MINUTES * MINUTE)

    expect(activityLine(['claude-1'], now).every((count) => count === 0)).toBe(true)
  })

  it('is empty for a task with no recorded output', () => {
    expect(activityLine(['claude-1'], now)).toEqual([])
  })
})
