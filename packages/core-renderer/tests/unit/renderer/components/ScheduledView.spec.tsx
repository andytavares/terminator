import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { ScheduledView } from '../../../../src/components/home/ScheduledView'
import { useStartWorkStore } from '../../../../src/components/home/start-work'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { useToastStore } from '../../../../src/stores/toast.store'
import { useExtensionRegistry } from '../../../../src/extensions/registry'
import { installElectronApi, pushedEvent } from '../../../../../test-support/src/electron-api'
import type { DueSchedule, Schedule } from '../../../../../core-shared/src/schemas/schedules.schema'
import type { Workspace } from '../../../../../core-shared/src/types/index'
import { useScheduledRunSessions } from '../../../../src/components/home/scheduled-run-sessions'
import { useSessionStore } from '../../../../src/stores/session.store'
import { terminalSessionOf } from '../../../../../test-support/src/renderer-stores'
import { SESSION_DRAG_TYPE } from '../../../../src/components/agent/session-drag'

const revealSession = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/terminal/navigate-to-session', () => ({ revealSession }))

const triage: Schedule = {
  id: 's1',
  repoRoot: '/work/payments-api',
  prompt: 'Triage the inbox',
  runAs: 'terminal',
  kind: 'repeat',
  repeat: { every: 1, unit: 'day', days: [], between: null, overlap: 'skip' },
  branch: null,
  time: '09:00',
  date: null,
  newWorktree: true,
  agentId: null,
  lastRunAt: null,
  paused: false,
  createdAt: '2026-11-04T08:00:00.000Z',
}

const summarise: Schedule = {
  ...triage,
  id: 's2',
  repoRoot: null,
  newWorktree: false,
  runAs: 'agent',
  prompt: 'Summarise merged pull requests',
  lastRunAt: '2026-11-05T09:00:00',
  paused: true,
}

const payments: Workspace = {
  id: 'ws-1',
  name: 'Payments',
  folderPath: '/work/payments-api',
  color: '',
  tags: [],
  createdAt: '',
  updatedAt: '',
}

const schedules = {
  list: vi.fn(),
  delete: vi.fn(),
  pause: vi.fn(),
  runNow: vi.fn(),
}
const ran = pushedEvent<[DueSchedule]>()

beforeEach(() => {
  vi.clearAllMocks()
  schedules.list.mockResolvedValue({ data: [triage, summarise] })
  schedules.delete.mockResolvedValue({ data: true })
  schedules.pause.mockResolvedValue({ data: true })
  schedules.runNow.mockResolvedValue({ data: true })
  installElectronApi({
    schedules: { ...schedules, onRun: ran.addListener },
    agents: { list: async () => ({ data: [{ id: 'claude', label: 'Claude Code' }] }) },
  })
  useWorkspaceStore.setState({ workspaces: [payments] })
  useExtensionRegistry.setState({ startWorkOptions: new Map() })
  useStartWorkStore.getState().closeLauncher()
  useToastStore.setState({ toasts: [] })
  useScheduledRunSessions.setState({ sessions: new Map() })
  useSessionStore.setState({ sessions: new Map() })
})

const shown = async () => {
  render(<ScheduledView />)
  await act(async () => {})
}
const rowOf = (prompt: string) => screen.getByRole('row', { name: (name) => name.includes(prompt) })
const openMenu = (user: UserEvent, prompt: string) =>
  user.click(screen.getByRole('button', { name: `Actions for ${prompt}` }))
const menuItems = () =>
  within(screen.getByRole('menu'))
    .getAllByRole('menuitem')
    .map((item) => item.textContent)

describe('ScheduledView — loading', () => {
  it('shows the loading status until the runs arrive', async () => {
    schedules.list.mockReturnValue(new Promise(() => {}))
    render(<ScheduledView />)
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy()
  })
})

