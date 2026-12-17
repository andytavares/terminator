import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { EnvironmentsScreen } from '../../../../../src/components/environments/EnvironmentsScreen'
import { useEnvironmentsStore } from '../../../../../src/stores/environments.store'
import { useSettingsStore } from '../../../../../src/stores/settings.store'
import { useSettingsPanel } from '../../../../../src/stores/settings-panel.store'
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
const FIX_FLAG = '/Users/me/repos/cli-flow/.claude/worktrees/fix-flag'
const MINUTE_MS = 60_000

const stopAll = vi.fn()
const down = vi.fn()
const up = vi.fn()
const reset = vi.fn()
const logs = vi.fn()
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
  up.mockResolvedValue({ data: environment(COUPON, { state: 'starting' }) })
  logs.mockResolvedValue({ data: { text: '' } })
  listRecords.mockResolvedValue({ data: [] })
  installElectronApi({
    environments: { stopAll, down, up, reset, logs },
    shell: { openExternal },
    sessionRecords: { list: listRecords },
    app: { getInfo: vi.fn().mockResolvedValue({ homeDir: '/Users/me' }) },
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
  resetStore(useSettingsPanel)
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

const oneOfEachState = () =>
  resetStore(useEnvironmentsStore, {
    environments: [
      environment(COUPON),
      environment('/repos/rate-limits', { state: 'starting' }),
      environment('/repos/release', { state: 'failed', reason: 'npm ci exited 1' }),
      environment('/repos/search', { state: 'down' }),
    ],
  })

describe('EnvironmentsScreen — slots and counts', () => {
  it('heads the page with how many environments are up, leaving out the starting one', () => {
    oneOfEachState()
    render(<EnvironmentsScreen />)
    expect(screen.getByRole('heading', { level: 1, name: '1 environment is up.' })).toBeTruthy()
  })

  it('counts up and starting as slots in use, and every one not stopped as active', () => {
    oneOfEachState()
    render(<EnvironmentsScreen />)
    expect(screen.getByLabelText('2 of 3 slots in use')).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Active 3' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'All 4' })).toBeTruthy()
  })

  it('offers no Stop all while nothing runs', () => {
    resetStore(useEnvironmentsStore, {
      environments: [
        environment('/repos/release', { state: 'failed' }),
        environment('/repos/search', { state: 'down' }),
      ],
    })
    render(<EnvironmentsScreen />)
    expect(screen.queryByRole('button', { name: 'Stop all' })).toBeNull()
  })
})

describe('EnvironmentsScreen — uptime', () => {
  it('shows the state without an uptime when the start time is unknown', () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON, { startedAt: null })] })
    render(<EnvironmentsScreen />)
    const row = screen.getByRole('row', { name: 'feat/coupon' })
    expect(within(row).getByText('Up')).toBeTruthy()
  })
})

describe('EnvironmentsScreen — rows', () => {
  it('shows the branch, workspace, uptime, preview and extra ports of a running environment', () => {
    const startedAt = new Date(Date.now() - (3 * 60 + 12) * MINUTE_MS).toISOString()
    const url = 'http://localhost:3000'
    resetStore(useEnvironmentsStore, {
      environments: [environment(COUPON, { startedAt, url, ports: [3000, 5432, 6379] })],
    })
    render(<EnvironmentsScreen />)
    const row = screen.getByRole('row', { name: 'feat/coupon' })
    expect(within(row).getByText('storefront')).toBeTruthy()
    expect(within(row).getByText('Up 3h 12m')).toBeTruthy()
    expect(within(row).getByRole('link', { name: 'localhost:3000' })).toBeTruthy()
    expect(within(row).getByText('+2 ports')).toBeTruthy()
  })

  it('says how the network is held when nothing was blocked', () => {
    resetStore(useEnvironmentsStore, {
      environments: [
        environment(COUPON, { egress: 'firewall' }),
        environment('/repos/legacy', { egress: 'proxy-only' }),
      ],
    })
    render(<EnvironmentsScreen />)
    expect(
      within(screen.getByRole('row', { name: 'feat/coupon' })).getByText('Firewall on')
    ).toBeTruthy()
    expect(within(screen.getByRole('row', { name: 'legacy' })).getByText('Proxy only')).toBeTruthy()
  })
})

