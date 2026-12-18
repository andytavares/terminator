import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { InboxList } from '../../../../../src/components/sidebar/InboxSidebar'
import { useWorkMarks } from '../../../../../src/home/work-marks'
import { useExtensionRegistry } from '../../../../../src/extensions/registry'
import { useDraggedThread } from '../../../../../src/components/home/thread-drag'
import { SESSION_DRAG_TYPE } from '../../../../../src/components/agent/session-drag'
import { useInboxFilter } from '../../../../../src/components/sidebar/inbox'
import { useToastStore } from '../../../../../src/stores/toast.store'
import { useSessionStore } from '../../../../../src/stores/session.store'
import { useWorkspaceStore } from '../../../../../src/stores/workspace.store'
import { untilLabel } from '../../../../../src/components/home/desk-actions'
import { terminalSessionOf } from '../../../../../../test-support/src/renderer-stores'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import { eventually } from '../../../../../../test-support/src/eventually'
import type { WorkThread } from '../../../../../src/home/work-threads'
import type { TaskState } from '../../../../../src/home/task-state'
import { coreAsksFrom, type DeskAsk } from '../../../../../src/home/core-asks'
import { fact } from '../../sidebar/fixtures/facts'
import { task } from '../../home/fixtures'
import { useAsksOnHome } from '../../../../../src/components/home/asks-on-home'

const revealSession = vi.hoisted(() => vi.fn())
vi.mock('../../../../../src/terminal/navigate-to-session', () => ({ revealSession }))
vi.mock('../../../../../src/usage/record', () => ({ recordUse: vi.fn() }))
const resumeSession = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../../../../../src/terminal/start-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  resumeSession,
}))
const attachSessions = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../../../../../src/stores/attached-context.store', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  attachSessions,
}))

const startChat = vi.hoisted(() => vi.fn())
vi.mock('../../../../../src/terminal/chat', () => ({ startChat }))

const runAskAction = vi.hoisted(() => vi.fn(async () => {}))
const openAsk = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../../../../../src/components/home/desk-actions', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runAskAction,
  openAsk,
}))

const HOUR_MS = 60 * 60 * 1000
const NOW = 1_000 * HOUR_MS

interface Fixture {
  state?: TaskState
  lastActivity?: number
  startedAt?: number
  repoRoot?: string
  repoName?: string
  sessions?: Array<Record<string, unknown> & { sessionId: string; lastActivityAt: number }>
  nowLine?: string
  opensIn?: WorkThread['opensIn']
  title?: string
  laneSessionIds?: string[][]
  ticketKey?: string
  links?: WorkThread['links']
  /** The stored task the card stands for; null for work that is only a branch or a terminal. */
  taskId?: string
  /** Replaces the lanes: one entry per lane, in order. */
  lanes?: Array<{
    repoName: string
    state?: TaskState
    sessionIds: string[]
    repoColor?: string
  }>
}

/** One lane per entry of `laneSessionIds`, each in the fixture's repo. */
function lanesOf(key: string, fixture: Fixture): WorkThread['lanes'] {
  if (fixture.lanes) {
    return fixture.lanes.map((lane) => ({
      repoRoot: `/repos/${lane.repoName}`,
      repoColor: null,
      branch: `${lane.repoName}-branch`,
      state: lane.state ?? 'running',
      ...lane,
    })) as WorkThread['lanes']
  }
  const { repoRoot = '/repos/api', repoName = 'api', laneSessionIds = [[]] } = fixture
  const lane = { repoRoot, repoName, branch: `${key}-branch`, repoColor: null }
  return laneSessionIds.map((sessionIds) => ({ ...lane, sessionIds })) as WorkThread['lanes']
}

/** The card's stored task, not yet done; none for work that is only a branch or a terminal. */
const storedTaskOf = (fixture: Fixture) => ({ taskId: fixture.taskId ?? null, doneAt: null })

function threadOf(key: string, fixture: Fixture = {}): WorkThread {
  const { sessions = [], title = `Work ${key}`, state = 'running' } = fixture
  return {
    ...storedTaskOf(fixture),
    key,
    title,
    state,
    inboxState: state,
    inferred: false,
    lastActivity: fixture.lastActivity ?? NOW,
    startedAt: fixture.startedAt ?? 0,
    focus: false,
    archived: false,
    nowLine: fixture.nowLine ?? '',
    lanes: lanesOf(key, fixture),
    sessions: sessions.map((s) => ({ isClosed: false, ...s })),
    opensIn: fixture.opensIn ?? null,
    ticketKey: fixture.ticketKey,
    links: fixture.links ?? [],
    facets: [],
  } as unknown as WorkThread
}

const repos = [
  { id: 'ws-api', root: '/repos/api', name: 'api', color: '#111111' },
  { id: 'ws-web', root: '/repos/web', name: 'web', color: '#222222' },
]

const onSelectWorkspaceTab = vi.fn()

const renderInbox = (threads: WorkThread[], now = NOW, asks: DeskAsk[] = []) =>
  render(
    <InboxList
      threads={threads}
      asks={asks}
      now={now}
      repos={repos}
      openDialog={vi.fn()}
      onSelectWorkspaceTab={onSelectWorkspaceTab}
    />
  )

/** The card titles above the settled section, top to bottom. */
const cardTitles = () =>
  within(screen.getByRole('list', { name: 'Inbox' }))
    .queryAllByRole('listitem')
    .map((card) => card.getAttribute('aria-label'))

const settledTitles = () =>
  within(screen.getByRole('list', { name: 'Settled' }))
    .queryAllByRole('listitem')
    .map((card) => card.getAttribute('aria-label'))

/** A core ask about the session, as `coreAsksFrom` builds it for an answer. */
function askOf(sessionId: string, fixture: Partial<DeskAsk> & { picks?: string[] } = {}): DeskAsk {
  const { picks = [], ...rest } = fixture
  const choices = picks.map((label, index) => ({ number: index + 1, label }))
  return {
    id: `core:answer:${sessionId}`,
    source: 'core',
    kind: 'answer',
    title: 'Needs you',
    detail: 'Run the migration on staging first?',
    facts: [],
    workKey: null,
    since: new Date(NOW - 4 * 60_000).toISOString(),
    open: { command: 'core:reveal-session', args: { sessionId } },
    sessionId,
    actions: choices.map((c) => ({ id: `choice-${c.number}`, label: c.label })),
    ...(choices.length > 0 ? { choices } : {}),
    ...rest,
  } as DeskAsk
}

