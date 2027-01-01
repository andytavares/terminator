import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useSettingsStore } from '../../../../src/stores/settings.store'
import { GlobalSettings } from '../../../../src/components/settings/GlobalSettings'
import { resetStore } from '../../../../../test-support/src/renderer-stores'
import { DEFAULT_GLOBAL_SETTINGS } from '../../../../../core-shared/src/schemas/settings.schema'
import type { GlobalSettings as GlobalSettingsValue } from '../../../../../core-shared/src/types'
import { installElectronApi } from '../../../../../test-support/src/electron-api'

const mockUpdateGlobal = vi.fn()

const globalSettings: GlobalSettingsValue = {
  ...DEFAULT_GLOBAL_SETTINGS,
  appearance: { theme: 'dark' },
  terminal: {
    ...DEFAULT_GLOBAL_SETTINGS.terminal,
    scrollbackLimit: 5000,
    defaultShell: '/bin/zsh',
  },
  ui: {
    hasSeenWelcome: false,
    editor: '',
    showMetricsBar: false,
    nameSessionsFromPrompt: true,
    showUsageTab: true,
    sidebarMode: 'tree',
  },
  sidebar: { staleAfterMs: 7_200_000 },
}

beforeEach(() => {
  vi.clearAllMocks()
  mockUpdateGlobal.mockResolvedValue({ settings: globalSettings })
  resetStore(useSettingsStore, { globalSettings, workspaceSettings: new Map() })
  installElectronApi({
    environments: {
      availability: async () => ({ data: { ok: true as const } }),
      secretNames: async () => ({ data: [] }),
    },
    settings: { updateGlobal: mockUpdateGlobal },
    agents: { known: async () => ({ data: [] }) },
  })
})

const recordUse = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/usage/record', () => ({ recordUse }))

describe('GlobalSettings — Usage in the sidebar', () => {
  it('is checked by default and saves an off', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    const checkbox = screen.getByRole('checkbox', { name: 'Show Usage in the sidebar' })
    expect((checkbox as HTMLInputElement).checked).toBe(true)
    await user.click(checkbox)
    expect(mockUpdateGlobal).toHaveBeenCalledWith({ ui: { showUsageTab: false } })
  })
})

describe('GlobalSettings — Group work by', () => {
  it('offers Repo and State, starts on Repo, and saves State as the inbox mode', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    const mode = within(screen.getByRole('radiogroup', { name: 'Group work by' }))
    expect(mode.getAllByRole('radio').map((option) => option.textContent)).toEqual([
      'Repo',
      'State',
    ])
    expect(mode.getByRole('radio', { name: 'Repo', checked: true })).toBeTruthy()
    await user.click(mode.getByRole('radio', { name: 'State' }))
    expect(mockUpdateGlobal).toHaveBeenCalledWith({ ui: { sidebarMode: 'inbox' } })
  })
})

describe('GlobalSettings', () => {
  it('shows loading when globalSettings is null', () => {
    resetStore(useSettingsStore, { globalSettings: null })
    render(<GlobalSettings page="appearance" />)
    expect(screen.getByText('Loading...')).toBeTruthy()
  })

  it('offers Night, Day and Match the system as cards, with the saved one checked', () => {
    render(<GlobalSettings page="appearance" />)
    const theme = within(screen.getByRole('radiogroup', { name: 'Theme' }))
    expect(theme.getAllByRole('radio').map((radio) => radio.getAttribute('aria-label'))).toEqual([
      'Night',
      'Day',
      'Match the system',
    ])
    expect(theme.getByRole('radio', { name: 'Night', checked: true })).toBeTruthy()
  })

  it('saves the system theme when Match the system is picked', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const user = userEvent.setup()
    render(<GlobalSettings page="appearance" />)
    await user.click(screen.getByRole('radio', { name: 'Match the system' }))
    expect(mockUpdateGlobal).toHaveBeenCalledWith({ appearance: { theme: 'system' } })
  })

  it('stores the light theme when the Day card is picked', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="appearance" />)
    await user.click(screen.getByRole('radio', { name: 'Day' }))
    expect(mockUpdateGlobal).toHaveBeenCalledWith({ appearance: { theme: 'light' } })
  })
})

