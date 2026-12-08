import { describe, it, expect, vi } from 'vitest'
import { TEST_NOW } from '../../src/clock'

const READ_AT_LOAD = new Date().toISOString()

describe('the clock every spec reads', () => {
  it('starts each test at the fixed instant', () => {
    expect(new Date().toISOString()).toBe(TEST_NOW)
  })

  it('starts at the fixed instant when a spec fakes the timers itself', () => {
    vi.useFakeTimers()
    expect(new Date().toISOString()).toBe(TEST_NOW)
  })

  it('is already fixed when a spec module loads, so module-level fixtures read it too', () => {
    expect(READ_AT_LOAD).toBe(TEST_NOW)
  })
})
