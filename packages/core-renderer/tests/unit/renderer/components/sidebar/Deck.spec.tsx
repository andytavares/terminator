import { describe, it, expect, beforeEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useDeckGrouping } from '../../../../../src/components/sidebar/deck-grouping'
import { useSettingsStore } from '../../../../../src/stores/settings.store'
import { defaultGlobalSettings } from '../../../../../../core-shared/src/settings-defaults'
import type { SidebarMode } from '../../../../../../core-shared/src/schemas/settings.schema'

const setSidebarMode = (sidebarMode: SidebarMode) => {
  const settings = defaultGlobalSettings('/bin/zsh')
  useSettingsStore.setState({
    globalSettings: { ...settings, ui: { ...settings.ui, sidebarMode } },
  })
}

beforeEach(() => {
  useSettingsStore.setState({ globalSettings: defaultGlobalSettings('/bin/zsh') })
})

describe('useDeckGrouping', () => {
  it.each([
    ['tree', 'repo'],
    ['inbox', 'state'],
  ] as const)('groups work by default as the %s sidebar setting says: %s', (mode, grouping) => {
    setSidebarMode(mode)
    const { result } = renderHook(() => useDeckGrouping())
    expect(result.current.grouping).toBe(grouping)
  })

  it('keeps the grouping the operator picks over the setting', () => {
    setSidebarMode('inbox')
    const { result } = renderHook(() => useDeckGrouping())
    act(() => result.current.setGrouping('task'))
    expect(result.current.grouping).toBe('task')
  })
})