const askingSession = { sessionId: 's1', name: 'Terminal 1', lastActivityAt: 1 }

const cardFor = (title: string) => screen.getByRole('listitem', { name: title })

const FOUNDRY = {
  source: 'terminator.foundry',
  command: 'show-order',
  args: { orderId: 'WO-1' },
}
const executeCommand = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  installElectronApi({ extension: { hasCommand: vi.fn(async () => true), executeCommand } })
  useExtensionRegistry.setState({
    ...useExtensionRegistry.getInitialState(),
    workspaceTabs: new Map([
      ['terminator.foundry', { id: 'terminator.foundry', label: 'Foundry', component: () => null }],
    ]),
  })
  localStorage.clear()
  useWorkMarks.setState({ settled: {}, pinned: {}, snoozed: {}, restored: {} })
  useInboxFilter.setState({ filter: { text: '', repoRoot: null } })
  useDraggedThread.setState({ thread: null })
  useToastStore.setState({ toasts: [] })
  useSessionStore.setState(useSessionStore.getInitialState())
  useWorkspaceStore.setState({ activeProjectId: null })
})

describe('InboxList — order', () => {
  it('shows Needs you, Working, then Quiet with pinned first, and a collapsed settled section', async () => {
    const user = userEvent.setup()
    useWorkMarks.setState({ pinned: { pinned: 1 }, settled: { done: 1 } })
    renderInbox([
      threadOf('running', { startedAt: 3 }),
      threadOf('pinned', { startedAt: 1 }),
      threadOf('waiting', { state: 'waiting', startedAt: 4 }),
      threadOf('asking', { state: 'needs-you', nowLine: 'Needs you: Run the migration?' }),
      threadOf('done'),
    ])
    expect(cardTitles()).toEqual(['Work asking', 'Work running', 'Work pinned', 'Work waiting'])
    const toggle = screen.getByRole('button', { name: '1 settled' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('Work done')).toBeNull()
    await user.click(toggle)
    expect(settledTitles()).toEqual(['Work done'])
  })
})

describe('InboxList — section headings', () => {
  it('puts a heading with its count over each section, and none over an empty one', () => {
    renderInbox([
      threadOf('a', { state: 'needs-you' }),
      threadOf('b', { state: 'needs-you' }),
      threadOf('c', { state: 'running' }),
      threadOf('d', { state: 'waiting' }),
    ])
    const headings = screen.getAllByRole('heading').map((heading) => heading.textContent)
    expect(headings).toEqual(['Needs you 2', 'Working 1', 'Quiet 1'])
  })

  it('pins a card to the top of Other work', async () => {
    const user = userEvent.setup()
    renderInbox([
      threadOf('newer', { state: 'waiting', startedAt: 2 }),
      threadOf('older', { state: 'waiting', startedAt: 1 }),
    ])
    await user.click(within(cardFor('Work older')).getByRole('button', { name: 'Pin' }))
    expect(cardTitles()).toEqual(['Work older', 'Work newer'])
    expect(within(cardFor('Work older')).getByRole('button', { name: 'Unpin' })).toBeTruthy()
  })
})

describe('InboxList — the count line', () => {
  it('counts each state under the toolbar and leaves out a zero', () => {
    renderInbox([
      threadOf('a', { state: 'needs-you' }),
      threadOf('b', { state: 'needs-you' }),
      threadOf('c'),
    ])
    expect(screen.getByText('2 needs you · 1 running')).toBeTruthy()
    expect(screen.queryByText(/\d waiting/)).toBeNull()
  })

  it('is plain text, not buttons', () => {
    renderInbox([threadOf('a', { state: 'waiting' })])
    expect(screen.getByText('1 waiting')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /waiting/ })).toBeNull()
  })
})

describe('InboxList — settling', () => {
  it('settles a card into the settled section', async () => {
    const user = userEvent.setup()
    renderInbox([threadOf('a', { startedAt: 2 }), threadOf('b', { startedAt: 1 })])
    await user.click(within(cardFor('Work a')).getByRole('button', { name: 'Settle' }))
    expect(cardTitles()).toEqual(['Work b'])
    expect(screen.getByRole('button', { name: '1 settled' })).toBeTruthy()
  })
})

const opened = [
  'terminator.foundry.command.show-order',
  { projectId: null, sessionId: null, repoRoot: null },
  { orderId: 'WO-1' },
]

describe('InboxList — open in the extension', () => {
  it('opens the work in the extension that owns it', async () => {
    const user = userEvent.setup()
    renderInbox([threadOf('a', { opensIn: FOUNDRY })])
    await user.click(within(cardFor('Work a')).getByRole('button', { name: 'Open in Foundry' }))
    await eventually(() => expect(executeCommand).toHaveBeenCalledWith(...opened))
  })

  it('offers nothing when no extension can open the work', () => {
    renderInbox([threadOf('a')])
    expect(within(cardFor('Work a')).queryByRole('button', { name: /^Open in / })).toBeNull()
  })

  it('says "Open in app" when the extension has no tab to name it', () => {
    useExtensionRegistry.setState({ workspaceTabs: new Map() })
    renderInbox([threadOf('a', { opensIn: FOUNDRY })])
    expect(within(cardFor('Work a')).getByRole('button', { name: 'Open in app' })).toBeTruthy()
  })
})

describe('InboxList — opening a card', () => {
  it('opens the extension view, not the drawer, from a card with no terminal', async () => {
    const user = userEvent.setup()
    renderInbox([threadOf('a', { opensIn: FOUNDRY })])
    await user.click(within(cardFor('Work a')).getByText('Work a'))
    await eventually(() => expect(executeCommand).toHaveBeenCalledWith(...opened))
    expect(revealSession).not.toHaveBeenCalled()
  })

  it('reveals the terminal first when the card has one', async () => {
    const user = userEvent.setup()
    const sessions = [{ sessionId: 's1', lastActivityAt: 1 }]
    renderInbox([threadOf('a', { opensIn: FOUNDRY, sessions })])
    await user.click(within(cardFor('Work a')).getByText('Work a'))
    expect(revealSession).toHaveBeenCalledWith('s1')
    expect(executeCommand).not.toHaveBeenCalled()
  })
})

