import React from 'react'
import { describe, it, expect, beforeEach } from 'vitest'
import { act, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DeckPlaces } from '../../../../../src/components/sidebar/DeckPlaces'
import { useDeckGrouping } from '../../../../../src/components/sidebar/deck-grouping'
import { useExtensionRegistry } from '../../../../../src/extensions/registry'
import { useSettingsStore } from '../../../../../src/stores/settings.store'
import { useSettingsPanel } from '../../../../../src/stores/settings-panel.store'
import { defaultGlobalSettings } from '../../../../../../core-shared/src/settings-defaults'
import type { SidebarMode } from '../../../../../../core-shared/src/schemas/settings.schema'

const noop = () => null

const showPlaces = (activeGlobalTabId: string | null) =>
  useExtensionRegistry.setState({
    activeGlobalTabId,
    globalTabs: new Map([
      // Inserted out of order: the deck sorts core's places before the extensions'.
      ['notes', { id: 'notes', label: 'Notes', component: noop, sortOrder: 1 }],
      ['core.home', { id: 'core.home', label: 'Home', component: noop, badge: 2 }],
      ['core.overview', { id: 'core.overview', label: 'Wall', component: noop }],
      ['secret', { id: 'secret', label: 'Secret', component: noop, hidden: true }],
    ]),
  })

const setSidebarMode = (sidebarMode: SidebarMode) => {
  const settings = defaultGlobalSettings('/bin/zsh')
  useSettingsStore.setState({
    globalSettings: { ...settings, ui: { ...settings.ui, sidebarMode } },
  })
}

beforeEach(() => {
  useSettingsStore.setState({ globalSettings: defaultGlobalSettings('/bin/zsh') })
  useSettingsPanel.getState().close()
})

describe('DeckPlaces', () => {
  it("lists every shown place by its label, core's first, and marks the current one", () => {
    showPlaces('core.overview')
    render(<DeckPlaces />)
    const places = screen
      .getAllByRole('button')
      .map((button) => [button.textContent, button.getAttribute('aria-current')])
    expect(places).toEqual([
      ['Home2', null],
      ['Wall', 'page'],
      ['Notes', null],
    ])
  })

  it('shows the place chosen in the deck', async () => {
    const user = userEvent.setup()
    showPlaces(null)
    render(<DeckPlaces />)
    await user.click(screen.getByRole('button', { name: 'Wall' }))
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.overview')
  })
})

describe('DeckPlaces over Settings', () => {
  it('marks no place current while Settings covers the stage', () => {
    showPlaces('core.overview')
    useSettingsPanel.getState().open()
    render(<DeckPlaces />)
    const wall = screen.getByRole('button', { name: 'Wall' })
    expect(wall.hasAttribute('aria-current')).toBe(false)
  })

  it('leaves Settings for the place chosen, even the one Settings covered', async () => {
    const user = userEvent.setup()
    showPlaces('core.overview')
    useSettingsPanel.getState().open()
    render(<DeckPlaces />)
    await user.click(screen.getByRole('button', { name: 'Wall' }))
    expect(useSettingsPanel.getState().section).toBeNull()
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.overview')
  })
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
