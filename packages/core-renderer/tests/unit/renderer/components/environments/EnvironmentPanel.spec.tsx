import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { EnvironmentPanel } from '../../../../../src/components/environments/EnvironmentPanel'
import { useEnvironmentsStore } from '../../../../../src/stores/environments.store'
import { useSettingsStore } from '../../../../../src/stores/settings.store'
import { useWorkspaceStore } from '../../../../../src/stores/workspace.store'
import { resetStore, workspaceFixture } from '../../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import { DEFAULT_GLOBAL_SETTINGS } from '../../../../../../core-shared/src/schemas/settings.schema'
import type { Environment } from '../../../../../../core-shared/src/schemas/environment.schema'
import type { Project } from '../../../../../../core-shared/src/types/index'

const WORKTREE = '/wt/coupon'
const LOG_REFRESH_MS = 3_000

const logs = vi.fn()
const egress = vi.fn()
const allowHost = vi.fn()
const reset = vi.fn()
const down = vi.fn()
const openExternal = vi.fn()

const environment: Environment = {
  id: 'env-1',
  worktree: WORKTREE,
  backend: 'apple-container',
  state: 'up',
  ip: '192.168.64.7',
  url: 'http://192.168.64.7:30001',
  ports: [30001, 5432],
  egress: 'firewall',
  blocked: 2,
  reason: null,
  startedAt: null,
}

const blockedEvent = (host: string, at = '2026-12-11T10:00:00Z') => ({
  at,
  host,
  method: 'POST',
  path: '/charge',
  action: 'block' as const,
  status: 403,
  rejectedBy: 'allowlist',
})

beforeEach(() => {
  vi.clearAllMocks()
  logs.mockResolvedValue({ data: { text: 'app | listening on 3000' } })
  egress.mockResolvedValue({
    data: [blockedEvent('api.stripe.com'), blockedEvent('api.stripe.com')],
  })
  allowHost.mockResolvedValue({ data: true })
  reset.mockResolvedValue({ data: environment })
  down.mockResolvedValue({ data: { ...environment, state: 'down' } })
  installElectronApi({
    environments: { logs, egress, allowHost, reset, down },
    shell: { openExternal },
  })
  resetStore(useEnvironmentsStore, { environments: [environment], panelTab: 'log' })
  resetStore(useSettingsStore, {
    globalSettings: {
      ...DEFAULT_GLOBAL_SETTINGS,
      environments: { ...DEFAULT_GLOBAL_SETTINGS.environments, cpus: 2, memoryGb: 4 },
    },
  })
  const project = { id: 'p1', worktreePath: WORKTREE, gitBranch: 'feat/coupon-rounding' }
  useWorkspaceStore.setState({
    projectsByWorkspaceId: new Map([['ws', [project as unknown as Project]]]),
  })
})

afterEach(() => vi.useRealTimers())

const renderPanel = async () => {
  const view = render(<EnvironmentPanel worktree={WORKTREE} onClose={vi.fn()} />)
  await screen.findByText('app | listening on 3000')
  return view
}

const renderOnTab = (panelTab: 'network' | 'ports') => {
  useEnvironmentsStore.setState({ panelTab })
  return render(<EnvironmentPanel worktree={WORKTREE} onClose={vi.fn()} />)
}

describe('EnvironmentPanel — headline', () => {
  it('heads the panel with how long the environment has been up', async () => {
    const startedAt = new Date(Date.now() - 14 * 60_000).toISOString()
    resetStore(useEnvironmentsStore, {
      environments: [{ ...environment, startedAt }],
      panelTab: 'log',
    })
    await renderPanel()
    expect(screen.getByRole('heading', { level: 2, name: 'Up for 14 minutes.' })).toBeTruthy()
  })
})

describe('EnvironmentPanel — header', () => {
  it('names the branch, and lists the backend, the size and the address as resources', async () => {
    await renderPanel()
    expect(screen.getByText('Environment · feat/coupon-rounding')).toBeTruthy()
    const resources = screen.getByRole('list', { name: 'Resources' })
    expect(within(resources).getByText('Apple container')).toBeTruthy()
    expect(within(resources).getByText('2 CPU, 4 GB')).toBeTruthy()
    expect(within(resources).getByText('192.168.64.7')).toBeTruthy()
  })

  it('says the environment is starting while it starts', async () => {
    resetStore(useEnvironmentsStore, {
      environments: [{ ...environment, state: 'starting' }],
      panelTab: 'log',
    })
    await renderPanel()
    expect(screen.getByRole('heading', { level: 2, name: 'Starting.' })).toBeTruthy()
  })

  it('opens the preview outside the app', async () => {
    await renderPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Open preview' }))
    expect(openExternal).toHaveBeenCalledWith('http://192.168.64.7:30001')
  })
})

describe('EnvironmentPanel — header workspace', () => {
  it('shows the workspace whose folder holds a worktree no project has', async () => {
    useWorkspaceStore.setState({
      workspaces: [workspaceFixture({ id: 'ws-shop', name: 'shop', folderPath: '/wt' })],
      projectsByWorkspaceId: new Map(),
    })
    await renderPanel()
    expect(screen.getByText('shop')).toBeTruthy()
  })
})