describe('InboxList — the work on screen', () => {
  it('marks the card whose terminal the main area shows, and only that card', () => {
    showAgentTab('Fix login')
    renderInbox([
      threadOf('a', { sessions: [{ sessionId: 'agent-1', lastActivityAt: 1 }] }),
      threadOf('b', { sessions: [{ sessionId: 'other', lastActivityAt: 1 }] }),
    ])
    expect(cardFor('Work a').getAttribute('aria-current')).toBe('true')
    expect(cardFor('Work b').hasAttribute('aria-current')).toBe(false)
  })

  it('marks no card while Home covers the main area', () => {
    showAgentTab('Fix login')
    useExtensionRegistry.setState({ activeGlobalTabId: 'core.home' })
    renderInbox([threadOf('a', { sessions: [{ sessionId: 'agent-1', lastActivityAt: 1 }] })])
    expect(cardFor('Work a').hasAttribute('aria-current')).toBe(false)
  })
})

/** A stopped session whose conversation `planResume` accepts. */
const resumableSession = (sessionId: string, name: string, lastActivityAt: number) => ({
  sessionId,
  name,
  lastActivityAt,
  isClosed: true,
  state: 'exited',
  resumable: true,
  agent: { transport: 'acp', agentId: 'claude', sessionId: 'conv-1', cwd: '/repos/api' },
  snapshot: { projectId: 'p1' },
})

describe('InboxList — the terminal line says where a click goes', () => {
  it('names the newest open terminal and counts the others', () => {
    const sessions = [
      { sessionId: 's1', name: 'Terminal 1', lastActivityAt: 3 },
      { sessionId: 's2', name: 'Terminal 2', lastActivityAt: 2 },
      { sessionId: 's3', name: 'Terminal 3', lastActivityAt: 1 },
    ]
    renderInbox([threadOf('a', { sessions })])
    expect(within(cardFor('Work a')).getByText('api · a-branch · Terminal 1 +2')).toBeTruthy()
    expect(openButtonOf('Work a').getAttribute('title')).toBe('Work a. Opens Terminal 1.')
  })

  it('offers to resume the stopped session when none is open, and a click resumes it', async () => {
    const user = userEvent.setup()
    const sessions = [resumableSession('s1', 'Terminal 1', 1)]
    renderInbox([threadOf('a', { sessions })])
    expect(within(cardFor('Work a')).getByText('api · a-branch · Resume Terminal 1')).toBeTruthy()
    expect(openButtonOf('Work a').getAttribute('title')).toBe('Work a. Resumes Terminal 1.')
    await user.click(within(cardFor('Work a')).getByText('Work a'))
    expect(resumeSession).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 's1' }))
    expect(revealSession).not.toHaveBeenCalled()
  })
})

describe('InboxList — the second line of a compact row', () => {
  it('starts with the lane, then the terminal, then the now line', () => {
    const sessions = [{ sessionId: 's1', name: 'Terminal 1', lastActivityAt: 1 }]
    renderInbox([threadOf('a', { sessions, nowLine: 'Running tests' })])
    const open = openButtonOf('Work a')
    expect(within(open).getByText('api · a-branch · Terminal 1 · Running tests')).toBeTruthy()
    expect(open.getAttribute('title')).toBe('Work a. Opens Terminal 1.')
  })

  it('shows the terminal line when there is no now line', () => {
    renderInbox([threadOf('a')])
    expect(within(openButtonOf('Work a')).getByText('api · a-branch · No terminal')).toBeTruthy()
  })
})

describe('InboxList — a compact State row', () => {
  it('shows the state glyph, then a meta line led by the repo colour swatch', () => {
    const lanes = [{ repoName: 'web', repoColor: '#3fe0a5', sessionIds: [] }]
    renderInbox([threadOf('a', { lanes, nowLine: 'npm ci' })])
    const open = openButtonOf('Work a')
    expect(within(open).getByRole('img', { name: 'Running' })).toBeTruthy()
    const meta = within(open).getByText('web · web-branch · No terminal · npm ci')
    // eslint-disable-next-line testing-library/no-node-access -- the swatch is decorative and hidden, so no query reaches it
    const swatch = meta.querySelector<HTMLElement>('.inbox-card__swatch')
    expect(swatch?.style.background).toBe('rgb(63, 224, 165)')
  })
})

describe('InboxList — the terminal line on a card with no terminal', () => {
  it('says No terminal, and that the click opens details on Home', () => {
    renderInbox([threadOf('a')])
    expect(within(cardFor('Work a')).getByText('api · a-branch · No terminal')).toBeTruthy()
    expect(openButtonOf('Work a').getAttribute('title')).toBe('Work a. Opens details on Home.')
  })

  it('says the click opens the extension view when the card has no terminal', () => {
    renderInbox([threadOf('a', { opensIn: FOUNDRY })])
    expect(within(cardFor('Work a')).getByText('api · a-branch · No terminal')).toBeTruthy()
    expect(openButtonOf('Work a').getAttribute('title')).toBe('Work a. Opens in Foundry.')
  })
})

const dataTransfer = () => ({ setData: vi.fn(), effectAllowed: '', dropEffect: '' })
const openButtonOf = (title: string) =>
  within(cardFor(title)).getByRole('button', {
    name: (name) => name.includes(title) && name !== 'Work actions',
  })
/** An ask card's open button, named by its question and its "… · Needs you · age" line. */
const askOpenButtonOf = (title: string) =>
  within(cardFor(title)).getByRole('button', { name: /Needs you · / })

describe('InboxList — dragging a card to an agent tab', () => {
  it('carries every session of every lane, and fades the card while held', () => {
    renderInbox([threadOf('a', { laneSessionIds: [['s1', 's2'], ['s3']] })])
    const transfer = dataTransfer()
    fireEvent.dragStart(openButtonOf('Work a'), { dataTransfer: transfer })
    expect(transfer.setData).toHaveBeenCalledWith(SESSION_DRAG_TYPE, 's1\ns2\ns3')
    expect(transfer.effectAllowed).toBe('copyMove')
    expect(cardFor('Work a').className).toContain('inbox-card--dragging')
    fireEvent.dragEnd(openButtonOf('Work a'))
    expect(useDraggedThread.getState().thread).toBeNull()
    expect(cardFor('Work a').className).not.toContain('inbox-card--dragging')
  })

  it('lifts a card with no session, carrying its title, ticket and links as text', () => {
    const links = [{ label: 'Pull request', url: 'https://github.com/acme/api/pull/12' }]
    renderInbox([threadOf('a', { ticketKey: 'API-12', links })])
    expect(openButtonOf('Work a').getAttribute('draggable')).toBe('true')
    const transfer = dataTransfer()
    fireEvent.dragStart(openButtonOf('Work a'), { dataTransfer: transfer })
    expect(transfer.setData).toHaveBeenCalledWith(
      'text/plain',
      'Work a · API-12\nPull request: https://github.com/acme/api/pull/12'
    )
    expect(transfer.setData).not.toHaveBeenCalledWith(SESSION_DRAG_TYPE, expect.anything())
  })
})