describe('GlobalSettings — pages', () => {
  it('shows only the Terminal fields on the Terminal page', () => {
    render(<GlobalSettings page="terminal" />)
    expect(screen.getByRole('heading', { name: 'Terminal' })).toBeTruthy()
    expect(screen.queryByRole('radiogroup', { name: 'Theme' })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: /show cpu/i })).toBeNull()
  })

  it('shows only the Interface fields on the Interface page', () => {
    render(<GlobalSettings page="interface" />)
    expect(screen.getByRole('heading', { name: 'Interface' })).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Scrollback' })).toBeNull()
    expect(screen.queryByRole('radiogroup', { name: 'Theme' })).toBeNull()
  })
})

describe('GlobalSettings — sentence-case labels', () => {
  it('labels the scrollback field Scrollback and puts the range in its help', () => {
    render(<GlobalSettings page="terminal" />)
    const scrollback = within(screen.getByRole('group', { name: 'Scrollback' }))
    expect(scrollback.getByText('1,000 to 100,000 lines')).toBeTruthy()
  })

  it.each([
    ['terminal', 'Default shell'],
    ['terminal', 'Worktree base directory'],
    ['terminal', 'Branch exclude patterns'],
    ['interface', 'Default delivery targets'],
    ['interface', 'Per-notification overrides'],
  ] as const)('labels a %s field "%s"', (page, label) => {
    render(<GlobalSettings page={page} />)
    expect(screen.getByText(label, { selector: 'label' })).toBeTruthy()
  })
})

describe('GlobalSettings — the scrollback limit', () => {
  it('keeps each digit typed and saves the limit when Enter commits it', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="terminal" />)
    const input = screen.getByDisplayValue('5000')
    await user.clear(input)
    await user.type(input, '8000')
    expect((input as HTMLInputElement).value).toBe('8000')
    expect(mockUpdateGlobal).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')
    expect(mockUpdateGlobal).toHaveBeenCalledWith({ terminal: { scrollbackLimit: 8000 } })
  })

  it.each([
    ['below the minimum', '500'],
    ['above the maximum', '200000'],
  ])('refuses a limit %s when the field loses focus and says why', async (_case, limit) => {
    const user = userEvent.setup()
    render(<GlobalSettings page="terminal" />)
    const input = screen.getByDisplayValue('5000')
    await user.clear(input)
    await user.type(input, limit)
    await user.tab()
    expect(mockUpdateGlobal).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Enter a number from 1,000 to 100,000.')
  })
})

describe('GlobalSettings — text fields', () => {
  it('saves the worktree base directory when the field loses focus', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="terminal" />)
    const worktreeInput = screen.getByPlaceholderText('Leave empty to use <repo>/.worktrees')
    await user.type(worktreeInput, '/my/worktrees')
    await user.tab()
    expect(mockUpdateGlobal).toHaveBeenCalledWith({ git: { worktreeBaseDir: '/my/worktrees' } })
  })

  it('saves a changed default shell when the field loses focus', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="terminal" />)
    const shellInput = screen.getByRole('textbox', { name: 'Default shell' })
    await user.clear(shellInput)
    await user.type(shellInput, '/bin/bash')
    await user.tab()
    expect(mockUpdateGlobal).toHaveBeenCalledWith({ terminal: { defaultShell: '/bin/bash' } })
  })
})

describe('GlobalSettings — the terminal font', () => {
  it('saves the font typed, and an emptied field hands terminals back the bundled face', async () => {
    mockUpdateGlobal.mockImplementation(async (patch: Pick<GlobalSettingsValue, 'terminal'>) => ({
      settings: { ...globalSettings, terminal: { ...globalSettings.terminal, ...patch.terminal } },
    }))
    const user = userEvent.setup()
    render(<GlobalSettings page="terminal" />)
    const font = screen.getByRole('textbox', { name: 'Terminal font' })
    await user.type(font, 'JetBrains Mono')
    await user.tab()
    await user.clear(font)
    await user.tab()
    expect(mockUpdateGlobal.mock.calls).toEqual([
      [{ terminal: { fontFamily: 'JetBrains Mono' } }],
      [{ terminal: { fontFamily: '' } }],
    ])
  })
})