describe('ScheduledView — the table', () => {
  it('counts the runs in the summary line without quoting a prompt', async () => {
    await shown()
    const summary = screen.getByText(
      (_, el) => el?.tagName === 'P' && (el.textContent ?? '').includes('scheduled runs')
    )
    expect(summary.textContent).toBe('2 scheduled runs · they run while Terminator is open')
  })
})

describe('ScheduledView — the table columns', () => {
  it('lists every run in one flat table with no workspace heading rows', async () => {
    await shown()
    const table = screen.getByRole('table', { name: 'Scheduled runs' })
    expect(within(table).queryAllByRole('rowheader')).toEqual([])
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent)
    expect(headers).toEqual([
      'Prompt',
      'Workspace',
      'Repeats',
      'Next run',
      'Last run',
      'State',
      '',
      '',
    ])
  })
})

describe('ScheduledView — a row', () => {
  it('shows the workspace, repeat, last run and state of each run', async () => {
    await shown()
    const row = rowOf('Triage the inbox')
    expect(within(row).getByText('Payments')).toBeTruthy()
    expect(within(row).getByText('every day at 09:00')).toBeTruthy()
    expect(within(row).getByText('Never')).toBeTruthy()
    expect(within(row).getByText('On')).toBeTruthy()
    const global = rowOf('Summarise merged pull requests')
    expect(within(global).getByText('No workspace')).toBeTruthy()
    expect(within(global).getByText('Thu 5 Nov 09:00')).toBeTruthy()
    expect(within(global).getByText('Paused')).toBeTruthy()
  })
})

describe('ScheduledView — how a run starts', () => {
  it.each([
    ['Triage the inbox', 'Runs as Terminal'],
    ['Summarise merged pull requests', 'Runs as Claude Code'],
  ])('says in the menu of "%s" how it starts: %s', async (prompt, runsAs) => {
    const user = userEvent.setup()
    await shown()
    await openMenu(user, prompt)
    expect(within(screen.getByRole('menu')).getByText(runsAs)).toBeTruthy()
  })
})

describe('ScheduledView — the table, paused runs and editing', () => {
  it.each([
    ['Summarise merged pull requests', 1, ['Resume', 'Edit…', 'Remove…']],
    ['Triage the inbox', 0, ['Pause', 'Edit…', 'Remove…']],
  ])('marks "%s" Paused %i time(s), and its menu offers %j', async (prompt, badges, items) => {
    const user = userEvent.setup()
    await shown()
    expect(within(rowOf(prompt)).queryAllByText('Paused')).toHaveLength(badges)
    await openMenu(user, prompt)
    expect(menuItems()).toEqual(items)
  })

  it.each([
    ['its row is clicked', (user: UserEvent) => user.click(rowOf('Triage the inbox'))],
    [
      'Edit… is chosen from its menu',
      async (user: UserEvent) => {
        await openMenu(user, 'Triage the inbox')
        await user.click(screen.getByRole('menuitem', { name: 'Edit…' }))
      },
    ],
  ])('opens Start work to edit the run when %s', async (_case, edit) => {
    const user = userEvent.setup()
    await shown()
    await edit(user)
    expect(useStartWorkStore.getState()).toMatchObject({ open: true, editing: triage })
  })
})

describe('ScheduledView — after an edit', () => {
  it('reads the list again when Start work closes, and shows the new time', async () => {
    await shown()
    act(() => useStartWorkStore.getState().openLauncher('', triage))
    schedules.list.mockResolvedValue({ data: [{ ...triage, time: '14:30' }, summarise] })
    act(() => useStartWorkStore.getState().closeLauncher())
    expect(await within(rowOf('Triage the inbox')).findByText(/every day at 14:30/)).toBeTruthy()
  })
})

