import { describe, it, expect } from 'vitest'
import { shortDuration } from '../../../../src/components/agent/duration'

describe('shortDuration', () => {
  it('counts seconds under a minute, rounding down', () => {
    expect(shortDuration(0)).toBe('0s')
    expect(shortDuration(45_900)).toBe('45s')
  })

  it('gives minutes and seconds under an hour', () => {
    expect(shortDuration(134_000)).toBe('2m 14s')
    expect(shortDuration(120_000)).toBe('2m 0s')
  })

  it('gives hours and minutes from an hour on', () => {
    expect(shortDuration(3_780_000)).toBe('1h 3m')
  })
})