describe('InboxList — Settle offers Undo', () => {
  it('settles the card and Undo in the toast brings it back', async () => {
    const user = userEvent.setup()
    renderInbox([threadOf('a')])
    await user.click(within(cardFor('Work a')).getByRole('button', { name: 'Settle' }))
    const [toast] = useToastStore.getState().toasts
    expect(toast.message).toBe('Settled "Work a"')
    expect(cardTitles()).toEqual([])
    toast.action!.onSelect()
    await eventually(() => expect(cardTitles()).toEqual(['Work a']))
  })
})

describe('InboxList — Restore on a settled card', () => {
  it('shows Restore in place of Settle, and brings the card back', async () => {
    const user = userEvent.setup()
    useWorkMarks.setState({ settled: { a: 1 } })
    renderInbox([threadOf('a')])
    await user.click(screen.getByRole('button', { name: '1 settled' }))
    const card = within(cardFor('Work a'))
    expect(card.queryByRole('button', { name: 'Settle' })).toBeNull()
    await user.click(card.getByRole('button', { name: 'Restore' }))
    expect(cardTitles()).toEqual(['Work a'])
  })

  it('brings back a card settled only by a quiet day', async () => {
    const user = userEvent.setup()
    renderInbox([threadOf('a', { lastActivity: NOW - 25 * HOUR_MS })])
    await user.click(screen.getByRole('button', { name: '1 settled' }))
    await user.click(within(cardFor('Work a')).getByRole('button', { name: 'Restore' }))
    expect(cardTitles()).toEqual(['Work a'])
  })
})

const taskUpdate = vi.fn(async () => ({ data: task({ id: 't1' }) }))
const taskArchive = vi.fn(async () => ({ data: task({ id: 't1' }) }))

/** A stored task quiet for a day, so its card sits in "1 settled". */
const openSettledTask = async (user: ReturnType<typeof userEvent.setup>) => {
  installElectronApi({ tasks: { update: taskUpdate, archive: taskArchive } })
  renderInbox([threadOf('a', { taskId: 't1', lastActivity: NOW - 25 * HOUR_MS })])
  await user.click(screen.getByRole('button', { name: '1 settled' }))
}
const chooseFromButton = async (user: ReturnType<typeof userEvent.setup>, item: string) => {
  await user.click(within(cardFor('Work a')).getByRole('button', { name: 'Work actions' }))
  await user.click(screen.getByRole('menuitem', { name: item }))
}

describe('InboxList — the work menu on a card', () => {
  it('Mark done in the ⋯ menu marks the stored task done', async () => {
    const user = userEvent.setup()
    await openSettledTask(user)
    await chooseFromButton(user, 'Mark done')
    expect(taskUpdate).toHaveBeenCalledWith({ id: 't1', done: true })
  })

  it('Archive in the ⋯ menu archives the stored task', async () => {
    const user = userEvent.setup()
    await openSettledTask(user)
    await chooseFromButton(user, 'Archive')
    expect(taskArchive).toHaveBeenCalledWith({ id: 't1', archived: true })
  })

  it('opens the same menu on a right click', async () => {
    const user = userEvent.setup()
    await openSettledTask(user)
    await user.pointer({ keys: '[MouseRight]', target: cardFor('Work a') })
    const names = screen.getAllByRole('menuitem').map((item) => item.textContent)
    expect(names).toEqual(['Rename…', 'Add to task…', 'Mark done', 'Archive', 'Settle'])
  })
})

describe('InboxList — renaming a card from its menu', () => {
  it('Rename turns the title into a field, and Enter saves the typed title', async () => {
    const user = userEvent.setup()
    await openSettledTask(user)
    await chooseFromButton(user, 'Rename…')
    const field = screen.getByRole('textbox', { name: 'Rename work' })
    await user.clear(field)
    await user.type(field, 'Login rework{Enter}')
    expect(taskUpdate).toHaveBeenCalledWith({ id: 't1', title: 'Login rework' })
    expect(screen.queryByRole('textbox', { name: 'Rename work' })).toBeNull()
  })
})

describe('InboxList — the rename field on a card', () => {
  it('a right click in the rename field leaves the work menu shut', async () => {
    const user = userEvent.setup()
    await openSettledTask(user)
    await chooseFromButton(user, 'Rename…')
    await user.pointer({
      keys: '[MouseRight]',
      target: screen.getByRole('textbox', { name: 'Rename work' }),
    })
    expect(screen.queryByRole('menuitem')).toBeNull()
  })

  it('Escape in the rename field keeps the old title and saves nothing', async () => {
    const user = userEvent.setup()
    await openSettledTask(user)
    await chooseFromButton(user, 'Rename…')
    await user.type(screen.getByRole('textbox', { name: 'Rename work' }), 'x{Escape}')
    expect(taskUpdate).not.toHaveBeenCalled()
    expect(settledTitles()).toEqual(['Work a'])
    expect(within(cardFor('Work a')).getByText('Work a')).toBeTruthy()
  })
})

describe('InboxList — finished tasks', () => {
  it('leaves out a task marked done, which Archived tasks on Home holds', () => {
    const done = { ...threadOf('done', { state: 'done' }), taskId: 't1' }
    renderInbox([threadOf('active'), done])
    expect(cardTitles()).toEqual(['Work active'])
    expect(screen.queryByRole('button', { name: /settled/ })).toBeNull()
  })
})

describe('InboxList — search reaches the settled section', () => {
  it('opens the settled section and counts its matches while searching', async () => {
    const user = userEvent.setup()
    useWorkMarks.setState({ settled: { login: 1, logout: 1 } })
    renderInbox([threadOf('login'), threadOf('logout'), threadOf('other')])
    await user.type(screen.getByRole('textbox', { name: 'Search' }), 'log')
    const toggle = screen.getByRole('button', { name: '2 settled matches' })
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(settledTitles()).toEqual(['Work login', 'Work logout'])
  })

  it('says no active work matches when only settled cards match', async () => {
    const user = userEvent.setup()
    useWorkMarks.setState({ settled: { login: 1 } })
    renderInbox([threadOf('login'), threadOf('other')])
    await user.type(screen.getByRole('textbox', { name: 'Search' }), 'login')
    expect(screen.getByText('No active work matches')).toBeTruthy()
    expect(screen.getByRole('button', { name: '1 settled match' })).toBeTruthy()
  })

  it('folds the settled section on a click while searching', async () => {
    const user = userEvent.setup()
    useWorkMarks.setState({ settled: { login: 1 } })
    renderInbox([threadOf('login'), threadOf('other')])
    await user.type(screen.getByRole('textbox', { name: 'Search' }), 'login')
    await user.click(screen.getByRole('button', { name: '1 settled match' }))
    expect(screen.queryByRole('list', { name: 'Settled' })).toBeNull()
  })
})

