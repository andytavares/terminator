import { describe, it, expect, beforeEach } from 'vitest'
import { useSettingsPanel } from '../../../../src/stores/settings-panel.store'

beforeEach(() => {
  useSettingsPanel.setState({ section: null, workspaceId: null })
})

describe('useSettingsPanel', () => {
  it('starts closed', () => {
    expect(useSettingsPanel.getState().section).toBeNull()
  })

  it('opens on Appearance & Terminal when no section is named', () => {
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