describe('EnvironmentPanel — network', () => {
  it('lists each blocked host once with how many tries it made', async () => {
    renderOnTab('network')
    const row = await screen.findByRole('row', { name: /api\.stripe\.com/ })
    expect(within(row).getByText('2')).toBeTruthy()
    expect(screen.getAllByText('api.stripe.com')).toHaveLength(1)
  })
})

describe('EnvironmentPanel — network times', () => {
  it("shows when each host's newest try was", async () => {
    egress.mockResolvedValue({
      data: [
        blockedEvent('api.stripe.com', '2026-12-11T10:00:00Z'),
        blockedEvent('api.stripe.com', '2026-12-11T10:05:00Z'),
        blockedEvent('api.stripe.com', '2026-12-11T09:55:00Z'),
      ],
    })
    renderOnTab('network')
    const row = await screen.findByRole('row', { name: /api\.stripe\.com/ })
    const newest = new Date('2026-12-11T10:05:00Z').toLocaleString()
    expect(within(row).getByTitle(newest)).toBeTruthy()
  })

  it("adds a blocked host to the workspace's allowed hosts", async () => {
    renderOnTab('network')
    await userEvent.click(await screen.findByRole('button', { name: 'Allow' }))
    expect(allowHost).toHaveBeenCalledWith({ worktree: WORKTREE, host: 'api.stripe.com' })
  })

  it('says so when nothing was blocked', async () => {
    egress.mockResolvedValue({ data: [] })
    renderOnTab('network')
    expect(await screen.findByText('Nothing was blocked.')).toBeTruthy()
  })
})

describe('EnvironmentPanel — network answers', () => {
  const allowedEvent = (host: string) => ({ ...blockedEvent(host), action: 'allow' as const })

  beforeEach(() => {
    egress.mockImplementation(async ({ blockedOnly }: { blockedOnly: boolean }) => ({
      data: blockedOnly
        ? [blockedEvent('api.stripe.com')]
        : [
            allowedEvent('registry.npmjs.org'),
            allowedEvent('registry.npmjs.org'),
            allowedEvent('github.com'),
            blockedEvent('api.stripe.com'),
          ],
    }))
  })

  it('lists the allowed hosts with how often each was used, most used first', async () => {
    renderOnTab('network')
    const table = await screen.findByRole('table', { name: 'Allowed hosts' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((row) => row.textContent)).toEqual(['registry.npmjs.org2', 'github.com1'])
  })

  it('keeps a host blocked: its row goes and nothing is allowed', async () => {
    renderOnTab('network')
    await userEvent.click(await screen.findByRole('button', { name: 'Keep blocked' }))
    expect(screen.queryByRole('row', { name: /api\.stripe\.com/ })).toBeNull()
    expect(allowHost).not.toHaveBeenCalled()
  })
})

describe('EnvironmentPanel — ports', () => {
  it('opens each port on localhost outside the app', async () => {
    renderOnTab('ports')
    await userEvent.click(screen.getByRole('link', { name: 'localhost:5432' }))
    expect(screen.getByRole('link', { name: 'localhost:30001' })).toBeTruthy()
    expect(openExternal).toHaveBeenCalledWith('http://localhost:5432')
  })
})

describe('EnvironmentPanel — reset', () => {
  it('asks first and resets only after the answer', async () => {
    await renderPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(reset).not.toHaveBeenCalled()
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset' }))
    expect(reset).toHaveBeenCalledWith({ worktree: WORKTREE })
  })

  it('does not reset when the question is cancelled', async () => {
    await renderPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }))
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' })
    )
    expect(reset).not.toHaveBeenCalled()
  })
})

describe('EnvironmentPanel — stop', () => {
  it('asks first and stops only after the answer', async () => {
    await renderPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(down).not.toHaveBeenCalled()
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Stop' }))
    expect(down).toHaveBeenCalledWith({ worktree: WORKTREE })
  })

  it('offers no Stop once the environment is down', async () => {
    resetStore(useEnvironmentsStore, {
      environments: [{ ...environment, state: 'down' }],
      panelTab: 'log',
    })
    await renderPanel()
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
  })
})

describe('EnvironmentPanel — log tail', () => {
  it('reads the log again while it is open', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    await renderPanel()
    const before = logs.mock.calls.length
    await act(async () => {
      vi.advanceTimersByTime(LOG_REFRESH_MS)
    })
    await waitFor(() => expect(logs.mock.calls.length).toBeGreaterThan(before))
  })

  it('stops reading while Following is off', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    await renderPanel()
    await userEvent.click(screen.getByRole('button', { name: 'Following' }))
    const before = logs.mock.calls.length
    await act(async () => {
      vi.advanceTimersByTime(LOG_REFRESH_MS * 2)
    })
    expect(logs.mock.calls.length).toBe(before)
  })
})

describe('EnvironmentPanel — closing', () => {
  it('stops reading when it closes', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { unmount } = await renderPanel()
    unmount()
    const before = logs.mock.calls.length
    await act(async () => {
      vi.advanceTimersByTime(LOG_REFRESH_MS * 2)
    })
    expect(logs.mock.calls.length).toBe(before)
  })
})

describe('EnvironmentPanel — log copy', () => {
  it('copies the log it shows', async () => {
    const user = userEvent.setup()
    await renderPanel()
    await screen.findByText(/listening on 3000/)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(await navigator.clipboard.readText()).toBe('app | listening on 3000')
  })
})
