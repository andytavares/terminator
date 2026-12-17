import React from 'react'
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TaskList } from '../../../../../src/components/home/TaskList'
import { OpenThreadDrawer } from '../../../../../src/components/home/OpenThreadDrawer'
import { useDeskSelection } from '../../../../../src/components/home/desk-selection'
import { useParkedThreads } from '../../../../../src/components/home/parked-threads'
import { useAddToTaskStore } from '../../../../../src/components/tasks/add-to-task'
import { ToastContainer } from '../../../../../src/components/ToastContainer'
import { useExtensionRegistry } from '../../../../../src/extensions/registry'
import { useWorkMarks } from '../../../../../src/home/work-marks'
import { useChangeStatsStore } from '../../../../../src/stores/change-stats.store'
import { useHomeFeedStore } from '../../../../../src/stores/home-feed.store'
import { useTaskStore } from '../../../../../src/stores/task.store'
import { useToastStore } from '../../../../../src/stores/toast.store'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import { FACETS, FACTS, REPO_ROOT, seedDesk, ticket } from '../../home/desk-world'
import { facet, task } from '../../home/fixtures'
import { fact } from '../../sidebar/fixtures/facts'
import type { MergedHomeFeed } from '../../../../../../core-shared/src/schemas/home-feed.schema'

const spies = vi.hoisted(() => ({
  open: vi.fn(),
  saveDescription: vi.fn(),
  closeSession: vi.fn(),
  facts: [] as unknown[],
}))
vi.mock('../../../../../src/components/session/useSessionFacts', () => ({
  useSessionFacts: () => spies.facts,
}))
vi.mock('../../../../../src/components/session/session-actions', () => ({
  SESSION_ACTIONS: {
    onOpen: spies.open,
    onResume: vi.fn(),
    onSaveDescription: spies.saveDescription,
    onCloseSession: spies.closeSession,
  },
}))
vi.mock('../../../../../src/components/session/SessionLinkDialog', () => ({
  SessionLinkDialog: () => <div role="dialog" aria-label="Link a ticket" />,
}))
const deskFilter = vi.hoisted(() => ({ text: '', taskState: null as string | null }))
vi.mock('../../../../../src/components/home/desk-filter', () => ({
  useDeskFilter: () => deskFilter,
}))

const extensionCommands = { hasCommand: vi.fn(async () => true), executeCommand: vi.fn() }
const SHOW_ORDER = [
  'terminator.foundry.command.show-order',
  { projectId: null, sessionId: null, repoRoot: null },
  { orderId: 'WO-1' },
] as const

/** What git-integration publishes for a failing pull request: an ask carrying Send to agent. */
const sendToAgentAsk: MergedHomeFeed['asks'][number] = {
  id: 'fix:o/r#275',
  kind: 'fix',
  title: 'Check failed',
  detail: '',
  facts: [],
  workKey: { repoRoot: REPO_ROOT, branch: 'tav-20' },
  since: new Date().toISOString(),
  actions: [{ id: 'send-to-agent', label: 'Send to agent' }],
  open: { command: 'x' },
  source: 'git-integration',
}

/** Foundry's order for TAV-20: its facet names the command that opens the order. */
function seedFoundryOrder(): void {
  useHomeFeedStore.setState({
    facets: [
      ...FACETS,
      facet({
        source: 'terminator.foundry',
        kind: 'order',
        workKey: { repoRoot: REPO_ROOT, branch: 'tav-20' },
        open: { command: 'show-order', args: { orderId: 'WO-1' } },
      }),
    ],
  })
  useExtensionRegistry.setState({
    workspaceTabs: new Map([
      ['terminator.foundry', { id: 'terminator.foundry', label: 'Foundry', component: () => null }],
    ]),
  })
}

const noChanges = () => vi.fn().mockResolvedValue({ added: 0, removed: 0, files: 0 })

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  deskFilter.text = ''
  deskFilter.taskState = null
  spies.facts = FACTS
  seedDesk()
  useDeskSelection.setState({
    selectedThreadKey: null,
    openThreadKey: null,
    groupBy: 'move',
    expandedGroupIds: ['quiet'],
  })
  useParkedThreads.setState({ keys: [] })
  useTaskStore.setState({ tasks: [] })
  useWorkMarks.setState({ settled: {}, pinned: {}, snoozed: {}, restored: {} })
  useChangeStatsStore.setState({ entries: new Map() })
  useExtensionRegistry.setState({ workspaceTabs: new Map() })
  useToastStore.setState({ toasts: [] })
  useAddToTaskStore.setState({ lane: null })
  installElectronApi({
    homeThreadSummary: { get: vi.fn().mockResolvedValue({ text: 'On it.', generatedAt: 'now' }) },
    agentUsage: { get: vi.fn().mockResolvedValue({ data: { sessions: [], totals: {} } }) },
    git: { changeStats: noChanges() },
    extension: extensionCommands,
  })
})

type User = ReturnType<typeof userEvent.setup>

const BUILDING = 'PR overview shows status before story'
const ASKING = 'Reproduce staging 429s before release'
const rowNamed = (title: string) => screen.getByRole('button', { name: title })
const rowShown = (title: string) => screen.queryByRole('button', { name: title }) !== null

