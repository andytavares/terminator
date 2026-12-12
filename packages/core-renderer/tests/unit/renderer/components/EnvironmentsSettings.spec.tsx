import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useSettingsStore } from '../../../../src/stores/settings.store'
import { useEnvironmentsStore } from '../../../../src/stores/environments.store'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { useSessionStore } from '../../../../src/stores/session.store'
import { useSettingsPanel } from '../../../../src/stores/settings-panel.store'
import { useExtensionRegistry } from '../../../../src/extensions/registry'
import { EnvironmentsSettings } from '../../../../src/components/settings/EnvironmentsSettings'
import { WorkspaceEnvironmentsSettings } from '../../../../src/components/settings/WorkspaceEnvironmentsSettings'
import {
  projectFixture,
  resetStore,
  terminalSessionOf,
  workspaceFixture,
} from '../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../test-support/src/electron-api'
import { DEFAULT_GLOBAL_SETTINGS } from '../../../../../core-shared/src/schemas/settings.schema'
import type { WorkspaceSettings } from '../../../../../core-shared/src/types'
import type { Environment } from '../../../../../core-shared/src/schemas/environment.schema'

const updateGlobal = vi.fn()
const updateWorkspace = vi.fn()
const availability = vi.fn()
const setSecret = vi.fn()
const deleteSecret = vi.fn()
const secretNames = vi.fn()
const down = vi.fn()

