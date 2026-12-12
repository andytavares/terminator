import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { EnvironmentsScreen } from '../../../../../src/components/environments/EnvironmentsScreen'
import { useEnvironmentsStore } from '../../../../../src/stores/environments.store'
import { useSettingsStore } from '../../../../../src/stores/settings.store'
import { useWorkspaceStore } from '../../../../../src/stores/workspace.store'
import { useSessionStore } from '../../../../../src/stores/session.store'
import { useSessionRecordsStore } from '../../../../../src/stores/session-records.store'
import { useExtensionRegistry } from '../../../../../src/extensions/registry'
import {
  projectFixture,
  resetStore,
  sessionRecordOf,
  terminalSessionOf,
  workspaceFixture,
} from '../../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import { DEFAULT_GLOBAL_SETTINGS } from '../../../../../../core-shared/src/schemas/settings.schema'
import type { Environment } from '../../../../../../core-shared/src/schemas/environment.schema'

const COUPON = '/wt/coupon'
const MINUTE_MS = 60_000

const stopAll = vi.fn()
const down = vi.fn()
const openExternal = vi.fn()
const listRecords = vi.fn()

const environment = (worktree: string, overrides: Partial<Environment> = {}): Environment => ({
  id: `env-${worktree}`,
  worktree,
  backend: 'apple-container',
  state: 'up',
  ip: null,
  url: null,
  ports: [],
  egress: null,
  blocked: 0,
  reason: null,
  startedAt: null,
  ...overrides,
})

const closedClaudeRecord = sessionRecordOf(
  {
    sessionId: 'closed-1',
    projectId: 'p1',
    workspaceName: 'storefront',
    projectName: 'p1',
    branch: 'feat/coupon',
    tabTitle: 'Terminal 1',
    shell: null,
    startedAt: '2026-12-12T08:00:00.000Z',
  },
  {
    closedAt: '2026-12-12T09:00:00.000Z',
    resumable: true,
    agent: {
      agentId: 'claude',
      transport: 'tui',
      sessionId: 'conv-1',
      transcriptPath: null,
      cwd: COUPON,
      branch: 'feat/coupon',
      capturedAt: '2026-12-12T09:00:00.000Z',
    },
  }
)

beforeEach(() => {
  vi.clearAllMocks()
  stopAll.mockResolvedValue({ data: true })
  listRecords.mockResolvedValue({ data: [] })
  installElectronApi({
    environments: { stopAll, down },
    shell: { openExternal },
    sessionRecords: { list: listRecords },
  })
  resetStore(useEnvironmentsStore, { environments: [] })
  resetStore(useSettingsStore, {
    globalSettings: {
      ...DEFAULT_GLOBAL_SETTINGS,
      environments: {
        ...DEFAULT_GLOBAL_SETTINGS.environments,
        maxRunning: 3,
        cpus: 2,
        memoryGb: 4,
      },
    },
  })
  resetStore(useSessionStore)
  resetStore(useSessionRecordsStore)
  seedStorefrontWorkspace()
  useExtensionRegistry.setState({ activeGlobalTabId: 'core.environments' })
})

function seedStorefrontWorkspace(): void {
  useWorkspaceStore.setState({
    workspaces: [workspaceFixture({ id: 'ws-1', name: 'storefront', color: '#5b8def' })],
    activeWorkspaceId: 'ws-1',
    activeProjectId: null,
    projectsByWorkspaceId: new Map([
      [
        'ws-1',
        [
          projectFixture({
            id: 'p1',
            workspaceId: 'ws-1',
            worktreePath: COUPON,
            gitBranch: 'feat/coupon',
          }),
        ],
      ],
    ]),
  })
}

const openTerminalNeedingYou = () =>
  useSessionStore.setState({
    sessions: new Map([
      [
        's1',
        terminalSessionOf({
          id: 's1',
          projectId: 'p1',
          tabTitle: 'zsh',
          bellCount: 1,
        }),
      ],
    ]),
  })

