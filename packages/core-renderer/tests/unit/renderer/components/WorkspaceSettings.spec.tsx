import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useSettingsStore } from '../../../../src/stores/settings.store'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { WorkspaceSettings } from '../../../../src/components/settings/WorkspaceSettings'
import { seedStore, workspaceFixture } from '../../../../../test-support/src/renderer-stores'
import { DEFAULT_GLOBAL_SETTINGS } from '../../../../../core-shared/src/schemas/settings.schema'
import type {
  GlobalSettings as GlobalSettingsValue,
  WorkspaceSettings as WorkspaceSettingsValue,
} from '../../../../../core-shared/src/types'
import { installElectronApi } from '../../../../../test-support/src/electron-api'

const updateWorkspace = vi.fn()

const globalSettings: GlobalSettingsValue = {
  ...DEFAULT_GLOBAL_SETTINGS,
  appearance: { theme: 'dark' },
  terminal: {
    ...DEFAULT_GLOBAL_SETTINGS.terminal,
    scrollbackLimit: 5000,
    defaultShell: '/bin/zsh',
  },
}

/** Main's settings API, holding this workspace's stored overrides. */
function installSettings(overrides: WorkspaceSettingsValue['overrides'] = {}): void {
  const stored: WorkspaceSettingsValue = { workspaceId: 'ws-1', extensions: {}, overrides }
  updateWorkspace.mockResolvedValue({ settings: stored })
  installElectronApi({
    environments: {
      availability: async () => ({ data: { ok: true as const } }),
      secretNames: async () => ({ data: [] }),
    },
    settings: {
      getGlobal: vi.fn(async () => ({ settings: globalSettings })),
      getWorkspace: vi.fn(async () => ({ settings: stored })),
      updateWorkspace,
    },
    // No extension declares a workspace-scoped setting here; WorkspaceExtensionSettings.spec covers those.
    extension: {
      getSettingsSchemas: vi.fn(async () => ({ schemas: [] })),
      getSettingsValues: vi.fn(async () => ({ values: {} })),
      onListChanged: vi.fn(() => () => {}),
    },
  })
  useSettingsStore.setState({
    ...useSettingsStore.getInitialState(),
    globalSettings,
    workspaceSettings: new Map([['ws-1', stored]]),
  })
}

/** The settings field whose heading is `label`. */
const fieldOf = (label: string): HTMLElement => screen.getByRole('group', { name: label })

beforeEach(() => {
  vi.clearAllMocks()
  installSettings()
  seedStore(useWorkspaceStore, {
    workspaces: [workspaceFixture({ id: 'ws-1', name: 'My Workspace' })],
  })
})

const recordUse = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/usage/record', () => ({ recordUse }))

describe('WorkspaceSettings', () => {
  it('shows loading when globalSettings is null', () => {
    useSettingsStore.setState({ globalSettings: null })
    window.electronAPI.settings.getGlobal = vi.fn(() => new Promise<never>(() => {}))
    render(<WorkspaceSettings workspaceId="ws-1" />)
    expect(screen.getByText('Loading...')).not.toBeNull()
  })

  it('renders workspace name in title', () => {
    render(<WorkspaceSettings workspaceId="ws-1" />)
    expect(screen.getByText(/Settings for: My Workspace/)).not.toBeNull()
  })

  it('shows workspaceId when workspace not found', () => {
    seedStore(useWorkspaceStore, { workspaces: [] })
    render(<WorkspaceSettings workspaceId="ws-unknown" />)
    expect(screen.getByText(/Settings for: ws-unknown/)).not.toBeNull()
  })

  it("loads the workspace's stored theme on mount", async () => {
    installSettingsOnlyInMain({ appearance: { theme: 'light' } })
    render(<WorkspaceSettings workspaceId="ws-1" />)
    const light = await screen.findByRole('radio', { name: 'Day', checked: true })
    expect(light).not.toBeNull()
  })
})

/** Main holds `overrides` for ws-1; the renderer store has not loaded them yet. */
function installSettingsOnlyInMain(overrides: WorkspaceSettingsValue['overrides']): void {
  installSettings(overrides)
  useSettingsStore.setState({ workspaceSettings: new Map() })
}

describe('WorkspaceSettings — the theme', () => {
  it('offers Night, Day, Match the system and the global default', () => {
    render(<WorkspaceSettings workspaceId="ws-1" />)
    const radios = within(fieldOf('Theme')).getAllByRole('radio')
    expect(radios.map((radio) => (radio as HTMLInputElement).labels?.[0]?.textContent)).toEqual([
      'Night',
      'Day',
      'Match the system',
      'Use global default',
    ])
  })

  it('saves the theme the user picks', async () => {
    const user = userEvent.setup()
    render(<WorkspaceSettings workspaceId="ws-1" />)
    await user.click(within(fieldOf('Theme')).getByRole('radio', { name: 'Day' }))
    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', { appearance: { theme: 'light' } })
  })

  it('clears the theme override with "Use global default"', async () => {
    const user = userEvent.setup()
    installSettings({ appearance: { theme: 'light' } })
    render(<WorkspaceSettings workspaceId="ws-1" />)
    const field = fieldOf('Theme')
    await user.click(within(field).getByRole('radio', { name: 'Use global default' }))
    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', { appearance: undefined })
  })
})

/** Types `value` into the scrollback field key by key, over an emptied field. */
async function typeScrollback(user: ReturnType<typeof userEvent.setup>, value: string) {
  const input = within(fieldOf('Scrollback')).getByRole('spinbutton')
  await user.clear(input)
  await user.type(input, value)
}

