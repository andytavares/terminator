import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ShellTopBar } from '../../../../src/shell/ShellTopBar'
import { TopBarActions, TopBarSlotsProvider } from '../../../../src/shell/top-bar-slots'
import { useExtensionRegistry } from '../../../../src/extensions/registry'

beforeEach(() => {
  useExtensionRegistry.setState({
    activeGlobalTabId: 'core.overview',
    globalTabs: new Map([
      ['core.overview', { id: 'core.overview', label: 'Wall', component: () => null }],
    ]),
  })
})

describe('ShellTopBar', () => {
  it('opens Quick Actions from the command field', async () => {
    const user = userEvent.setup()
    const onOpenQuickActions = vi.fn()
    render(
      <TopBarSlotsProvider>
        <ShellTopBar onOpenQuickActions={onOpenQuickActions} />
      </TopBarSlotsProvider>
    )
    await user.click(
      screen.getByRole('button', { name: /Search tasks, start work, or ask an agent/ })
    )
    expect(onOpenQuickActions).toHaveBeenCalledOnce()
  })

  it("titles the bar with the place shown and holds the page's actions", () => {
    render(
      <TopBarSlotsProvider>
        <ShellTopBar onOpenQuickActions={vi.fn()} />
        <TopBarActions>
          <button>New chat</button>
        </TopBarActions>
      </TopBarSlotsProvider>
    )
    const bar = within(screen.getByRole('banner'))
    expect(bar.getByText('Wall')).toBeTruthy()
    expect(bar.getByRole('button', { name: 'New chat' })).toBeTruthy()
  })
})
