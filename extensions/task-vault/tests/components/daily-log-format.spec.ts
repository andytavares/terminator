import { describe, it, expect } from 'vitest'
import {
  capturedAgo,
  formatDayHeading,
  formatDueWords,
} from '../../src/components/daily-log-format'

describe('formatDueWords', () => {
  const today = new Date(2026, 11, 14)

  it('says a near day as a word and a later one as weekday and date', () => {
    expect(
      ['2026-12-15', '2026-12-17', '2027-01-05'].map((iso) => formatDueWords(iso, today))
    ).toEqual(['Tomorrow', 'Thu 17', 'Tue 5 Jan'])
  })

  it('shows a due date typed in free text as it was typed', () => {
    expect(formatDueWords('friday', today)).toBe('friday')
  })
})

describe('formatDayHeading', () => {
  it('names the day and month in full', () => {
    expect(formatDayHeading('2026-12-14')).toBe('Monday 14 December')
  })

  it('shows a due date typed in free text as it was typed', () => {
    expect(formatDayHeading('friday')).toBe('friday')
  })
})

describe('capturedAgo', () => {
  const now = new Date(2026, 11, 14, 9, 0)
  const at = (month: number, day: number, hour = 12) =>
    new Date(2026, month, day, hour).toISOString()

  it('counts calendar days, not 24-hour spans', () => {
    expect(
      [at(11, 14, 8), at(11, 13, 23), at(11, 11), at(11, 1)].map((iso) => capturedAgo(iso, now))
    ).toEqual(['Today', 'Yesterday', '3 days ago', '13 days ago'])
  })

  it('says weeks from three weeks on, and months from two months on', () => {
    expect([at(10, 20), at(9, 1)].map((iso) => capturedAgo(iso, now))).toEqual([
      '3 weeks ago',
      '2 months ago',
    ])
  })
})
