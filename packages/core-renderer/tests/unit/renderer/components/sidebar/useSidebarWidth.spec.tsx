import { describe, it, expect, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useSidebarWidth } from '../../../../../src/components/sidebar/useSidebarWidth'

const sidebarWidthVariable = (): string =>
  document.documentElement.style.getPropertyValue('--sidebar-w')

afterEach(() => {
  localStorage.clear()
  document.documentElement.style.removeProperty('--sidebar-w')
})

// What sits beside the deck, like the Alerts panel, reads its width from --sidebar-w.
describe('useSidebarWidth — the --sidebar-w variable', () => {
  it('sets the stored width on the document', () => {
    localStorage.setItem('terminator.sidebar.width', '300')
    renderHook(() => useSidebarWidth())
    expect(sidebarWidthVariable()).toBe('300px')
  })

  it('follows a reset back to the default width', () => {
    localStorage.setItem('terminator.sidebar.width', '400')
    const { result } = renderHook(() => useSidebarWidth())
    act(() => result.current.onResizeDoubleClick())
    expect(sidebarWidthVariable()).toBe('252px')
  })
})
