import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useSettingsStore } from '../../../../src/stores/settings.store'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { SettingsPanel } from '../../../../src/components/settings/SettingsPanel'
import { resetStore, seedStore } from '../../../../../test-support/src/renderer-stores'
import { DEFAULT_GLOBAL_SETTINGS } from '../../../../../core-shared/src/schemas/settings.schema'
import { installElectronApi } from '../../../../../test-support/src/electron-api'

const recordUse = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/usage/record', () => ({ recordUse }))

beforeEach(() => {
  vi.clearAllMocks()
  seedStore(useWorkspaceStore, { activeWorkspaceId: null })
  resetStore(useSettingsStore, {
    globalSettings: DEFAULT_GLOBAL_SETTINGS,
    workspaceSettings: new Map(),
  })
  installElectronApi({
    settings: { updateGlobal: vi.fn() },
    agents: { known: async () => ({ data: [] }) },
    environments: { availability: async () => ({ data: { ok: true } }) },
  })
})

async function search(query: string): Promise<void> {
  const user = userEvent.setup()
  render(<SettingsPanel onClose={vi.fn()} />)
  await user.type(screen.getByRole('searchbox', { name: 'Search settings' }), query)
}

describe('SettingsPanel — search', () => {
  it('shows the fields whose label matches, grouped under their page name', async () => {
    await search('session')
    const terminal = within(screen.getByRole('region', { name: 'Terminal' }))
    const interfacePage = within(screen.getByRole('region', { name: 'Interface' }))
    expect(terminal.getByRole('checkbox', { name: /prompt for session name/i })).toBeTruthy()
    expect(terminal.queryByRole('group', { name: 'Scrollback' })).toBeNull()
    expect(interfacePage.getByRole('spinbutton', { name: /mark sessions stale/i })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Appearance' })).toBeNull()
  })

  it('finds a field by its help text', async () => {
    await search('100,000 lines')
    const terminal = within(screen.getByRole('region', { name: 'Terminal' }))
    expect(terminal.getByRole('group', { name: 'Scrollback' })).toBeTruthy()
    expect(terminal.queryByRole('textbox', { name: 'Default shell' })).toBeNull()
  })
})

describe('SettingsPanel — search with no match', () => {
  it('says so when no setting matches', async () => {
    await search('sepia')
    expect(screen.getByText('No settings match "sepia"')).toBeTruthy()
    // The page itself is the one region left: no page of results.
    expect(
      screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))
    ).toEqual(['Settings'])
  })

  it('goes back to the open page when the query is cleared', async () => {
    const user = userEvent.setup()
    render(<SettingsPanel onClose={vi.fn()} />)
    const box = screen.getByRole('searchbox', { name: 'Search settings' })
    await user.type(box, 'shell')
    await user.clear(box)
    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Terminal' })).toBeNull()
  })
})