describe('InboxList — snoozing', () => {
  it('moves a snoozed card to the settled section and shows when it wakes', async () => {
    const user = userEvent.setup()
    renderInbox([threadOf('a'), threadOf('b')])
    await user.click(within(cardFor('Work a')).getByRole('button', { name: 'Snooze' }))
    await user.click(screen.getByRole('menuitem', { name: '1 hour' }))
    expect(cardTitles()).toEqual(['Work b'])
    await user.click(screen.getByRole('button', { name: '1 settled' }))
    expect(within(cardFor('Work a')).getByText(untilLabel(NOW + HOUR_MS))).toBeTruthy()
  })
})

describe('InboxList — asks the repo filter hides', () => {
  it('says how many asks another repo holds, and Show clears the filter', async () => {
    const user = userEvent.setup()
    useInboxFilter.setState({ filter: { text: '', repoRoot: '/repos/api' } })
    renderInbox([
      threadOf('a', { state: 'needs-you', repoRoot: '/repos/web', repoName: 'web' }),
      threadOf('b'),
    ])
    expect(screen.getByText('1 needs you in web')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Show' }))
    expect(cardTitles()).toEqual(['Work a', 'Work b'])
  })

  it('says "in other repos" when the hidden asks sit in more than one', () => {
    useInboxFilter.setState({ filter: { text: '', repoRoot: '/repos/api' } })
    renderInbox([
      threadOf('a', { state: 'needs-you', repoRoot: '/repos/web', repoName: 'web' }),
      threadOf('b', { state: 'needs-you', repoRoot: '/repos/docs', repoName: 'docs' }),
    ])
    expect(screen.getByText('2 needs you in other workspaces')).toBeTruthy()
  })

  it('leaves out an ask settled by hand in another repo, which Show would not bring to the cards', () => {
    useInboxFilter.setState({ filter: { text: '', repoRoot: '/repos/api' } })
    useWorkMarks.setState({ snoozed: { a: NOW + HOUR_MS } })
    renderInbox([
      threadOf('a', { state: 'needs-you', repoRoot: '/repos/web', repoName: 'web' }),
      threadOf('b'),
    ])
    expect(screen.queryByText(/needs you in/)).toBeNull()
  })
})

describe('InboxList — the filter outlives the Inbox', () => {
  it('shows the same search after the Inbox is closed and opened again', async () => {
    const user = userEvent.setup()
    const first = renderInbox([threadOf('login'), threadOf('other')])
    await user.type(screen.getByRole('textbox', { name: 'Search' }), 'login')
    first.unmount()
    renderInbox([threadOf('login'), threadOf('other')])
    expect(cardTitles()).toEqual(['Work login'])
  })
})

function showAgentTab(tabTitle: string): void {
  useSessionStore.setState({
    sessions: new Map([
      [
        'agent-1',
        terminalSessionOf({ id: 'agent-1', projectId: 'p1', tabTitle, surface: 'agent' }),
      ],
    ]),
    projectViews: new Map([
      ['p1', { activeSessionId: 'agent-1', order: ['agent-1'], terminalCounter: 1 }],
    ]),
  })
  useWorkspaceStore.setState({ activeProjectId: 'p1' })
}

describe('InboxList — attaching a card to the shown agent tab', () => {
  it("attaches the card's sessions to the agent tab on screen", async () => {
    const user = userEvent.setup()
    showAgentTab('Review')
    renderInbox([threadOf('a', { laneSessionIds: [['s1'], ['s2']] })])
    await user.click(within(cardFor('Work a')).getByRole('button', { name: 'Attach to Review' }))
    expect(attachSessions).toHaveBeenCalledWith('agent-1', ['s1', 's2'])
  })

  it('offers no Attach when the shown tab is a terminal', () => {
    showAgentTab('Review')
    useSessionStore.setState({
      sessions: new Map([['agent-1', terminalSessionOf({ id: 'agent-1', projectId: 'p1' })]]),
    })
    renderInbox([threadOf('a', { laneSessionIds: [['s1']] })])
    expect(within(cardFor('Work a')).queryByRole('button', { name: /^Attach to/ })).toBeNull()
  })

  it('offers no Attach on the card whose only session is the agent tab on screen', () => {
    showAgentTab('Review')
    renderInbox([threadOf('a', { laneSessionIds: [['agent-1']] })])
    expect(within(cardFor('Work a')).queryByRole('button', { name: /^Attach to/ })).toBeNull()
  })
})

describe('InboxList — the card names its work', () => {
  it('carries the full title as a tooltip, and drops the branch when it is the title', () => {
    renderInbox([threadOf('a', { title: 'a-branch' })])
    const open = openButtonOf('a-branch')
    expect(open.getAttribute('title')).toBe('a-branch. Opens details on Home.')
    expect(within(open).getByText('api · No terminal')).toBeTruthy()
    expect(within(open).queryByText(/a-branch · /)).toBeNull()
  })
})

describe('InboxList — the age and the actions each have their own space', () => {
  it('puts the actions after the age, not over it', () => {
    renderInbox([threadOf('a')])
    const age = within(cardFor('Work a')).getByText('now')
    const pin = within(cardFor('Work a')).getByRole('button', { name: 'Pin' })
    expect(age.compareDocumentPosition(pin) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // eslint-disable-next-line testing-library/no-node-access -- sharing one cell is the layout under test; the cell has no role
    expect(age.parentElement!.contains(pin)).toBe(true)
  })
})

function useTwoRepoTabs() {
  beforeEach(() => {
    useInboxFilter.setState({ filter: { text: '', repoRoot: null } })
    useExtensionRegistry.setState({
      workspaceTabs: new Map([
        ['terminator.git', { id: 'terminator.git', label: 'Git', component: () => null }],
        [
          'terminator.foundry',
          { id: 'terminator.foundry', label: 'Foundry', component: () => null },
        ],
      ]),
      activeWorkspaceTabId: null,
    })
  })
}

const openFilter = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: 'Filter' }))
  return screen.getByRole('menu', { name: 'Filter' })
}