const fixFlagOutsideEveryWorkspace = () =>
  resetStore(useEnvironmentsStore, {
    environments: [environment(FIX_FLAG, { repoRoot: '/Users/me/repos/cli-flow' })],
  })

describe('EnvironmentsScreen — repo and path', () => {
  it('names the repo on a chip when no workspace holds the worktree', () => {
    fixFlagOutsideEveryWorkspace()
    render(<EnvironmentsScreen />)
    const row = screen.getByRole('row', { name: 'fix-flag' })
    expect(within(row).getByText('cli-flow', { selector: '.tmui-chip' })).toBeTruthy()
  })

  it('shows the whole path, with home as ~', async () => {
    fixFlagOutsideEveryWorkspace()
    render(<EnvironmentsScreen />)
    const path = screen.getByTitle(FIX_FLAG)
    await waitFor(() =>
      expect(path.textContent).toBe('~/repos/cli-flow/.claude/worktrees/fix-flag')
    )
  })
})

describe('EnvironmentsScreen — path highlights', () => {
  it('makes the repo folder and the last folder brighter than the rest', () => {
    fixFlagOutsideEveryWorkspace()
    render(<EnvironmentsScreen />)
    const path = screen.getByTitle(FIX_FLAG)
    const classOf = (segment: string) => within(path).getByText(segment).className
    expect([classOf('cli-flow'), classOf('fix-flag'), classOf('worktrees')]).toEqual([
      'environments-screen__path-key',
      'environments-screen__path-key',
      '',
    ])
  })
})

describe('EnvironmentsScreen — row details', () => {
  it('shows the size once under the table, never on a row', () => {
    oneOfEachState()
    render(<EnvironmentsScreen />)
    expect(screen.getByText('Each environment gets 2 CPU and 4 GB.')).toBeTruthy()
    expect(screen.queryByText(/2 CPU · 4 GB/)).toBeNull()
  })

  it('shows the newest log line under a starting row', async () => {
    logs.mockResolvedValue({ data: { text: 'Pulling image\npostCreateCommand: npm ci\n\n' } })
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON, { state: 'starting' })] })
    render(<EnvironmentsScreen />)
    expect(await screen.findByText('postCreateCommand: npm ci')).toBeTruthy()
    expect(screen.queryByText('Pulling image')).toBeNull()
  })

  it('shows why a failed environment failed', () => {
    resetStore(useEnvironmentsStore, {
      environments: [environment(COUPON, { state: 'failed', reason: 'npm ERR! ENOTFOUND' })],
    })
    render(<EnvironmentsScreen />)
    expect(
      within(screen.getByRole('row', { name: 'feat/coupon' })).getByText('Failed')
    ).toBeTruthy()
    expect(screen.getByText('npm ERR! ENOTFOUND')).toBeTruthy()
  })
})

describe('EnvironmentsScreen — starting', () => {
  it('starts a failed environment again', async () => {
    resetStore(useEnvironmentsStore, {
      environments: [environment(COUPON, { state: 'failed', reason: 'npm ERR! ENOTFOUND' })],
    })
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('button', { name: 'Start again' }))
    expect(up).toHaveBeenCalledWith({ worktree: COUPON })
  })

  it('starts a stopped environment from All', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON, { state: 'down' })] })
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('button', { name: 'Show all (1 stopped)' }))
    const row = screen.getByRole('row', { name: 'feat/coupon' })
    await userEvent.click(within(row).getByRole('button', { name: 'Start' }))
    expect(up).toHaveBeenCalledWith({ worktree: COUPON })
  })
})

describe('EnvironmentsScreen — opening the panel', () => {
  it('opens the panel on its Network tab from the blocked count', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON, { blocked: 3 })] })
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('button', { name: '3 blocked' }))
    expect(useEnvironmentsStore.getState()).toMatchObject({
      panelWorktree: COUPON,
      panelTab: 'network',
    })
  })
})

describe('EnvironmentsScreen — the Log tab', () => {
  it('opens the panel on its Log tab from a failed row', async () => {
    resetStore(useEnvironmentsStore, {
      environments: [environment(COUPON, { state: 'failed', reason: 'npm ERR! ENOTFOUND' })],
    })
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('button', { name: 'Show log' }))
    expect(useEnvironmentsStore.getState()).toMatchObject({
      panelWorktree: COUPON,
      panelTab: 'log',
    })
  })

  it('opens the panel on its Log tab from a starting row', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON, { state: 'starting' })] })
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('button', { name: 'Show log' }))
    expect(useEnvironmentsStore.getState()).toMatchObject({
      panelWorktree: COUPON,
      panelTab: 'log',
    })
  })
})