const rightClickRow = async (user: User, title: string) => {
  await user.pointer({ keys: '[MouseRight]', target: rowNamed(title) })
}
const menuItemNames = () =>
  within(document.body)
    .getAllByRole('menuitem')
    .map((item) => item.textContent)
const menuItem = (name: string) => within(document.body).getByRole('menuitem', { name })
const chooseFromMenu = async (user: User, title: string, item: string) => {
  await rightClickRow(user, title)
  await user.click(menuItem(item))
}

describe('the task row menu — which items', () => {
  it('lists every action for a ticketed task that has sessions and its own worktree', async () => {
    const user = userEvent.setup()
    render(<TaskList />)
    await rightClickRow(user, BUILDING)
    expect(menuItemNames()).toEqual([
      'Open terminal',
      'Rename…',
      'Add to task…',
      'Archive',
      'Settle',
      'Close sessions',
      'Remove worktree…',
    ])
  })

  it('leaves out ticket-only and worktree actions for a scratch terminal', async () => {
    const user = userEvent.setup()
    render(<TaskList />)
    await rightClickRow(user, 'Scratch shell')
    expect(menuItemNames()).toEqual([
      'Open terminal',
      'Rename…',
      'Link ticket…',
      'Archive',
      'Settle',
      'Close sessions',
    ])
  })
})

describe('the task row menu — the ⋯ button', () => {
  it('opens the menu without opening the drawer', async () => {
    const user = userEvent.setup()
    render(<TaskList />)
    const row = rowNamed('Make all text in the app scale with settings')
    await user.click(within(row).getByRole('button', { name: 'Work actions' }))
    expect(menuItemNames()).toEqual(['Add to task…', 'Archive', 'Settle'])
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('the task row menu — Open terminal, Close sessions and Add to task', () => {
  it('Open terminal reveals the lead session', async () => {
    const user = userEvent.setup()
    render(<TaskList />)
    await chooseFromMenu(user, BUILDING, 'Open terminal')
    expect(spies.open).toHaveBeenCalledWith('building')
  })

  it('Close sessions closes each open session of the task', async () => {
    const user = userEvent.setup()
    render(<TaskList />)
    await chooseFromMenu(user, BUILDING, 'Close sessions')
    expect(spies.closeSession).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 'building' })
    )
  })

  it('Add to task opens the picker for the one branch the row is on', async () => {
    const user = userEvent.setup()
    render(<TaskList />)
    await chooseFromMenu(user, BUILDING, 'Add to task…')
    expect(useAddToTaskStore.getState().lane).toEqual({ repoRoot: REPO_ROOT, branch: 'tav-20' })
  })
})

const openRenameField = async (user: User, text: string, key: string) => {
  await chooseFromMenu(user, BUILDING, 'Rename…')
  const field = screen.getByDisplayValue(BUILDING)
  await user.clear(field)
  await user.type(field, `${text}{${key}}`)
}

describe('the task row menu — Rename', () => {
  it('Escape cancels without saving', async () => {
    const user = userEvent.setup()
    render(<TaskList />)
    await openRenameField(user, 'PR overview', 'Escape')
    expect(spies.saveDescription).not.toHaveBeenCalled()
    expect(rowShown(BUILDING)).toBe(true)
  })

  it('Enter saves the typed title as the lead session description', async () => {
    const user = userEvent.setup()
    render(<TaskList />)
    await openRenameField(user, 'PR overview', 'Enter')
    expect(spies.saveDescription).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 'building' }),
      'PR overview'
    )
  })
})

describe('the task row menu — Link ticket', () => {
  it('opens the link dialog for the scratch session', async () => {
    const user = userEvent.setup()
    render(<TaskList />)
    await chooseFromMenu(user, 'Scratch shell', 'Link ticket…')
    expect(screen.getByRole('dialog', { name: 'Link a ticket' })).toBeTruthy()
  })
})

describe('the task row menu — Open in app', () => {
  it('opens the order in the extension that owns the work', async () => {
    const user = userEvent.setup()
    seedFoundryOrder()
    render(<TaskList />)
    await chooseFromMenu(user, BUILDING, 'Open in Foundry')
    await waitFor(() =>
      expect(extensionCommands.executeCommand).toHaveBeenCalledWith(...SHOW_ORDER)
    )
  })

  it('is absent when no extension can open the work', async () => {
    const user = userEvent.setup()
    render(<TaskList />)
    await rightClickRow(user, BUILDING)
    expect(within(document.body).queryByRole('menuitem', { name: /^Open in / })).toBeNull()
  })
})

