import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useCoreTabs } from '../../../../src/shell/core-tabs'
import { useExtensionRegistry } from '../../../../src/extensions/registry'
import { useSettingsStore } from '../../../../src/stores/settings.store'
import { useEnvironmentsStore } from '../../../../src/stores/environments.store'
import { useHandoffsStore } from '../../../../src/stores/handoffs.store'
import { resetStore } from '../../../../../test-support/src/renderer-stores'
import type { Environment } from '../../../../../core-shared/src/schemas/environment.schema'
import type { Handoff } from '../../../../../core-shared/src/schemas/handoff.schema'
import { DEFAULT_GLOBAL_SETTINGS } from '../../../../../core-shared/src/schemas/settings.schema'

const recordUse = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/usage/record', () => ({ recordUse }))

let openUsage: (() => void) | undefined

beforeEach(() => {
  recordUse.mockClear()
  openUsage = undefined
  useExtensionRegistry.setState({ activeGlobalTabId: null })
  useSettingsStore.setState({ globalSettings: null })
  resetStore(useEnvironmentsStore)
  resetStore(useHandoffsStore)
  window.electronAPI = {
    extensionEvents: {
      onMenuOpenUsage: (handler: () => void) => {
        openUsage = handler
        return () => {}
      },
    },
  } as unknown as typeof window.electronAPI
})

const usageTab = () => useExtensionRegistry.getState().globalTabs.get('core.usage')
const setShowUsageTab = (showUsageTab: boolean) =>
  useSettingsStore.setState({
    globalSettings: {
      ...DEFAULT_GLOBAL_SETTINGS,
      ui: { ...DEFAULT_GLOBAL_SETTINGS.ui, showUsageTab },
    },
  })

describe('useCoreTabs — the Usage tab in the app band', () => {
  it('shows a Usage tab in the app band before settings load', () => {
    renderHook(() => useCoreTabs(() => {}))
    expect(usageTab()).toMatchObject({ label: 'Usage', hidden: false })
  })

  it('hides the Usage tab when ui.showUsageTab is off, and shows it again when it is on', () => {
    setShowUsageTab(false)
    renderHook(() => useCoreTabs(() => {}))
    expect(usageTab()?.hidden).toBe(true)
    act(() => setShowUsageTab(true))
    expect(usageTab()?.hidden).toBe(false)
  })

  it('keeps Usage open when its tab is hidden from the band', () => {
    renderHook(() => useCoreTabs(() => {}))
    act(() => useExtensionRegistry.getState().setActiveGlobalTab('core.usage'))
    act(() => setShowUsageTab(false))
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.usage')
  })
})

describe('useCoreTabs — the Usage menu item', () => {
  it('shows Usage and counts a menu use when the Window menu item is chosen', () => {
    renderHook(() => useCoreTabs(() => {}))
    act(() => openUsage?.())
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.usage')
    expect(recordUse).toHaveBeenCalledWith('core.open-usage', 'menu')
  })
})

const environmentsTab = () => useExtensionRegistry.getState().globalTabs.get('core.environments')
const setEnvironmentsEnabled = (enabled: boolean) =>
  useSettingsStore.setState({
    globalSettings: {
      ...DEFAULT_GLOBAL_SETTINGS,
      environments: { ...DEFAULT_GLOBAL_SETTINGS.environments, enabled },
    },
  })
const environmentIn = (worktree: string, state: Environment['state']): Environment => ({
  id: `env-${worktree}`,
  worktree,
  backend: 'apple-container',
  state,
  ip: null,
  url: null,
  ports: [],
  egress: null,
  blocked: 0,
  reason: null,
  startedAt: null,
})

describe('useCoreTabs — the Environments tab in the app band', () => {
  it('hides the Environments tab when environments are off, and shows it when they are on', () => {
    setEnvironmentsEnabled(false)
    renderHook(() => useCoreTabs(() => {}))
    expect(environmentsTab()).toMatchObject({
      label: 'Environments',
      caption: 'Envs',
      hidden: true,
    })
    act(() => setEnvironmentsEnabled(true))
    expect(environmentsTab()?.hidden).toBe(false)
  })

  it('counts only the environments that hold a place under Max running', () => {
    setEnvironmentsEnabled(true)
    renderHook(() => useCoreTabs(() => {}))
    act(() =>
      useEnvironmentsStore.setState({
        environments: [
          environmentIn('/wt/coupon', 'up'),
          environmentIn('/wt/web', 'starting'),
          environmentIn('/wt/api', 'failed'),
          environmentIn('/wt/old', 'down'),
        ],
      })
    )
    expect(environmentsTab()?.badge).toBe(2)
  })
})

const handoffsTab = () => useExtensionRegistry.getState().globalTabs.get('core.handoffs')
const handoffWith = (id: string, status: Handoff['status']): Handoff => ({
  id,
  title: `Handoff ${id}`,
  why: 'The agent cannot merge from its terminal.',
  steps: [
    {
      action: 'Merge the PR',
      where: { kind: 'browser', url: 'https://example.test' },
      expect: 'Merged',
      ifNot: 'Tell the agent',
    },
  ],
  doneWhen: 'The PR is merged.',
  claudeSessionId: null,
  terminalId: null,
  projectDir: '/repos/storefront',
  workspaceName: null,
  branch: null,
  createdAt: '2026-12-12T09:00:00.000Z',
  status,
  doneAt: null,
  doneBy: null,
  ticked: [],
})

describe('useCoreTabs — the Handoffs tab in the app band', () => {
  it('shows a Handoffs tab counting the open handoffs', () => {
    renderHook(() => useCoreTabs(() => {}))
    act(() =>
      useHandoffsStore.setState({
        handoffs: [
          handoffWith('merge', 'open'),
          handoffWith('install', 'open'),
          handoffWith('old', 'done'),
        ],
      })
    )
    expect(handoffsTab()).toMatchObject({ label: 'Handoffs', badge: 2 })
    expect(handoffsTab()?.hidden).not.toBe(true)
  })
})
