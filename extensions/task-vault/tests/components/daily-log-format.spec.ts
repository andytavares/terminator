import { describe, it, expect } from 'vitest'
import { formatDayHeading, formatDueWords } from '../../src/components/daily-log-format'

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
