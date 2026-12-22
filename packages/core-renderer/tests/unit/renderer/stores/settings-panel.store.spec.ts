import { describe, it, expect, beforeEach } from 'vitest'
import {
  closeSettingsOnNavigation,
  useSettingsPanel,
} from '../../../../src/stores/settings-panel.store'
import { useNavigationStore } from '../../../../src/stores/navigation.store'

beforeEach(() => {
  useSettingsPanel.setState({ section: null, workspaceId: null })
})

describe('useSettingsPanel', () => {
  it('starts closed', () => {
    expect(useSettingsPanel.getState().section).toBeNull()
  })

  it('opens on Appearance when no section is named', () => {
    useSettingsPanel.getState().open()
    expect(useSettingsPanel.getState().section).toBe('global')
  })

  it('opens on the section it is given, and closes', () => {
    useSettingsPanel.getState().open('workspace')
    expect(useSettingsPanel.getState().section).toBe('workspace')
    useSettingsPanel.getState().close()
    expect(useSettingsPanel.getState().section).toBeNull()
  })

  it('keeps the workspace it opens on, and forgets it on close', () => {
    useSettingsPanel.getState().open('workspace', 'ws-2')
    expect(useSettingsPanel.getState().workspaceId).toBe('ws-2')
    useSettingsPanel.getState().close()
    expect(useSettingsPanel.getState().workspaceId).toBeNull()
  })
})

describe('closeSettingsOnNavigation', () => {
  const shown = (projectId: string) => ({
    globalTabId: null,
    workspaceTabId: null,
    projectTabId: null,
    projectId,
    sessionId: null,
    homeTaskKey: null,
    homeView: 'desk' as const,
  })

  it('closes Settings when the main area moves to something else, such as a branch', () => {
    useNavigationStore.getState().record(shown('alpha'))
    const stop = closeSettingsOnNavigation()
    useSettingsPanel.getState().open()
    useNavigationStore.getState().record(shown('beta'))
    stop()
    expect(useSettingsPanel.getState().section).toBeNull()
  })

  it('keeps Settings open while the main area stays as it was', () => {
    useNavigationStore.getState().record(shown('alpha'))
    const stop = closeSettingsOnNavigation()
    useSettingsPanel.getState().open('workspace', 'ws-2')
    useNavigationStore.getState().record(shown('alpha'))
    stop()
    expect(useSettingsPanel.getState().section).toBe('workspace')
  })
})