describe('EnvironmentsScreen — panel and preview', () => {
  it('opens the panel of a running environment', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON)] })
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('button', { name: 'Open panel' }))
    expect(useEnvironmentsStore.getState().panelWorktree).toBe(COUPON)
  })

  it('opens the preview link outside the app', async () => {
    const url = 'http://localhost:8000'
    resetStore(useEnvironmentsStore, {
      environments: [environment(COUPON, { url, ports: [8000] })],
    })
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('link', { name: 'localhost:8000' }))
    expect(openExternal).toHaveBeenCalledWith(url)
  })
})

describe('EnvironmentsScreen — row menu', () => {
  it('stops one environment only after the question is answered', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON)] })
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('button', { name: 'Actions for feat/coupon' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Stop…' }))
    expect(down).not.toHaveBeenCalled()
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Stop' }))
    expect(down).toHaveBeenCalledWith({ worktree: COUPON })
  })

  it('resets one environment only after the question is answered', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON)] })
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('button', { name: 'Actions for feat/coupon' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Reset…' }))
    expect(reset).not.toHaveBeenCalled()
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset' }))
    expect(reset).toHaveBeenCalledWith({ worktree: COUPON })
  })
})

describe('EnvironmentsScreen — empty', () => {
  it('offers the stopped ones when none is active', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON, { state: 'down' })] })
    render(<EnvironmentsScreen />)
    expect(screen.queryByRole('heading', { name: 'No environment is running' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Show all (1 stopped)' }))
    expect(screen.getByRole('row', { name: 'feat/coupon' })).toBeTruthy()
  })

  it('tags the greyed row as an example', () => {
    render(<EnvironmentsScreen />)
    expect(screen.getByText('Example')).toBeTruthy()
  })

  it('opens Settings when there is no environment at all', async () => {
    render(<EnvironmentsScreen />)
    expect(screen.getByText('Each one gets 2 CPU and 4 GB, and up to 3 run at once.')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Open settings' }))
    expect(useSettingsPanel.getState().section).toBe('terminal')
  })
})

describe('EnvironmentsScreen — sessions', () => {
  it('shows the first session with its state and how many more there are', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON)] })
    openTerminalNeedingYou()
    listRecords.mockResolvedValue({ data: [closedClaudeRecord] })
    render(<EnvironmentsScreen />)
    expect(await screen.findByText('+1 more')).toBeTruthy()
    const terminal = screen.getByRole('button', { name: /zsh/ })
    expect(terminal.textContent).toContain('needs you')
  })

  it('puts the session name and state in the session button title', () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON)] })
    openTerminalNeedingYou()
    render(<EnvironmentsScreen />)
    expect(screen.getByRole('button', { name: /zsh/ }).title).toBe('zsh — needs you')
  })
})

describe('EnvironmentsScreen — no session', () => {
  it('says none is open when no session uses the environment', () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON)] })
    render(<EnvironmentsScreen />)
    expect(
      within(screen.getByRole('row', { name: 'feat/coupon' })).getByText('None open')
    ).toBeTruthy()
  })

  it('shows an open session when it is clicked', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment(COUPON)] })
    openTerminalNeedingYou()
    render(<EnvironmentsScreen />)
    await userEvent.click(screen.getByRole('button', { name: /zsh/ }))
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

describe('EnvironmentsScreen — Active and All', () => {
  it('shows an environment that is down only under All', async () => {
    resetStore(useEnvironmentsStore, {
      environments: [environment(COUPON), environment('/repos/old', { state: 'down' })],
    })
    render(<EnvironmentsScreen />)
    expect(screen.queryByRole('row', { name: 'old' })).toBeNull()
    await userEvent.click(screen.getByRole('radio', { name: 'All 2' }))
    expect(screen.getByRole('row', { name: 'old' })).toBeTruthy()
    await userEvent.click(screen.getByRole('radio', { name: 'Active 1' }))
    expect(screen.queryByRole('row', { name: 'old' })).toBeNull()
  })
})
