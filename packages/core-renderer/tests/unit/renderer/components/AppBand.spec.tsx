import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { isInaccessible, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppBand } from '../../../../src/components/sidebar/AppBand'
import { useExtensionRegistry } from '../../../../src/extensions/registry'
import { useSettingsPanel } from '../../../../src/stores/settings-panel.store'
import { useNotificationStore } from '../../../../src/stores/notification.store'
import { useDeskSelection } from '../../../../src/components/home/desk-selection'
import { useHomeView } from '../../../../src/components/home/home-view'

const noop = () => null

const showPlaces = (activeGlobalTabId: string | null) =>
  useExtensionRegistry.setState({
    activeGlobalTabId,
    globalTabs: new Map([
      // Inserted out of order: the band sorts core's places before the extensions'.
      [
        'notes',
        {
          id: 'notes',
          label: 'Notes',
          component: noop,
          sortOrder: 1,
          icon: <svg data-testid="i-notes" />,
        },
      ],
      [
        'core.home',
        { id: 'core.home', label: 'Home', component: noop, badge: 2, badgeLabel: '2 need you' },
      ],
      ['core.envs', { id: 'core.envs', label: 'Environments', caption: 'Envs', component: noop }],
      ['secret', { id: 'secret', label: 'Secret', component: noop, hidden: true }],
    ]),
  })

const renderBand = (
  handlers: { onOpenQuickActions?: () => void; onOpenSettings?: () => void } = {}
) =>
  render(
    <AppBand
      onOpenQuickActions={handlers.onOpenQuickActions ?? vi.fn()}
      onOpenSettings={handlers.onOpenSettings ?? vi.fn()}
    />
  )

const places = () => within(screen.getByRole('navigation', { name: 'Places' }))

beforeEach(() => {
  useSettingsPanel.getState().close()
  useNotificationStore.setState({ panelOpen: false, unreadCount: 0 })
})

describe('AppBand — the places', () => {
  it("lists every shown place by its caption, core's first, and marks the current one", () => {
    showPlaces('core.envs')
    renderBand()
    const entries = places()
      .getAllByRole('button')
      .map((button) => [
        button.getAttribute('aria-label'),
        button.textContent,
        button.getAttribute('aria-current'),
      ])
    expect(entries).toEqual([
      ['Home, 2 need you', 'Home2', null],
      ['Environments', 'Envs', 'page'],
      ['Notes', 'Notes', null],
    ])
  })

  it('hides the icon from assistive technology, because the label carries it', () => {
    showPlaces(null)
    renderBand()
    expect(isInaccessible(screen.getByTestId('i-notes'))).toBe(true)
  })
})

describe('AppBand — choosing a place', () => {
  it('shows the place chosen in the band', async () => {
    const user = userEvent.setup()
    showPlaces(null)
    renderBand()
    await user.click(places().getByRole('button', { name: 'Notes' }))
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('notes')
  })

  it('leaves the current place when it is chosen again', async () => {
    const user = userEvent.setup()
    showPlaces('notes')
    renderBand()
    await user.click(places().getByRole('button', { name: 'Notes' }))
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBeNull()
  })
})

describe('AppBand — Home', () => {
  beforeEach(() => {
    useDeskSelection.setState({ selectedThreadKey: null, openThreadKey: null })
    useHomeView.setState({ view: 'desk' })
  })

  it('stays on Today with no task page when Home is chosen while shown', async () => {
    const user = userEvent.setup()
    showPlaces('core.home')
    useDeskSelection.setState({ openThreadKey: 'task-1' })
    useHomeView.setState({ view: 'insights' })
    renderBand()
    await user.click(places().getByRole('button', { name: /^Home/ }))
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.home')
    expect(useDeskSelection.getState().openThreadKey).toBeNull()
    expect(useHomeView.getState().view).toBe('desk')
  })

  it('shows Today with no task page when Home is chosen from another place', async () => {
    const user = userEvent.setup()
    showPlaces('notes')
    useDeskSelection.setState({ openThreadKey: 'task-1' })
    useHomeView.setState({ view: 'scheduled' })
    renderBand()
    await user.click(places().getByRole('button', { name: /^Home/ }))
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.home')
    expect(useDeskSelection.getState().openThreadKey).toBeNull()
    expect(useHomeView.getState().view).toBe('desk')
  })
})

describe('AppBand — over Settings', () => {
  it('marks no place current while Settings covers the stage', () => {
    showPlaces('notes')
    useSettingsPanel.getState().open()
    renderBand()
    const notes = places().getByRole('button', { name: 'Notes' })
    expect(notes.hasAttribute('aria-current')).toBe(false)
  })

  it('leaves Settings for the place chosen, even the one Settings covered', async () => {
    const user = userEvent.setup()
    showPlaces('notes')
    useSettingsPanel.getState().open()
    renderBand()
    await user.click(places().getByRole('button', { name: 'Notes' }))
    expect(useSettingsPanel.getState().section).toBeNull()
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('notes')
  })
})

describe('AppBand — its foot', () => {
  it('opens Quick actions', async () => {
    const onOpenQuickActions = vi.fn()
    showPlaces(null)
    renderBand({ onOpenQuickActions })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Quick actions (⌘P)' }))
    expect(onOpenQuickActions).toHaveBeenCalledOnce()
  })

  it('opens Settings', async () => {
    const onOpenSettings = vi.fn()
    showPlaces(null)
    renderBand({ onOpenSettings })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Settings (⌘,)' }))
    expect(onOpenSettings).toHaveBeenCalledOnce()
  })

  it('opens the notifications and names the unread count', async () => {
    useNotificationStore.setState({ unreadCount: 3 })
    showPlaces(null)
    renderBand()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Notifications (3 unread)' }))
    expect(useNotificationStore.getState().panelOpen).toBe(true)
  })
})
