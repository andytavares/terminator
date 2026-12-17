import { describe, it, expect } from 'vitest'
import { uptimeLabel, uptimeSentence } from '../../../../../src/components/environments/uptime'

const NOW = Date.parse('2026-12-16T12:00:00.000Z')
const MINUTE_MS = 60_000
const startedAgo = (ms: number) => new Date(NOW - ms).toISOString()

describe('uptimeLabel', () => {
  it('counts minutes in the first hour', () => {
    expect(uptimeLabel(startedAgo(14 * MINUTE_MS + 40_000), NOW)).toBe('Up 14m')
  })

  it('says one minute for an environment that came up seconds ago', () => {
    expect(uptimeLabel(startedAgo(20_000), NOW)).toBe('Up 1m')
  })

  it('counts hours and minutes within the first day', () => {
    expect(uptimeLabel(startedAgo((3 * 60 + 12) * MINUTE_MS), NOW)).toBe('Up 3h 12m')
  })

  it('counts days and hours after the first day', () => {
    expect(uptimeLabel(startedAgo((2 * 24 * 60 + 4 * 60 + 30) * MINUTE_MS), NOW)).toBe('Up 2d 4h')
  })

  it('gives nothing when the start time is unknown', () => {
    expect(uptimeLabel(null, NOW)).toBeNull()
  })
})

describe('uptimeSentence', () => {
  it('says the minutes in the first hour', () => {
    expect(uptimeSentence(startedAgo(14 * MINUTE_MS), NOW)).toBe('Up for 14 minutes.')
  })

  it('says one minute in the singular', () => {
    expect(uptimeSentence(startedAgo(20_000), NOW)).toBe('Up for 1 minute.')
  })

  it('says the whole hours within the first day', () => {
    expect(uptimeSentence(startedAgo((3 * 60 + 12) * MINUTE_MS), NOW)).toBe('Up for 3 hours.')
  })

  it('says the whole days after the first day', () => {
    expect(uptimeSentence(startedAgo(26 * 60 * MINUTE_MS), NOW)).toBe('Up for 1 day.')
  })

  it('gives nothing when the start time is unknown', () => {
    expect(uptimeSentence(null, NOW)).toBeNull()
  })
})