describe('WorkspaceSettings — the scrollback limit', () => {
  it('saves a value typed key by key when the field loses focus', async () => {
    const user = userEvent.setup()
    render(<WorkspaceSettings workspaceId="ws-1" />)
    await typeScrollback(user, '8000')
    await user.tab()
    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', { terminal: { scrollbackLimit: 8000 } })
  })

  it('refuses a value below 1000 when Enter commits it and says why', async () => {
    const user = userEvent.setup()
    render(<WorkspaceSettings workspaceId="ws-1" />)
    await typeScrollback(user, '100')
    await user.keyboard('{Enter}')
    expect(updateWorkspace).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Enter a number from 1,000 to 100,000.')
  })

  it('clears the scrollback override with "Use global default"', async () => {
    const user = userEvent.setup()
    render(<WorkspaceSettings workspaceId="ws-1" />)
    const field = fieldOf('Scrollback')
    await user.click(within(field).getByRole('button', { name: 'Use global default' }))
    // Only the scrollback: the workspace's own shell, if it sets one, stays.
    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', {
      terminal: { scrollbackLimit: undefined },
    })
  })
})

describe('WorkspaceSettings — the worktree base directory', () => {
  const worktreeBox = () => screen.getByPlaceholderText('Leave empty to use <repo>/.worktrees')

  it('hands an emptied directory back to the global one on blur', async () => {
    const user = userEvent.setup()
    render(<WorkspaceSettings workspaceId="ws-1" />)
    await user.click(worktreeBox())
    await user.tab()
    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', { git: { worktreeBaseDir: undefined } })
  })

  it('saves the trimmed directory on blur', async () => {
    const user = userEvent.setup()
    render(<WorkspaceSettings workspaceId="ws-1" />)
    await user.type(worktreeBox(), '  /custom/dir  ')
    await user.tab()
    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', {
      git: { worktreeBaseDir: '/custom/dir' },
    })
  })

  it('clears a directory override with "Use global default"', async () => {
    const user = userEvent.setup()
    installSettings({ git: { worktreeBaseDir: '/custom' } })
    render(<WorkspaceSettings workspaceId="ws-1" />)
    const field = fieldOf('Worktree base directory')
    await user.click(within(field).getByRole('button', { name: 'Use global default' }))
    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', { git: { worktreeBaseDir: undefined } })
  })
})

describe('WorkspaceSettings — the branch exclude patterns', () => {
  const patternsBox = () => screen.getByPlaceholderText(/gh-readonly-queue/)

  it('saves one pattern per line on blur', async () => {
    const user = userEvent.setup()
    render(<WorkspaceSettings workspaceId="ws-1" />)
    await user.type(patternsBox(), 'gh-readonly-queue/*{Enter}renovate/*')
    await user.tab()
    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', {
      git: { branchExcludePatterns: ['gh-readonly-queue/*', 'renovate/*'] },
    })
  })

  it('hands blank patterns back to the global ones on blur', async () => {
    const user = userEvent.setup()
    render(<WorkspaceSettings workspaceId="ws-1" />)
    await user.type(patternsBox(), '   ')
    await user.tab()
    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', {
      git: { branchExcludePatterns: undefined },
    })
  })
})

describe('WorkspaceSettings — the branch exclude patterns override', () => {
  it('clears a patterns override with "Use global default"', async () => {
    const user = userEvent.setup()
    installSettings({ git: { branchExcludePatterns: ['renovate/*'] } })
    render(<WorkspaceSettings workspaceId="ws-1" />)
    const field = fieldOf('Branch exclude patterns')
    await user.click(within(field).getByRole('button', { name: 'Use global default' }))
    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', {
      git: { branchExcludePatterns: undefined },
    })
  })
})

describe('WorkspaceSettings — mounts the Quick actions section scoped to the workspace', () => {
  it('saves a new quick action to this workspace', async () => {
    const user = userEvent.setup()
    render(<WorkspaceSettings workspaceId="ws-1" />)
    await user.click(screen.getByRole('button', { name: 'Add action' }))
    await user.type(screen.getByLabelText('Label'), 'Deploy')
    await user.type(screen.getByLabelText('Body'), 'echo deploy')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', {
      quickActions: { custom: [expect.objectContaining({ label: 'Deploy' })] },
    })
  })
})

describe("WorkspaceSettings — the workspace's own default shell", () => {
  const shellBox = () => screen.getByRole('textbox', { name: 'Default shell' }) as HTMLInputElement

  it('shows the global shell until the workspace sets its own, then saves that one', async () => {
    const user = userEvent.setup()
    render(<WorkspaceSettings workspaceId="ws-1" />)
    expect(shellBox().value).toBe('/bin/zsh')

    await user.clear(shellBox())
    await user.type(shellBox(), '  /bin/fish ')
    await user.tab()

    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', {
      terminal: { defaultShell: '/bin/fish' },
    })
  })

  it('hands the shell back to the global one with "Use global default"', async () => {
    const user = userEvent.setup()
    installSettings({ terminal: { defaultShell: '/bin/fish' } })
    render(<WorkspaceSettings workspaceId="ws-1" />)
    expect(shellBox().value).toBe('/bin/fish')

    const field = fieldOf('Default shell')
    await user.click(within(field).getByRole('button', { name: 'Use global default' }))

    expect(updateWorkspace).toHaveBeenCalledWith('ws-1', { terminal: { defaultShell: undefined } })
  })
})