describe('InboxList — the toolbar', () => {
  it('searches with the placeholder "Search work"', () => {
    renderInbox([threadOf('a')])
    expect(screen.getByPlaceholderText('Search work')).toBeTruthy()
  })

  it('starts a chat from the New chat button', async () => {
    const user = userEvent.setup()
    renderInbox([threadOf('a')])
    await user.click(screen.getByRole('button', { name: 'New chat' }))
    expect(startChat).toHaveBeenCalledOnce()
  })

  it('filters to one repo from the Filter menu, shows a chip, and the chip clears it', async () => {
    const user = userEvent.setup()
    renderInbox([threadOf('a'), threadOf('b', { repoRoot: '/repos/web', repoName: 'web' })])
    const menu = await openFilter(user)
    expect(within(menu).getByRole('menuitem', { name: /^All workspaces/ })).toBeTruthy()
    await user.click(within(menu).getByRole('menuitem', { name: 'web' }))
    expect(screen.queryByRole('menu', { name: 'Filter' })).toBeNull()
    expect(cardTitles()).toEqual(['Work b'])
    expect(screen.getByText('web')).toBeTruthy()
    const reopened = await openFilter(user)
    const picked = within(reopened).getByRole('menuitem', { name: /^web/ })
    expect(within(picked).getByRole('img', { name: 'Selected' })).toBeTruthy()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Clear workspace filter' }))
    expect(cardTitles()).toEqual(['Work a', 'Work b'])
  })
})

describe("InboxList — a repo's extension tabs open it", () => {
  useTwoRepoTabs()

  it('opens the filtered repo in the tab its menu item names', async () => {
    const user = userEvent.setup()
    useInboxFilter.setState({ filter: { text: '', repoRoot: '/repos/web' } })
    renderInbox([threadOf('a')])
    await user.click(within(await openFilter(user)).getByRole('menuitem', { name: 'Git: web' }))
    expect(onSelectWorkspaceTab).toHaveBeenCalledWith('ws-web', 'terminator.git')
    await user.click(within(await openFilter(user)).getByRole('menuitem', { name: 'Foundry: web' }))
    expect(onSelectWorkspaceTab).toHaveBeenLastCalledWith('ws-web', 'terminator.foundry')
  })

  it('asks which repo when the filter shows all repos, then opens that one', async () => {
    const user = userEvent.setup()
    renderInbox([threadOf('a')])
    await user.click(within(await openFilter(user)).getByRole('menuitem', { name: 'Git' }))
    expect(onSelectWorkspaceTab).not.toHaveBeenCalled()
    const menu = screen.getByRole('menu', { name: 'Open Git for' })
    await user.click(within(menu).getByRole('menuitem', { name: 'api' }))
    expect(onSelectWorkspaceTab).toHaveBeenCalledWith('ws-api', 'terminator.git')
    expect(screen.queryByRole('menu', { name: 'Open Git for' })).toBeNull()
  })
})

describe("InboxList — a repo's extension tabs show their state", () => {
  useTwoRepoTabs()

  it('leaves an open repo tab alone when the Filter menu opens', async () => {
    const user = userEvent.setup()
    useWorkspaceStore.setState({ activeWorkspaceId: 'ws-web' })
    useExtensionRegistry.setState({ activeWorkspaceTabId: 'terminator.git' })
    renderInbox([threadOf('a')])
    await openFilter(user)
    expect(onSelectWorkspaceTab).not.toHaveBeenCalled()
  })

  it('marks the tab open on the filtered repo', async () => {
    const user = userEvent.setup()
    useInboxFilter.setState({ filter: { text: '', repoRoot: '/repos/web' } })
    useWorkspaceStore.setState({ activeWorkspaceId: 'ws-web' })
    useExtensionRegistry.setState({ activeWorkspaceTabId: 'terminator.git' })
    renderInbox([threadOf('a')])
    const menu = await openFilter(user)
    const git = within(menu).getByRole('menuitem', { name: /^Git: web/ })
    expect(within(git).getByRole('img', { name: 'Open' })).toBeTruthy()
    const foundry = within(menu).getByRole('menuitem', { name: /^Foundry: web/ })
    expect(within(foundry).queryByRole('img', { name: 'Open' })).toBeNull()
  })

  it('lists no tab items when no extension adds a repo tab', async () => {
    const user = userEvent.setup()
    useExtensionRegistry.setState({ workspaceTabs: new Map() })
    renderInbox([threadOf('a')])
    expect(within(await openFilter(user)).queryByRole('menuitem', { name: /^Git/ })).toBeNull()
  })
})

describe('InboxList — keys', () => {
  it('draws no key-hint footer under the list', () => {
    renderInbox([threadOf('a')])
    expect(screen.queryByText(/1–9 answer/)).toBeNull()
  })

  it('settles the focused card with E, and Undo is offered', async () => {
    const user = userEvent.setup()
    renderInbox([threadOf('a'), threadOf('b')])
    openButtonOf('Work b').focus()
    await user.keyboard('e')
    expect(Object.keys(useWorkMarks.getState().settled)).toEqual(['b'])
    expect(useToastStore.getState().toasts[0].action?.label).toBe('Undo')
  })

  it('leaves an e typed into the search field alone', async () => {
    const user = userEvent.setup()
    renderInbox([threadOf('a')])
    await user.type(screen.getByRole('textbox', { name: 'Search' }), 'e')
    expect(useWorkMarks.getState().settled).toEqual({})
  })
})

const askingThread = (fixture: Fixture = {}) =>
  threadOf('a', {
    state: 'needs-you',
    sessions: [askingSession],
    laneSessionIds: [['s1']],
    title: 'Rate limits',
    ...fixture,
  })

describe('InboxList — an ask card', () => {
  const asking = askingThread

  it('shows the full question, then one line with the asking lane, Needs you and the wait', () => {
    renderInbox([asking()], NOW, [askOf('s1', { picks: ['Yes', 'No'] })])
    const card = within(cardFor('Rate limits'))
    expect(card.getByText('Run the migration on staging first?')).toBeTruthy()
    expect(card.getByText('api · a-branch · Needs you · 4 min')).toBeTruthy()
    expect(card.queryByText(/waiting/)).toBeNull()
  })

  it('leaves out the terminal name and the work item line', () => {
    renderInbox([asking()], NOW, [askOf('s1')])
    const card = within(cardFor('Rate limits'))
    expect(card.queryByText(/Terminal 1/)).toBeNull()
    expect(card.queryByText(/Rate limits/)).toBeNull()
  })

  it('falls back to the now line without "Needs you: " when no ask matches', () => {
    renderInbox([asking({ nowLine: 'Needs you: Which branch?' })])
    expect(within(cardFor('Rate limits')).getByText('Which branch?')).toBeTruthy()
  })

  it('draws a guessed ask with the dashed glyph, and no guess text', () => {
    const ask = askOf('s1', { inferred: true, askSignal: 'choice' })
    renderInbox([asking()], NOW, [ask])
    const card = within(cardFor('Rate limits'))
    expect(card.getByRole('img', { name: 'Needs you, inferred' })).toBeTruthy()
    expect(card.queryByText(/guessed/)).toBeNull()
  })
})