describe('GlobalSettings — terminal and branch preferences', () => {
  it('saves the metrics bar as shown when its checkbox is checked', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    const checkbox = screen.getByRole('checkbox', { name: /show cpu/i })
    await user.click(checkbox)
    expect(mockUpdateGlobal).toHaveBeenCalledWith({ ui: { showMetricsBar: true } })
  })

  it('saves the trimmed, non-empty branch patterns when the textarea loses focus', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="terminal" />)
    const textarea = screen.getByPlaceholderText(/gh-readonly-queue/i)
    await user.clear(textarea)
    await user.type(textarea, 'renovate/*{Enter}{Enter}  release/*  ')
    await user.tab()
    expect(mockUpdateGlobal).toHaveBeenCalledWith({
      git: { branchExcludePatterns: ['renovate/*', 'release/*'] },
    })
  })

  it('saves prompt-for-name as on when its checkbox is checked', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="terminal" />)
    const checkbox = screen.getByRole('checkbox', { name: /prompt for session name/i })
    await user.click(checkbox)
    expect(mockUpdateGlobal).toHaveBeenCalledWith({ terminal: { promptForName: true } })
  })
})

describe('GlobalSettings — Notifications', () => {
  it('renders the default target checkboxes, all checked by default', () => {
    render(<GlobalSettings page="interface" />)
    expect(screen.getAllByRole('checkbox', { name: 'System' })[0]).toHaveProperty('checked', true)
    expect(screen.getAllByRole('checkbox', { name: 'In-app' })[0]).toHaveProperty('checked', true)
    expect(screen.getAllByRole('checkbox', { name: 'Toast' })[0]).toHaveProperty('checked', true)
  })

  it('unchecking a default target removes it from the array', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    await user.click(screen.getAllByRole('checkbox', { name: 'System' })[0])
    expect(mockUpdateGlobal).toHaveBeenCalledWith({
      notifications: { defaultTargets: ['center', 'toast'] },
    })
  })
})

describe('GlobalSettings — Notifications — checking an absent default target adds it back', () => {
  it('checking an absent default target adds it back', async () => {
    const user = userEvent.setup()
    resetStore(useSettingsStore, {
      globalSettings: {
        ...globalSettings,
        notifications: { ...globalSettings.notifications, defaultTargets: ['toast'] },
      },
    })
    render(<GlobalSettings page="interface" />)
    await user.click(screen.getAllByRole('checkbox', { name: 'System' })[0])
    expect(mockUpdateGlobal).toHaveBeenCalledWith({
      notifications: { defaultTargets: ['toast', 'system'] },
    })
  })

  it('renders a per-notification override row for each core notification kind', () => {
    render(<GlobalSettings page="interface" />)
    expect(screen.getByText('Terminal bell (session needs attention)')).toBeTruthy()
    expect(screen.getByText('Branch switch failed')).toBeTruthy()
    expect(screen.getByText('Extension install failed')).toBeTruthy()
  })
})

describe('GlobalSettings — Notifications — checking a target on a core notification override row saves that override', () => {
  it('checking a target on a core notification override row saves that override', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    const row = screen.getByRole('group', { name: 'Terminal bell (session needs attention)' })
    const systemCheckbox = within(row).getAllByRole('checkbox')[0]
    await user.click(systemCheckbox)
    expect(mockUpdateGlobal).toHaveBeenCalledWith({
      notifications: { overrides: { terminalBell: ['system'] } },
    })
  })
})

describe('GlobalSettings — mounts the Quick actions section', () => {
  it('mounts the Quick actions section', () => {
    render(<GlobalSettings page="terminal" />)
    expect(screen.getByText('Quick actions')).toBeTruthy()
    expect(screen.getByText('Add action')).toBeTruthy()
  })
})

describe('GlobalSettings — Notifications — wait between bell alerts', () => {
  const bellField = () =>
    screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Wait between bell alerts (seconds)' })

  it('shows 30 seconds, and saves a change, 0 included', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    expect(bellField().value).toBe('30')
    await user.clear(bellField())
    await user.type(bellField(), '0')
    await user.tab()
    expect(mockUpdateGlobal).toHaveBeenCalledWith({ notifications: { bellIntervalSeconds: 0 } })
  })

  it.each(['601', '-1', '1.5'])('does not save %s', async (typed) => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    await user.clear(bellField())
    await user.type(bellField(), typed)
    await user.tab()
    expect(mockUpdateGlobal).not.toHaveBeenCalled()
  })

  it('does not save an emptied field as 0', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    await user.clear(bellField())
    await user.tab()
    expect(mockUpdateGlobal).not.toHaveBeenCalled()
  })
})

