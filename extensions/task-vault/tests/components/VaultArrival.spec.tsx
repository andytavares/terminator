import React from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installVaultBridge } from './helpers/bridge'
import { TaskVaultView } from '../../src/components/TaskVaultView'
import { useVaultDataStore } from '../../src/stores/vault-data.store'
import { useVaultNavStore } from '../../src/stores/vault-nav.store'
import type { VaultPlace } from '../../src/vault/types'

let bridge: ReturnType<typeof installVaultBridge>

const area = (name: string) => ({
  ...{ filePath: name, name, status: 'active', taskCount: 0, openTaskCount: 0 },
  ...{ tasks: [], projects: [] },
})

beforeEach(() => {
  bridge = installVaultBridge({
    extension: { getSettingsValues: vi.fn().mockResolvedValue({ values: {} }) },
  })
  bridge.responses['task-vault:pop-pending-navigation'] = () => null
  bridge.responses['task-vault:vault:list-areas'] = { areas: [area('Work'), area('Home')] }
  bridge.responses['task-vault:vault:list-archive'] = {
    areas: [{ id: 'a1', name: 'Garden', updatedAt: '2026-01-01T00:00:00Z' }],
  }
  useVaultNavStore.setState({ activeView: 'daily', selected: null, viewingDate: null })
  useVaultDataStore.setState({ todayLog: null, isLoading: false, error: null })
})

afterEach(cleanup)

const arrive = (place: VaultPlace) => act(async () => bridge.push('task-vault:navigate', place))

describe('arriving from an alert', () => {
  it('opens the area asked for while another area is open', async () => {
    render(<TaskVaultView />)
    await arrive({ view: 'areas', area: 'Work' })
    expect(await screen.findByRole('heading', { name: /^Work/ })).toBeTruthy()
    await arrive({ view: 'areas', area: 'Home' })
    expect(await screen.findByRole('heading', { name: /^Home/ })).toBeTruthy()
  })

  it('opens the archived areas for an area that was archived', async () => {
    render(<TaskVaultView />)
    await arrive({ view: 'archive', archiveTab: 'areas' })
    expect(await screen.findByText('Garden')).toBeTruthy()
  })
})
