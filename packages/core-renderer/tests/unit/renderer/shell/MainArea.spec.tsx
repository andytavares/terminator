import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MainArea } from '../../../../src/shell/MainArea'
import { useExtensionRegistry } from '../../../../src/extensions/registry'
import { useSettingsStore } from '../../../../src/stores/settings.store'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { defaultGlobalSettings } from '../../../../../core-shared/src/settings-defaults'

beforeEach(() => {
  useExtensionRegistry.setState({ activeGlobalTabId: null, activeWorkspaceTabId: null })
  useWorkspaceStore.setState({ scratchActive: false, activeProjectId: null })
  const settings = defaultGlobalSettings('/bin/zsh')
  useSettingsStore.setState({
    globalSettings: { ...settings, ui: { ...settings.ui, hasSeenWelcome: false } },
  })
})

describe('MainArea — the welcome', () => {
  // With no branch open there is nowhere for a new tab to go, so the welcome does not offer one.
  it('offers only the actions that can run before a branch is open', () => {
    render(
      <MainArea
        onNewTab={vi.fn()}
        onOpenQuickActions={vi.fn()}
        onOpenSettings={vi.fn()}
        editNoteSessionId={null}
      />
    )
    expect(screen.getByRole('heading', { name: 'Welcome to Terminator' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /New Tab/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Quick actions/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Open Settings/ })).toBeTruthy()
  })
})