describe('EnvironmentsScreen — rows', () => {
  it('shows the branch, workspace, uptime, link, blocked count and size of a running environment', () => {
    const startedAt = new Date(Date.now() - 42 * MINUTE_MS).toISOString()
    const url = 'http://localhost:8000'
    resetStore(useEnvironmentsStore, {
      environments: [environment(COUPON, { startedAt, url, blocked: 2 })],
    })
    render(<EnvironmentsScreen />)
    const row = screen.getByRole('listitem', { name: 'feat/coupon' })
    expect(within(row).getByText('storefront')).toBeTruthy()
    expect(within(row).getByText('Up 42 min')).toBeTruthy()
    expect(within(row).getByRole('link', { name: url })).toBeTruthy()
    expect(within(row).getByText('2 blocked')).toBeTruthy()
    expect(within(row).getByText('2 CPU · 4 GB')).toBeTruthy()
    expect(screen.getByText('1 running of 3 allowed')).toBeTruthy()
  })

  it('shows a failed environment with its reason', () => {
    resetStore(useEnvironmentsStore, {
      environments: [environment(COUPON, { state: 'failed', reason: 'npm ERR! ENOTFOUND' })],
    })
    render(<EnvironmentsScreen />)
    const row = screen.getByRole('listitem', { name: 'feat/coupon' })
    expect(within(row).getByText('Failed')).toBeTruthy()
    expect(within(row).getByText('npm ERR! ENOTFOUND')).toBeTruthy()
    expect(screen.getByText('0 running of 3 allowed')).toBeTruthy()
  })
})

describe('EnvironmentsScreen — row actions', () => {
  it('opens the preview link outside the app', async () => {
    const url = 'http://localhost:8000'
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON, { url })] })
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('link', { name: url }))
    expect(openExternal).toHaveBeenCalledWith(url)
  })

  it('opens the environment panel from a row', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON)] })
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('button', { name: 'Panel' }))
    expect(useEnvironmentsStore.getState().panelWorktree).toBe(COUPON)
  })

  it('says so when no environment is running', () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON, { state: 'down' })] })
    render(<EnvironmentsScreen />)
    expect(screen.getByText('No environment is running.')).toBeTruthy()
  })
})

describe('EnvironmentsScreen — sessions', () => {
  it('lists the open and closed sessions in the worktree with their state', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON)] })
    openTerminalNeedingYou()
    listRecords.mockResolvedValue({ data: [closedClaudeRecord] })
    render(<EnvironmentsScreen />)
    const terminal = screen.getByRole('button', { name: /Terminal · zsh/ })
    expect(terminal.textContent).toContain('needs you')
    const claude = await screen.findByRole('button', { name: /Claude · Terminal 1/ })
    expect(claude.textContent).toContain('closed, resumable')
  })

  it('says no open session uses an environment whose sessions are all closed', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON)] })
    listRecords.mockResolvedValue({ data: [closedClaudeRecord] })
    render(<EnvironmentsScreen />)
    await screen.findByRole('button', { name: /Claude · Terminal 1/ })
    expect(screen.getByText('No open session uses this environment.')).toBeTruthy()
  })

  it('shows an open session when it is clicked', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON)] })
    openTerminalNeedingYou()
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('button', { name: /Terminal · zsh/ }))
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBeNull()
    expect(useWorkspaceStore.getState().activeProjectId).toBe('p1')
  })
})

describe('EnvironmentsScreen — Stop all', () => {
  it('asks first and stops every environment only after the answer', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON)] })
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('button', { name: 'Stop all' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Stop every environment?')).toBeTruthy()
    expect(stopAll).not.toHaveBeenCalled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stop all' }))
    expect(stopAll).toHaveBeenCalledTimes(1)
  })

  it('stops nothing when the question is cancelled', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON)] })
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('button', { name: 'Stop all' }))
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' })
    )
    expect(stopAll).not.toHaveBeenCalled()
  })
})

describe('EnvironmentsScreen — Running and All', () => {
  it('shows an environment that is down only under All', async () => {
    resetStore(useEnvironmentsStore, {
      environments: [environment(COUPON), environment('/repos/old', { state: 'down' })],
    })
    render(<EnvironmentsScreen />)
    expect(screen.queryByRole('listitem', { name: 'old' })).toBeNull()
    await userEvent.click(screen.getByRole('radio', { name: 'All 2' }))
    expect(screen.getByRole('listitem', { name: 'old' })).toBeTruthy()
    await userEvent.click(screen.getByRole('radio', { name: 'Running 1' }))
    expect(screen.queryByRole('listitem', { name: 'old' })).toBeNull()
  })
})
