import { describe, it, expect } from 'vitest'
import { storedParkedOf } from '../../../../src/home/stored-shapes'

describe('storedParkedOf', () => {
  it('reads keys with when each was parked', () => {
    expect(storedParkedOf({ 'linear:TAV-20': 10 }, 99)).toEqual({ 'linear:TAV-20': 10 })
  })

  it("reads the first version's bare keys as parked now", () => {
    expect(storedParkedOf(['linear:TAV-20'], 99)).toEqual({ 'linear:TAV-20': 99 })
  })

  it.each([
    ['a list with a non-key', [1]],
    ['a time that is not a number', { k: 'soon' }],
    ['nothing', null],
  ])('refuses %s', (_name, value) => {
    expect(storedParkedOf(value, 99)).toBeNull()
  })
})
