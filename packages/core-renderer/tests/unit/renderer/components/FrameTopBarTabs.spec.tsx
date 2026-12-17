import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import {
  FRAME_TABS_MESSAGE,
  SELECT_TAB_MESSAGE,
  TABS_SHOWN_MESSAGE,
} from '../../../../../core-shared/src/frame-wire'
import { ExtensionPanelPortal } from '../../../../src/components/ExtensionPanelPortal.js'
import { TopBarHost } from '../shell/top-bar-host'

const VAULT_TABS = [
  { id: 'daily', label: 'Today', count: 3 },
  { id: 'inbox', label: 'Inbox' },
  { id: 'forge', label: 'Forge', count: 2, accessibleName: 'Forge, 2 need you' },
]

beforeEach(() => {
  vi.stubGlobal('electronAPI', {
    extension: { openFramePort: vi.fn() },
    extensionEvents: { onExtensionRendererReload: () => () => {} },
  })
})

function frameIn(host: HTMLElement): HTMLIFrameElement {
  return host.querySelector('iframe') as HTMLIFrameElement
}

function renderInTopBar(): { frame: HTMLIFrameElement; unmount: () => void } {
  const rendered = render(
    React.createElement(
      TopBarHost,
      null,
      React.createElement(ExtensionPanelPortal, {
        extensionId: 'com.terminator.task-vault',
        viewParam: 'main',
        isActive: true,
      })
    )
  )
  return { frame: frameIn(rendered.container), unmount: rendered.unmount }
}

function tabsMessage(
  source: MessageEventSource | null,
  tabs = VAULT_TABS,
  current = 'daily'
): void {
  act(() => {
    const event = new MessageEvent('message', {
      data: { type: FRAME_TABS_MESSAGE, label: 'Vault sections', tabs, current },
    })
    Object.defineProperty(event, 'source', { value: source })
    window.dispatchEvent(event)
  })
}

function sectionsInTopBar(): HTMLElement | null {
  return within(screen.getByRole('group', { name: 'Top bar tabs' })).queryByRole('radiogroup', {
    name: 'Vault sections',
  })
}

function checked(name: string): string | null {
  return screen.getByRole('radio', { name }).getAttribute('aria-checked')
}

describe('ExtensionPanelPortal — the frame’s tabs in the top bar', () => {
  it('draws the tabs its own frame declares, with the current one checked', () => {
    const { frame } = renderInTopBar()
    tabsMessage(frame.contentWindow)
    expect(sectionsInTopBar()).not.toBeNull()
    expect(checked('Today 3')).toBe('true')
    expect(checked('Inbox')).toBe('false')
    expect(checked('Forge, 2 need you')).toBe('false')
  })

  it('ignores tabs another window declares', () => {
    renderInTopBar()
    tabsMessage(window)
    expect(sectionsInTopBar()).toBeNull()
  })
})

describe('ExtensionPanelPortal — picking a frame’s tab in the top bar', () => {
  it('tells the frame its tabs are shown, then sends the tab the operator picks', async () => {
    const { frame } = renderInTopBar()
    const post = vi.spyOn(frame.contentWindow as Window, 'postMessage')
    tabsMessage(frame.contentWindow)
    expect(post).toHaveBeenCalledWith(
      { type: TABS_SHOWN_MESSAGE },
      'ext://com.terminator.task-vault'
    )
    await userEvent.click(screen.getByRole('radio', { name: 'Inbox' }))
    expect(post).toHaveBeenCalledWith(
      { type: SELECT_TAB_MESSAGE, tab: 'inbox' },
      'ext://com.terminator.task-vault'
    )
  })

  it('removes the tabs when the frame declares none, and when the frame goes', () => {
    const { frame, unmount } = renderInTopBar()
    tabsMessage(frame.contentWindow)
    tabsMessage(frame.contentWindow, [])
    expect(sectionsInTopBar()).toBeNull()
    tabsMessage(frame.contentWindow)
    unmount()
    expect(screen.queryByRole('radiogroup')).toBeNull()
  })
})