const environment = (worktree: string, state: Environment['state']): Environment => ({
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

const globalSettings = {
  ...DEFAULT_GLOBAL_SETTINGS,
  environments: {
    ...DEFAULT_GLOBAL_SETTINGS.environments,
    enabled: true,
    maxRunning: 3,
    allowlist: ['github.com'],
  },
}

const stored: WorkspaceSettings = {
  workspaceId: 'ws-1',
  overrides: {},
  extensions: {},
  environments: {
    allowlist: ['api.stripe.com'],
    secrets: [{ name: 'STRIPE_KEY', hosts: ['api.stripe.com'] }],
    mcp: [],
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  updateGlobal.mockResolvedValue({ settings: globalSettings })
  updateWorkspace.mockResolvedValue({ settings: stored })
  availability.mockResolvedValue({ data: { ok: true } })
  setSecret.mockResolvedValue({ data: { saved: true } })
  deleteSecret.mockResolvedValue({ data: { deleted: true } })
  secretNames.mockResolvedValue({ data: ['STRIPE_KEY'] })
  down.mockResolvedValue({ data: null })
  installElectronApi({
    settings: { updateGlobal, updateWorkspace },
    environments: { availability, setSecret, deleteSecret, secretNames, down },
  })
  resetStore(useSettingsStore, {
    globalSettings,
    workspaceSettings: new Map([['ws-1', stored]]),
  })
  resetStore(useEnvironmentsStore, { environments: [] })
  resetStore(useSessionStore)
  resetStore(useSettingsPanel)
  useWorkspaceStore.setState({ workspaces: [], projectsByWorkspaceId: new Map() })
  useExtensionRegistry.setState({ activeGlobalTabId: null })
})

describe('EnvironmentsSettings — global', () => {
  it('saves the switch', async () => {
    render(<EnvironmentsSettings />)
    await userEvent.click(await screen.findByRole('checkbox', { name: /Turn on environments/ }))
    expect(updateGlobal).toHaveBeenCalledWith({ environments: { enabled: false } })
  })

  it.each([
    { label: 'Max running', value: '5', patch: { maxRunning: 5 } },
    { label: 'CPUs', value: '4', patch: { cpus: 4 } },
    { label: 'Memory (GB)', value: '8', patch: { memoryGb: 8 } },
  ])('saves $label as a number when the box loses focus', async ({ label, value, patch }) => {
    render(<EnvironmentsSettings />)
    const box = await screen.findByLabelText(label)
    await userEvent.clear(box)
    await userEvent.type(box, value)
    await userEvent.tab()
    expect(updateGlobal).toHaveBeenCalledWith({ environments: patch })
  })

  it('saves the allowlist one host per line, without blank lines', async () => {
    render(<EnvironmentsSettings />)
    const box = await screen.findByLabelText('Allowed hosts')
    await userEvent.clear(box)
    await userEvent.type(box, 'github.com{enter}{enter}pypi.org')
    await userEvent.tab()
    expect(updateGlobal).toHaveBeenCalledWith({
      environments: { allowlist: ['github.com', 'pypi.org'] },
    })
  })
})

function openOneSessionInCoupon(): void {
  const project = projectFixture({
    id: 'p1',
    workspaceId: 'ws-1',
    worktreePath: '/wt/coupon',
    gitBranch: 'feat/coupon',
  })
  useWorkspaceStore.setState({
    workspaces: [workspaceFixture({ id: 'ws-1', name: 'storefront' })],
    projectsByWorkspaceId: new Map([['ws-1', [project]]]),
  })
  useSessionStore.setState({
    sessions: new Map([['s1', terminalSessionOf({ id: 's1', projectId: 'p1' })]]),
  })
}

describe('EnvironmentsSettings — running environments', () => {
  it('lists each environment that is not down, by branch, workspace, state and session count', () => {
    openOneSessionInCoupon()
    resetStore(useEnvironmentsStore, {
      environments: [
        environment('/wt/coupon', 'up'),
        environment('/repos/partmgr', 'failed'),
        environment('/repos/old', 'down'),
      ],
    })
    render(<EnvironmentsSettings />)
    const list = screen.getByRole('list', { name: 'Running environments' })
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual([
      expect.stringContaining('feat/coupon · storefront · up · 1 session'),
      expect.stringContaining('partmgr · failed · 0 sessions'),
    ])
  })
})

describe('EnvironmentsSettings — the Environments link and the empty list', () => {
  it('opens the Environments screen from the link and closes Settings', async () => {
    useSettingsPanel.getState().open('terminal')
    render(<EnvironmentsSettings />)
    await userEvent.click(screen.getByRole('button', { name: 'Open Environments' }))
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.environments')
    expect(useSettingsPanel.getState().section).toBeNull()
  })

  it('says so when no environment is running', () => {
    resetStore(useEnvironmentsStore, { environments: [environment('/repos/old', 'down')] })
    render(<EnvironmentsSettings />)
    expect(screen.getByText('No environment is running.')).toBeTruthy()
  })
})

describe('EnvironmentsSettings — stopping a running environment', () => {
  it('stops an environment only after the question is answered', async () => {
    resetStore(useEnvironmentsStore, { environments: [environment('/repos/partmgr', 'up')] })
    render(<EnvironmentsSettings />)
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(down).not.toHaveBeenCalled()
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Stop' }))
    expect(down).toHaveBeenCalledWith({ worktree: '/repos/partmgr' })
  })
})

describe('EnvironmentsSettings — availability', () => {
  it('shows why environments are unavailable', async () => {
    availability.mockResolvedValue({
      data: { ok: false, reason: 'Environments need macOS 26 on Apple silicon.' },
    })
    render(<EnvironmentsSettings />)
    expect(await screen.findByText('Environments need macOS 26 on Apple silicon.')).toBeTruthy()
  })

  it('shows no warning when environments are available', async () => {
    render(<EnvironmentsSettings />)
    await screen.findByLabelText('Allowed hosts')
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('EnvironmentsSettings — turning the switch on', () => {
  it('asks again, and drops the turned-off reason', async () => {
    resetStore(useSettingsStore, {
      globalSettings: {
        ...globalSettings,
        environments: { ...globalSettings.environments, enabled: false },
      },
    })
    availability.mockImplementation(async () => ({
      data: {
        ok: false,
        reason: useSettingsStore.getState().globalSettings?.environments.enabled
          ? 'Environments need macOS 26 on Apple silicon.'
          : 'Environments are turned off in Settings',
      },
    }))
    render(<EnvironmentsSettings />)
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Turn on environments' }))
    expect(await screen.findByText('Environments need macOS 26 on Apple silicon.')).toBeTruthy()
    expect(screen.queryByText('Environments are turned off in Settings')).toBeNull()
  })
})

describe('EnvironmentsSettings — turning the switch off', () => {
  it('shows no status once the switch turns off', async () => {
    availability.mockResolvedValue({
      data: { ok: false, reason: 'Environments need macOS 26 on Apple silicon.' },
    })
    updateGlobal.mockResolvedValue({
      settings: {
        ...globalSettings,
        environments: { ...globalSettings.environments, enabled: false },
      },
    })
    render(<EnvironmentsSettings />)
    await screen.findByRole('status')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Turn on environments' }))
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('WorkspaceEnvironmentsSettings', () => {
  it('saves the allowlist and keeps the secret mappings it did not touch', async () => {
    render(<WorkspaceEnvironmentsSettings workspaceId="ws-1" />)
    const box = await screen.findByLabelText('Extra allowed hosts')
    await userEvent.clear(box)
    await userEvent.type(box, 'registry.example.com')
    await userEvent.tab()
    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', {
      environments: { ...stored.environments, allowlist: ['registry.example.com'] },
    })
  })

  it('says which secrets have a stored value, and never shows one', async () => {
    render(<WorkspaceEnvironmentsSettings workspaceId="ws-1" />)
    expect(await screen.findByText('STRIPE_KEY')).toBeTruthy()
    expect(await screen.findByText('Value stored')).toBeTruthy()
    expect(secretNames).toHaveBeenCalledWith({ workspaceId: 'ws-1' })
  })
})

describe('WorkspaceEnvironmentsSettings — secret list', () => {
  it('lists one row per secret with whether its value is stored', async () => {
    resetStore(useSettingsStore, {
      globalSettings,
      workspaceSettings: new Map([
        [
          'ws-1',
          {
            ...stored,
            environments: {
              ...stored.environments!,
              secrets: [
                { name: 'STRIPE_KEY', hosts: ['api.stripe.com'] },
                { name: 'GITHUB_TOKEN', hosts: ['api.github.com', 'uploads.github.com'] },
              ],
            },
          },
        ],
      ]),
    })
    render(<WorkspaceEnvironmentsSettings workspaceId="ws-1" />)
    await screen.findByText('Value stored')
    const [stripe, github] = screen.getAllByRole('listitem')
    expect(stripe.textContent).toBe('STRIPE_KEYapi.stripe.comValue stored')
    expect(github.textContent).toBe('GITHUB_TOKENapi.github.com, uploads.github.comNo value yet')
    expect(within(github).getByRole('button', { name: 'Remove GITHUB_TOKEN' })).toBeTruthy()
  })
})

describe('WorkspaceEnvironmentsSettings — secrets', () => {
  it('adds a secret mapping, stores its value apart, and clears the value box', async () => {
    render(<WorkspaceEnvironmentsSettings workspaceId="ws-1" />)
    await userEvent.type(await screen.findByLabelText('Name'), 'GITHUB_TOKEN')
    await userEvent.type(screen.getByLabelText('Hosts'), 'api.github.com')
    await userEvent.type(screen.getByLabelText('Value'), 'ghp_realvalue')
    await userEvent.click(screen.getByRole('button', { name: 'Add secret' }))

    expect(setSecret).toHaveBeenCalledWith({
      workspaceId: 'ws-1',
      name: 'GITHUB_TOKEN',
      value: 'ghp_realvalue',
    })
    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', {
      environments: {
        ...stored.environments,
        secrets: [
          ...stored.environments!.secrets,
          { name: 'GITHUB_TOKEN', hosts: ['api.github.com'] },
        ],
      },
    })
    expect((screen.getByLabelText('Value') as HTMLInputElement).value).toBe('')
    expect(screen.queryByText('ghp_realvalue')).toBeNull()
  })
})

describe('WorkspaceEnvironmentsSettings — secret rules', () => {
  it('refuses a secret name that is not upper case', async () => {
    render(<WorkspaceEnvironmentsSettings workspaceId="ws-1" />)
    await userEvent.type(await screen.findByLabelText('Name'), 'github token')
    await userEvent.type(screen.getByLabelText('Hosts'), 'api.github.com')
    await userEvent.type(screen.getByLabelText('Value'), 'x')
    expect((screen.getByRole('button', { name: 'Add secret' }) as HTMLButtonElement).disabled).toBe(
      true
    )
  })

  it('removes a mapping and deletes its stored value', async () => {
    render(<WorkspaceEnvironmentsSettings workspaceId="ws-1" />)
    await userEvent.click(await screen.findByRole('button', { name: 'Remove STRIPE_KEY' }))
    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', {
      environments: { ...stored.environments, secrets: [] },
    })
    expect(deleteSecret).toHaveBeenCalledWith({ workspaceId: 'ws-1', name: 'STRIPE_KEY' })
  })
})