describe('ScheduledView — pausing and resuming from the row menu', () => {
  it.each([
    {
      action: 'Pause',
      prompt: 'Triage the inbox',
      data: [{ ...triage, paused: true }, summarise],
      saved: { id: 's1', paused: true },
      badges: 1,
    },
    {
      action: 'Resume',
      prompt: 'Summarise merged pull requests',
      data: [triage, { ...summarise, paused: false }],
      saved: { id: 's2', paused: false },
      badges: 0,
    },
  ])('$action on "$prompt" saves it and shows the list read again', async (row) => {
    const user = userEvent.setup()
    await shown()
    schedules.list.mockResolvedValue({ data: row.data })
    await openMenu(user, row.prompt)
    await user.click(screen.getByRole('menuitem', { name: row.action }))
    expect(schedules.pause).toHaveBeenCalledWith(row.saved)
    expect(within(rowOf(row.prompt)).queryAllByText('Paused')).toHaveLength(row.badges)
  })
})

describe('ScheduledView — Run now', () => {
  it('runs a run now from its row, shows its new last run and does not open edit', async () => {
    const user = userEvent.setup()
    await shown()
    schedules.list.mockResolvedValue({
      data: [{ ...triage, lastRunAt: '2026-11-06T10:15:00' }, summarise],
    })
    await user.click(within(rowOf('Triage the inbox')).getByRole('button', { name: 'Run now' }))
    expect(schedules.runNow).toHaveBeenCalledWith({ id: 's1' })
    expect(within(rowOf('Triage the inbox')).getByText('Fri 6 Nov 10:15')).toBeTruthy()
    expect(useStartWorkStore.getState().open).toBe(false)
  })
})

describe('ScheduledView — Run now failures and runs that come due', () => {
  it('says in plain words when a run could not start now', async () => {
    const user = userEvent.setup()
    schedules.runNow.mockResolvedValue({ error: 'failed', message: 'ZodError: id' })
    await shown()
    await user.click(within(rowOf('Triage the inbox')).getByRole('button', { name: 'Run now' }))
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual([
      'Triage the inbox could not be started now.',
    ])
  })

  it('reads the list again after a run comes due', async () => {
    await shown()
    schedules.list.mockResolvedValue({ data: [summarise] })
    await act(async () =>
      ran.deliver({
        ...triage,
        unattended: { settingsPath: '', systemPromptPath: '', systemPrompt: '' },
      })
    )
    expect(screen.queryByText('Triage the inbox')).toBeNull()
  })
})

