import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useAsksOnHome, useListedOnHome } from '../../../../../src/components/home/asks-on-home'
import type { DeskAsk } from '../../../../../src/home/core-asks'

const askWithId = (id: string) => ({ id }) as DeskAsk
const listed = () => [...useAsksOnHome.getState().ids]

beforeEach(() => useAsksOnHome.getState().show([]))

describe('useListedOnHome', () => {
  it('publishes the asks a Home section lists', () => {
    renderHook(() => useListedOnHome([askWithId('core:answer:s1'), askWithId('core:answer:s2')]))
    expect(listed()).toEqual(['core:answer:s1', 'core:answer:s2'])
  })

  it('follows the list as asks come and go', () => {
    const { rerender } = renderHook(({ asks }) => useListedOnHome(asks), {
      initialProps: { asks: [askWithId('core:answer:s1')] },
    })
    rerender({ asks: [] })
    expect(listed()).toEqual([])
  })

  it('clears the list when the section stops showing', () => {
    const { unmount } = renderHook(() => useListedOnHome([askWithId('core:answer:s1')]))
    unmount()
    expect(listed()).toEqual([])
  })
})
