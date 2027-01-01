// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { openDestination } from '../../../../src/shell/open-destination'
import { useExtensionRegistry } from '../../../../src/extensions/registry'
import { useSessionStore } from '../../../../src/stores/session.store'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { useSettingsPanel } from '../../../../src/stores/settings-panel.store'
import { useEnvironmentsStore } from '../../../../src/stores/environments.store'
import { useDeskSelection } from '../../../../src/components/home/desk-selection'
import { useHomeView } from '../../../../src/components/home/home-view'
import {
  projectFixture,
  resetStore,
  terminalSessionOf,
} from '../../../../../test-support/src/renderer-stores'
import { registryState, sessionState } from '../../../../../test-support/src/store-state'

beforeEach(() => {
  resetStore(useExtensionRegistry)
  resetStore(useEnvironmentsStore)
  resetStore(useDeskSelection)
  resetStore(useHomeView)
  resetStore(useSettingsPanel, { section: 'terminal' })
  resetStore(useWorkspaceStore, {
    activeWorkspaceId: 'w1',
    projectsByWorkspaceId: new Map([['w1', [projectFixture({ id: 'p1', workspaceId: 'w1' })]]]),
  })
  resetStore(useSessionStore, {
    sessions: new Map([['s1', terminalSessionOf({ id: 's1', projectId: 'p1' })]]),
  })
})

describe('openDestination — a session', () => {
  it('shows an open session, and leaves Settings, which would cover it', () => {
    openDestination({ kind: 'session', sessionId: 's1' })
    expect(sessionState().getActiveSessionForProject('p1')).toBe('s1')
    expect(useSettingsPanel.getState().section).toBeNull()
  })

  it('asks Home for the task of a closed session', () => {
    openDestination({ kind: 'session', sessionId: 'closed-1' })
    expect(registryState().activeGlobalTabId).toBe('core.home')
    expect(useDeskSelection.getState().requestedSessionId).toBe('closed-1')
  })
})

describe('openDestination — the app’s own screens', () => {
  it('opens Settings on the section', () => {
    openDestination({ kind: 'settings', section: 'extensions' })
    expect(useSettingsPanel.getState().section).toBe('extensions')
  })

  it('opens the Environments tab with the worktree’s panel', () => {
    openDestination({ kind: 'environment', worktree: '/repo/.worktrees/billing' })
    expect(registryState().activeGlobalTabId).toBe('core.environments')
    expect(useEnvironmentsStore.getState().panelWorktree).toBe('/repo/.worktrees/billing')
  })

  it('opens Home on Today', () => {
    useHomeView.setState({ view: 'insights' })
    openDestination({ kind: 'home' })
    expect(registryState().activeGlobalTabId).toBe('core.home')
    expect(useHomeView.getState().view).toBe('desk')
    expect(useSettingsPanel.getState().section).toBeNull()
  })
})

describe('openDestination — an extension', () => {
  const Nothing = (): null => null

  it('opens the extension’s own tab', () => {
    registryState().registerGlobalTab({ id: 'acme.notes', label: 'Notes', component: Nothing })
    openDestination({ kind: 'extension', extensionId: 'acme.notes' })
    expect(registryState().activeGlobalTabId).toBe('acme.notes')
  })

  it('opens the panel of an extension that has only one, leaving the tab that hides panels', () => {
    registryState().registerSidebarPanel({ id: 'acme.notes', label: 'Notes', component: Nothing })
    registryState().setActiveGlobalTab('core.home')
    openDestination({ kind: 'extension', extensionId: 'acme.notes' })
    expect(registryState().openPanels.has('acme.notes')).toBe(true)
    expect(registryState().activeGlobalTabId).toBeNull()
  })

  it('opens the Extensions settings for an extension with no view', () => {
    openDestination({ kind: 'extension', extensionId: 'acme.headless' })
    expect(useSettingsPanel.getState().section).toBe('extensions')
  })
})