describe('InboxList — a finished turn', () => {
  const finishedAsk = {
    id: 'core:finished:s1:1',
    kind: 'finished',
    source: 'core',
    sessionId: 's1',
    workKey: null,
    title: 'Agent finished',
    detail: 'Last output: Done',
    since: new Date(NOW).toISOString(),
    actions: [],
    open: { command: 'core:reveal-session', args: { sessionId: 's1' } },
  } as unknown as DeskAsk

  it('keeps work whose agent only ended its turn out of Needs you', () => {
    const quiet = threadOf('a', {
      state: 'quiet',
      sessions: [askingSession],
      laneSessionIds: [['s1']],
    })
    renderInbox([quiet], NOW, [finishedAsk])
    expect(screen.queryByRole('heading', { name: /^Needs you/ })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Quiet 1' })).toBeTruthy()
  })
})

describe('InboxList — an ask card answers and opens', () => {
  const asking = askingThread

  it('answers a choice with its button, which names the number', async () => {
    const user = userEvent.setup()
    const ask = askOf('s1', { picks: ['Yes', 'No'] })
    renderInbox([asking()], NOW, [ask])
    await user.click(within(cardFor('Rate limits')).getByRole('button', { name: /No$/ }))
    expect(runAskAction).toHaveBeenCalledWith(ask, 'choice-2')
  })

  it('opens the asking session with Open', async () => {
    const user = userEvent.setup()
    const ask = askOf('s1', { picks: ['Yes'] })
    renderInbox([asking()], NOW, [ask])
    await user.click(within(cardFor('Rate limits')).getByRole('button', { name: 'Open' }))
    expect(openAsk).toHaveBeenCalledWith(ask)
  })
})

/** Home is the active tab, and lists these asks with their answers. */
function showHome(shown: string[] = ['core:answer:s1']): void {
  useExtensionRegistry.setState({ activeGlobalTabId: 'core.home' })
  useAsksOnHome.getState().show(shown)
}

describe('InboxList — ask cards while Home is shown', () => {
  const asking = askingThread
  afterEach(() => useAsksOnHome.getState().show([]))

  it('shows "Answer on Home" in place of the answer buttons, and keeps Open', () => {
    showHome()
    renderInbox([asking()], NOW, [askOf('s1', { picks: ['Yes', 'No'] })])
    const card = within(cardFor('Rate limits'))
    expect(card.getByText('Answer on Home')).toBeTruthy()
    expect(card.queryByRole('button', { name: /Yes$/ })).toBeNull()
    expect(card.getByRole('button', { name: 'Open' })).toBeTruthy()
  })

  it('keeps the answer buttons on Home when Home does not list that ask', () => {
    showHome([])
    renderInbox([asking()], NOW, [askOf('s1', { picks: ['Yes', 'No'] })])
    const card = within(cardFor('Rate limits'))
    expect(card.getByRole('button', { name: /Yes$/ })).toBeTruthy()
    expect(card.queryByText('Answer on Home')).toBeNull()
  })

  it('keeps the answer buttons away from Home', () => {
    useExtensionRegistry.setState({ activeGlobalTabId: 'terminator.git' })
    renderInbox([asking()], NOW, [askOf('s1', { picks: ['Yes', 'No'] })])
    const card = within(cardFor('Rate limits'))
    expect(card.getByRole('button', { name: /Yes$/ })).toBeTruthy()
    expect(card.queryByText('Answer on Home')).toBeNull()
  })
})

/** The asks `coreAsksFrom` builds for one asking session whose last activity was at `lastActivityAt`. */
const asksAsOfActivity = (lastActivityAt: number): DeskAsk[] =>
  coreAsksFrom(
    [
      fact({
        sessionId: 's1',
        state: 'awaiting-input',
        askedAt: NOW - 4 * 60_000,
        lastActivityAt,
        choicePrompt: {
          question: 'Run the migration?',
          options: [
            { number: 1, label: 'Yes' },
            { number: 2, label: 'No' },
          ],
        } as never,
      }),
    ],
    new Map()
  )

describe('InboxList — an ask card while Home is shown and the session stays busy', () => {
  afterEach(() => useAsksOnHome.getState().show([]))

  it('keeps "Answer on Home" when only the last activity moves, never drawing the choices', () => {
    const [listed] = asksAsOfActivity(NOW - 60_000)
    showHome([listed.id])
    const { rerender } = renderInbox([askingThread()], NOW, [listed])
    expect(within(cardFor('Rate limits')).getByText('Answer on Home')).toBeTruthy()

    rerender(
      <InboxList
        threads={[askingThread()]}
        asks={asksAsOfActivity(NOW - 1_000)}
        now={NOW}
        repos={repos}
        openDialog={vi.fn()}
        onSelectWorkspaceTab={onSelectWorkspaceTab}
      />
    )
    const card = within(cardFor('Rate limits'))
    expect(card.getByText('Answer on Home')).toBeTruthy()
    expect(card.queryByRole('button', { name: /Yes$/ })).toBeNull()
  })
})

describe('InboxList — number keys while Home is shown', () => {
  const asking = askingThread
  afterEach(() => useAsksOnHome.getState().show([]))

  it('does not answer with a number key on Home', async () => {
    const user = userEvent.setup()
    showHome()
    renderInbox([asking()], NOW, [askOf('s1', { picks: ['Yes', 'No'] })])
    askOpenButtonOf('Rate limits').focus()
    await user.keyboard('2')
    expect(runAskAction).not.toHaveBeenCalled()
  })
})

describe('InboxList — an extension ask card', () => {
  const asking = askingThread

  it('shows the primary action of an extension ask with no choices', async () => {
    const user = userEvent.setup()
    const ask = askOf('s1', {
      source: 'terminator.git',
      actions: [
        { id: 'reply', label: 'Reply' },
        { id: 'approve', label: 'Approve', primary: true },
      ],
    })
    renderInbox([asking()], NOW, [ask])
    const card = within(cardFor('Rate limits'))
    expect(card.queryByRole('button', { name: 'Reply' })).toBeNull()
    await user.click(card.getByRole('button', { name: 'Approve' }))
    expect(runAskAction).toHaveBeenCalledWith(ask, 'approve')
  })
})

describe('InboxList — an ask card with no choices to answer', () => {
  const asking = askingThread

  it('shows only Open when an ask has more than 4 choices', () => {
    const ask = askOf('s1', { picks: ['a', 'b', 'c', 'd', 'e'] })
    renderInbox([asking()], NOW, [ask])
    const card = within(cardFor('Rate limits'))
    expect(card.queryByRole('button', { name: /^1/ })).toBeNull()
    expect(card.getByRole('button', { name: 'Open' })).toBeTruthy()
  })
})

describe('InboxList — an ask card without a choice or an ask', () => {
  const asking = askingThread

  it('opens the thread when no ask matches, and still shows Settle on hover', async () => {
    const user = userEvent.setup()
    renderInbox([asking()])
    await user.click(within(cardFor('Rate limits')).getByRole('button', { name: 'Open' }))
    expect(revealSession).toHaveBeenCalledWith('s1')
    expect(within(cardFor('Rate limits')).getByRole('button', { name: 'Settle' })).toBeTruthy()
  })

  it('uses the first ask when a work item has more than one', () => {
    const first = askOf('s1', { detail: 'First question?' })
    const second = askOf('s1', { id: 'core:answer:s1:2', detail: 'Second question?' })
    renderInbox([asking()], NOW, [first, second])
    expect(within(cardFor('Rate limits')).getByText('First question?')).toBeTruthy()
    expect(within(cardFor('Rate limits')).queryByText('Second question?')).toBeNull()
  })
})

describe('InboxList — number keys answer the focused ask card', () => {
  const asking = () =>
    threadOf('a', { state: 'needs-you', sessions: [askingSession], laneSessionIds: [['s1']] })

  it('answers choice 2 with the 2 key on an ask card', async () => {
    const user = userEvent.setup()
    const ask = askOf('s1', { picks: ['Yes', 'No'] })
    renderInbox([asking()], NOW, [ask])
    askOpenButtonOf('Work a').focus()
    await user.keyboard('2')
    expect(runAskAction).toHaveBeenCalledWith(ask, 'choice-2')
  })

  it('ignores a number with no such choice', async () => {
    const user = userEvent.setup()
    renderInbox([asking()], NOW, [askOf('s1', { picks: ['Yes'] })])
    askOpenButtonOf('Work a').focus()
    await user.keyboard('3')
    expect(runAskAction).not.toHaveBeenCalled()
  })
})

describe('InboxList — number keys leave alone what the card does not offer', () => {
  const asking = () =>
    threadOf('a', { state: 'needs-you', sessions: [askingSession], laneSessionIds: [['s1']] })

  it('does not answer by key on a card that shows only Open, past four choices', async () => {
    const user = userEvent.setup()
    const picks = ['One', 'Two', 'Three', 'Four', 'Five']
    renderInbox([asking()], NOW, [askOf('s1', { picks })])
    askOpenButtonOf('Work a').focus()
    await user.keyboard('2')
    expect(runAskAction).not.toHaveBeenCalled()
  })

  it('does not answer by key on a settled card', async () => {
    const user = userEvent.setup()
    useWorkMarks.setState({ settled: { a: 1 } })
    renderInbox([asking()], NOW, [askOf('s1', { picks: ['Yes', 'No'] })])
    await user.click(screen.getByRole('button', { name: /settled/ }))
    openButtonOf('Work a').focus()
    await user.keyboard('2')
    expect(runAskAction).not.toHaveBeenCalled()
  })

  it('leaves a number typed into the search field alone', async () => {
    const user = userEvent.setup()
    renderInbox([asking()], NOW, [askOf('s1', { picks: ['Yes', 'No'] })])
    await user.type(screen.getByRole('textbox', { name: 'Search' }), '2')
    expect(runAskAction).not.toHaveBeenCalled()
  })
})

const askingLanes = [
  { repoName: 'api', sessionIds: ['s1'] },
  { repoName: 'web', state: 'needs-you' as const, sessionIds: ['s2'] },
  { repoName: 'docs', sessionIds: ['s3'] },
]
const laneSessions = [
  { sessionId: 's1', name: 'Terminal 1', lastActivityAt: 30 },
  { sessionId: 's2', name: 'Terminal 2', lastActivityAt: 20 },
  { sessionId: 's3', name: 'Terminal 3', lastActivityAt: 10 },
]

describe('InboxList — the asking lane', () => {
  const lanes = askingLanes
  const sessions = laneSessions

  it("shows the repo of the lane that asks, and a click reveals that lane's session", async () => {
    const user = userEvent.setup()
    renderInbox([threadOf('a', { state: 'needs-you', lanes, sessions })])
    await user.click(within(cardFor('Work a')).getByText(/^web · web-branch · Needs you/))
    expect(revealSession).toHaveBeenCalledWith('s2')
  })

  it("names and opens the lane of the card's own ask when another lane also needs you", async () => {
    const user = userEvent.setup()
    const twoAsking = askingLanes.map((lane) => ({ ...lane, state: 'needs-you' as const }))
    const ask = askOf('s3')
    renderInbox([threadOf('a', { state: 'needs-you', lanes: twoAsking, sessions })], NOW, [ask])
    expect(within(cardFor('Work a')).getByText(/^docs · /)).toBeTruthy()
    await user.click(within(cardFor('Work a')).getByText('Run the migration on staging first?'))
    expect(openAsk).toHaveBeenCalledWith(ask)
  })
})

describe('InboxList — the asking lane skips closed sessions', () => {
  const lanes = askingLanes
  const sessions = laneSessions

  it('skips a closed session of the asking lane', async () => {
    const user = userEvent.setup()
    const withClosed = [
      sessions[0],
      { ...sessions[1], isClosed: true },
      { sessionId: 's4', name: 'Terminal 4', lastActivityAt: 5 },
    ]
    const two = [lanes[0], { ...lanes[1], sessionIds: ['s2', 's4'] }]
    renderInbox([threadOf('a', { state: 'needs-you', lanes: two, sessions: withClosed })])
    await user.click(askOpenButtonOf('Work a'))
    expect(revealSession).toHaveBeenCalledWith('s4')
  })
})