const field = () => screen.getByLabelText('Mark sessions stale after (minutes)')

describe('GlobalSettings — staleness threshold (FR-020)', () => {
  it('shows the current threshold in minutes', () => {
    render(<GlobalSettings page="interface" />)
    expect((field() as HTMLInputElement).value).toBe('120')
  })

  it('saves a changed threshold as milliseconds', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    await user.clear(field())
    await user.type(field(), '30')
    await user.tab()
    expect(mockUpdateGlobal).toHaveBeenCalledWith({ sidebar: { staleAfterMs: 1_800_000 } })
  })

  it('accepts the one-minute minimum', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    await user.clear(field())
    await user.type(field(), '1')
    await user.tab()
    expect(mockUpdateGlobal).toHaveBeenCalledWith({ sidebar: { staleAfterMs: 60_000 } })
  })
})

describe('GlobalSettings — staleness threshold (FR-020) — out of range', () => {
  it('rejects zero rather than making every session stale', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    await user.clear(field())
    await user.type(field(), '0')
    await user.tab()
    expect(mockUpdateGlobal).not.toHaveBeenCalled()
  })

  it('rejects a value beyond thirty days', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    await user.clear(field())
    await user.type(field(), '43201')
    await user.tab()
    expect(mockUpdateGlobal).not.toHaveBeenCalled()
  })
})

describe('GlobalSettings — staleness threshold (FR-020) — rejects a non-numeric entry', () => {
  it('rejects a non-numeric entry', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    await user.clear(field())
    await user.tab()
    expect(mockUpdateGlobal).not.toHaveBeenCalled()
  })

  it('rounds a fractional entry to whole minutes', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    await user.clear(field())
    await user.type(field(), '2.6')
    await user.tab()
    expect(mockUpdateGlobal).toHaveBeenCalledWith({ sidebar: { staleAfterMs: 180_000 } })
  })
})

describe('GlobalSettings — values left unset', () => {
  it('keeps the default shell when the field is cleared', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="terminal" />)
    const shellInput = screen.getByRole('textbox', { name: 'Default shell' })
    await user.clear(shellInput)
    await user.type(shellInput, '   ')
    await user.tab()
    expect(mockUpdateGlobal).not.toHaveBeenCalled()
  })
})

describe('GlobalSettings — the retired hide-on-Home setting', () => {
  // The deck holds every place, so Home never hides it (ADR 175).
  it('offers no way to hide the deck on Home', () => {
    render(<GlobalSettings page="interface" />)
    expect(screen.queryByRole('checkbox', { name: /on home/i })).toBeNull()
  })
})

describe('GlobalSettings — name tabs from the first message', () => {
  it('is on by default and saves an off', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="interface" />)
    const checkbox = screen.getByRole('checkbox', { name: 'Name tabs from the first message' })
    expect((checkbox as HTMLInputElement).checked).toBe(true)
    await user.click(checkbox)
    expect(mockUpdateGlobal).toHaveBeenCalledWith({ ui: { nameSessionsFromPrompt: false } })
  })
})

describe('GlobalSettings — Delete closed sessions after', () => {
  const hoursField = (): HTMLInputElement =>
    screen.getByRole('spinbutton', { name: /Delete closed sessions after/ }) as HTMLInputElement

  it('shows the 24-hour default and saves a new number of hours', async () => {
    const user = userEvent.setup()
    render(<GlobalSettings page="terminal" />)
    expect(hoursField().value).toBe('24')
    await user.clear(hoursField())
    await user.type(hoursField(), '48')
    expect(mockUpdateGlobal).toHaveBeenLastCalledWith({ sessions: { deleteClosedAfterHours: 48 } })
  })

  it.each(['0', '721'])('never saves %s hours, outside one hour to thirty days', async (hours) => {
    const user = userEvent.setup()
    render(<GlobalSettings page="terminal" />)
    await user.clear(hoursField())
    await user.type(hoursField(), hours)
    expect(mockUpdateGlobal).not.toHaveBeenCalledWith({
      sessions: { deleteClosedAfterHours: Number(hours) },
    })
  })
})
