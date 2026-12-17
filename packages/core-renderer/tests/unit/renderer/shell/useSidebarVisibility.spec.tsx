import React from 'react'
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useSidebarVisibility } from '../../../../src/shell/useSidebarVisibility'
import { useExtensionRegistry } from '../../../../src/extensions/registry'

// A stand-in for the shell: the deck element is in the DOM or it is not.
function Shell(): React.JSX.Element {
  const { sidebarVisible, toggleSidebar } = useSidebarVisibility()
  return (
    <div>
      {sidebarVisible && <nav aria-label="deck" />}
      <button onClick={toggleSidebar}>toggle</button>
    </div>
  )
}

const hasDeck = () => screen.queryByRole('navigation', { name: 'deck' }) !== null
const showTab = (tabId: string | null) =>
  act(() => useExtensionRegistry.setState({ activeGlobalTabId: tabId }))

beforeEach(() => {
  useExtensionRegistry.setState({
    activeGlobalTabId: null,
    globalTabs: new Map([
      [
        'terminator.task-vault',
        { id: 'terminator.task-vault', label: 'Vault', component: () => null, ownNavigation: true },
      ],
    ]),
  })
})

describe('useSidebarVisibility', () => {
  it.each(['core.home', 'terminator.task-vault'])(
    'keeps the deck on %s, since the deck holds the way to every other place (ADR 175)',
    (tabId) => {
      showTab(tabId)
      render(<Shell />)
      expect(hasDeck()).toBe(true)
    }
  )

  it('hides the deck on a toggle and keeps it hidden from place to place', async () => {
    const user = userEvent.setup()
    showTab('core.overview')
    render(<Shell />)
    await user.click(screen.getByRole('button', { name: 'toggle' }))
    showTab('core.home')
    expect(hasDeck()).toBe(false)
  })
})