describe('ScheduledView — removing a run', () => {
  it('asks first, and keeps the run when the question is cancelled', async () => {
    const user = userEvent.setup()
    await shown()
    await openMenu(user, 'Triage the inbox')
    await user.click(screen.getByRole('menuitem', { name: 'Remove…' }))
    const dialog = screen.getByRole('dialog', { name: 'Remove this scheduled run?' })
    expect(within(dialog).getByText('Triage the inbox')).toBeTruthy()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(schedules.delete).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('removes the run on confirm and shows the list without it', async () => {
    const user = userEvent.setup()
    await shown()
    schedules.list.mockResolvedValue({ data: [summarise] })
    await openMenu(user, 'Triage the inbox')
    await user.click(screen.getByRole('menuitem', { name: 'Remove…' }))
    const dialog = screen.getByRole('dialog', { name: 'Remove this scheduled run?' })
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }))
    expect(schedules.delete).toHaveBeenCalledWith({ id: 's1' })
    expect(screen.queryByText('Triage the inbox')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('ScheduledView — no runs', () => {
  it('says there are none and offers a new scheduled run on a repeat', async () => {
    const user = userEvent.setup()
    schedules.list.mockResolvedValue({ data: [] })
    await shown()
    expect(screen.getByRole('heading', { name: 'No scheduled runs' })).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'New scheduled run' }))
    expect(useStartWorkStore.getState()).toMatchObject({ open: true, repeat: true, editing: null })
  })
})

/** Run s1 opened session run-1, which is open in `agentState`. */
const live = (agentState: 'working' | 'awaiting-input' | 'idle') => {
  useScheduledRunSessions.getState().record('s1', 'run-1')
  useSessionStore.setState({
    sessions: new Map([['run-1', terminalSessionOf({ id: 'run-1', projectId: 'p', agentState })]]),
  })
}

describe('ScheduledView — a run that is going', () => {
  it('says Running while its agent works, and View opens its session', async () => {
    const user = userEvent.setup()
    live('working')
    await shown()
    const row = rowOf('Triage the inbox')
    expect(within(row).getByText('Running')).toBeTruthy()
    await user.click(within(row).getByRole('button', { name: 'View' }))
    expect(revealSession).toHaveBeenCalledWith('run-1')
    // View is not a press on the row, which edits the run.
    expect(useStartWorkStore.getState().open).toBe(false)
  })

  it('says Needs you while it waits on the person', async () => {
    live('awaiting-input')
    await shown()
    expect(within(rowOf('Triage the inbox')).getByText('Needs you')).toBeTruthy()
  })
})

describe('ScheduledView — a run that has finished', () => {
  it('keeps View, with no state, once the run finished and its tab is still open', async () => {
    live('idle')
    await shown()
    const row = rowOf('Triage the inbox')
    expect(within(row).queryByText('Running')).toBeNull()
    expect(within(row).getByRole('button', { name: 'View' })).toBeTruthy()
  })

  it('shows no View for a run whose tab is closed', async () => {
    useScheduledRunSessions.getState().record('s1', 'gone')
    useSessionStore.setState({ sessions: new Map() })
    await shown()
    expect(within(rowOf('Triage the inbox')).queryByRole('button', { name: 'View' })).toBeNull()
  })
})

describe('ScheduledView — dragging a run to an agent tab', () => {
  it('carries the session of a run that is open, without editing the run', async () => {
    live('working')
    await shown()
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' }
    fireEvent.dragStart(within(rowOf('Triage the inbox')).getByText('Running'), { dataTransfer })
    expect(dataTransfer.setData).toHaveBeenCalledWith(SESSION_DRAG_TYPE, 'run-1')
    expect(dataTransfer.effectAllowed).toBe('copy')
    expect(useStartWorkStore.getState().open).toBe(false)
  })

  it('offers nothing to drag for a run with no open session', async () => {
    await shown()
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' }
    fireEvent.dragStart(rowOf('Triage the inbox'), { dataTransfer })
    expect(dataTransfer.setData).not.toHaveBeenCalledWith(SESSION_DRAG_TYPE, expect.anything())
  })
})

describe('ScheduledView — the headline', () => {
  afterEach(() => vi.useRealTimers())

  it('says when the next run starts, in minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-06T08:48:00'))
    await shown()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Next run in 12 minutes.')
  })

  it('says no run is due when every run is paused', async () => {
    schedules.list.mockResolvedValue({ data: [summarise] })
    await shown()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('No run is due.')
  })
})

describe('ScheduledView — the next 24 hours', () => {
  afterEach(() => vi.useRealTimers())

  it('marks each run due within 24 hours, and none that is paused or later', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-06T08:48:00'))
    const once = { ...triage, kind: 'once' as const, repeat: null, date: '2026-11-06' }
    schedules.list.mockResolvedValue({
      data: [
        triage,
        summarise,
        { ...once, id: 's3', prompt: 'Review the release', time: '20:00' },
        { ...once, id: 's4', prompt: 'Tag the release', date: '2026-11-08' },
      ],
    })
    await shown()
    const strip = screen.getByRole('list', { name: 'The next 24 hours' })
    const marks = within(strip)
      .getAllByRole('listitem')
      .map((mark) => mark.getAttribute('aria-label'))
    expect(marks).toEqual([
      'Fri 6 Nov 09:00, Triage the inbox',
      'Fri 6 Nov 20:00, Review the release',
    ])
  })
})