describe('the task row menu — Archive', () => {
  it('takes work with no stored task out of the list', async () => {
    const user = userEvent.setup()
    render(<TaskList />)
    await chooseFromMenu(user, ASKING, 'Archive')
    expect(useParkedThreads.getState().keys).toEqual(['linear:TAV-31'])
    expect(rowShown(ASKING)).toBe(false)
  })

  it('asks main to archive a stored task and keeps the archived task', async () => {
    const user = userEvent.setup()
    const stored = task({
      title: 'Rate limits',
      lanes: [{ repoRoot: REPO_ROOT, branch: 'tav-31' }],
    })
    const archivedAt = '2026-11-07T09:00:00.000Z'
    const archive = vi.fn(async () => ({ data: { ...stored, archivedAt } }))
    installElectronApi({ tasks: { archive }, git: { changeStats: noChanges() } })
    useTaskStore.setState({ tasks: [stored] })
    render(<TaskList />)
    await chooseFromMenu(user, 'Rate limits', 'Archive')
    expect(archive).toHaveBeenCalledWith({ id: stored.id, archived: true })
    await waitFor(() => expect(useTaskStore.getState().tasks[0].archivedAt).toBe(archivedAt))
    expect(useParkedThreads.getState().keys).toEqual([])
  })
})

describe('the task row menu — Settle', () => {
  it('hides the row and records the settle mark', async () => {
    const user = userEvent.setup()
    render(<TaskList />)
    await chooseFromMenu(user, ASKING, 'Settle')
    expect(rowShown(ASKING)).toBe(false)
    expect(useWorkMarks.getState().settled['linear:TAV-31']).toBeDefined()
  })
})

describe('the task row menu — Settle, afterwards', () => {
  it('stays hidden when its activity moves on, and Undo on the toast brings it back', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <>
        <TaskList />
        <ToastContainer />
      </>
    )
    await chooseFromMenu(user, ASKING, 'Settle')
    expect(rowShown(ASKING)).toBe(false)
    expect(screen.getByRole('status').textContent).toContain(`Settled "${ASKING}"`)
    spies.facts = FACTS.map((f: { sessionId: string }) =>
      f.sessionId === 'asking' ? { ...f, lastActivityAt: Date.now() + 60_000 } : f
    )
    rerender(
      <>
        <TaskList />
        <ToastContainer />
      </>
    )
    expect(rowShown(ASKING)).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(rowShown(ASKING)).toBe(true)
  })
})

describe('the task row menu — Settle keeps sessions', () => {
  it('deletes no session record; the retention setting handles ended ones', async () => {
    const user = userEvent.setup()
    const forget = vi.fn().mockResolvedValue({ data: true })
    installElectronApi({ git: { changeStats: noChanges() }, sessionRecords: { forget } })
    spies.facts = [
      ...FACTS,
      fact({
        sessionId: 'ended-31',
        isClosed: true,
        state: 'exited',
        projectId: null,
        branch: 'tav-31',
        workItem: ticket('TAV-31'),
        snapshot: { ...fact().snapshot, projectId: 'p31' },
      }),
    ]
    render(<TaskList />)
    await chooseFromMenu(user, ASKING, 'Settle')
    expect(rowShown(ASKING)).toBe(false)
    expect(forget).not.toHaveBeenCalled()
  })
})

const openRemoveWorktreeDialog = async (user: User) => {
  await chooseFromMenu(user, BUILDING, 'Remove worktree…')
  return screen.findByRole('dialog', { name: `Remove worktree for "${BUILDING}"?` })
}

describe('the task row menu — Remove worktree', () => {
  it('deletes nothing on Cancel, and deletes the lead project on Remove', async () => {
    const user = userEvent.setup()
    const deleteProject: Mock = vi.fn(async () => ({ success: true }))
    installElectronApi({ project: { delete: deleteProject }, git: { changeStats: noChanges() } })
    render(<TaskList />)
    const dialog = await openRemoveWorktreeDialog(user)
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(deleteProject).not.toHaveBeenCalled()
    await openRemoveWorktreeDialog(user)
    await user.click(await screen.findByRole('button', { name: 'Remove' }))
    expect(deleteProject).toHaveBeenCalledWith('p20')
  })

  it('says the removal also closes the terminals open in the worktree', async () => {
    const user = userEvent.setup()
    render(<TaskList />)
    const dialog = await openRemoveWorktreeDialog(user)
    expect(within(dialog).getByText(/This also closes \d+ open terminals?\./)).toBeTruthy()
  })
})

describe('the task drawer — Send to agent', () => {
  const openBuildingDrawer = async (user: User) => {
    render(
      <>
        <TaskList />
        <OpenThreadDrawer />
      </>
    )
    await user.click(rowNamed(BUILDING))
    return screen.findByRole('region', { name: BUILDING })
  }

  it('sends a failed check to an agent through the extension that published it', async () => {
    const user = userEvent.setup()
    const runAction = vi.fn().mockResolvedValue(true)
    useHomeFeedStore.setState({ runAction, asks: [sendToAgentAsk] })
    const drawer = await openBuildingDrawer(user)
    await user.click(within(drawer).getByRole('button', { name: 'Send to agent' }))
    await waitFor(() =>
      expect(runAction).toHaveBeenCalledWith('git-integration', 'fix:o/r#275', 'send-to-agent')
    )
  })

  it('offers no Send to agent when no extension published one', async () => {
    const user = userEvent.setup()
    const drawer = await openBuildingDrawer(user)
    expect(within(drawer).queryByRole('button', { name: 'Send to agent' })).toBeNull()
  })
})
