import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fact } from '../../sidebar/fixtures/facts'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import type { SessionFacts } from '../../../../../src/sidebar/session-facts'

const state = vi.hoisted(() => ({ facts: [] as SessionFacts[], threads: [] as unknown[] }))

vi.mock('../../../../../src/components/session/useSessionFacts', () => ({
  useSessionFacts: () => state.facts,
  useIssueTitles: () => new Map(),
}))
vi.mock('../../../../../src/components/home/useWorkThreads', () => ({
  useWorkThreads: () => ({
    threads: state.threads,
    groups: [],
    allThreads: state.threads,
    settledThreads: [],
  }),
}))
vi.mock('../../../../../src/components/home/InFlight', () => ({
  InFlight: () => <div>In flight rows</div>,
}))
vi.mock('../../../../../src/components/home/TodayRail', () => ({
  TodayRail: () => <div>Today rail</div>,
}))
vi.mock('../../../../../src/components/home/TicketsColumn', () => ({
  TicketsColumn: () => <div>Tickets column</div>,
}))
vi.mock('../../../../../src/components/home/Insights', () => ({
  Insights: () => <div>Insights view</div>,
}))
vi.mock('../../../../../src/components/home/InsightsBar', () => ({
  InsightsBar: () => <div>Insights window</div>,
}))
vi.mock('../../../../../src/components/home/TaskList', () => ({
  TaskList: () => <section aria-label="Tasks">Task rows</section>,
}))
vi.mock('../../../../../src/components/home/StateGlyph', () => ({
  StateGlyph: (props: { state: string; inferred?: boolean }) => (
    <span role="img" aria-label={props.inferred ? `${props.state}, inferred` : props.state} />
  ),
}))

import { HomeScreen } from '../../../../../src/components/home/HomeScreen'
import { useHomeFeedStore } from '../../../../../src/stores/home-feed.store'
import { useHomeView } from '../../../../../src/components/home/home-view'
import { useDeskFilter } from '../../../../../src/components/home/desk-filter'
import { useDismissalsStore } from '../../../../../src/home/dismissals'
import { useFocusStore } from '../../../../../src/home/focus-store'
import { useSettingsStore } from '../../../../../src/stores/settings.store'
import { useIntegrationsStore } from '../../../../../src/stores/integrations.store'
import { defaultGlobalSettings } from '../../../../../../core-shared/src/settings-defaults'
import type { HomeLayout } from '../../../../../../core-shared/src/schemas/settings.schema'
import type { Handoff } from '../../../../../../core-shared/src/schemas/handoff.schema'
import { useHandoffsStore } from '../../../../../src/stores/handoffs.store'
import { useExtensionRegistry } from '../../../../../src/extensions/registry'
import { resetStore } from '../../../../../../test-support/src/renderer-stores'

const NOW = Date.now()

const asking = (patch: Partial<SessionFacts> = {}): SessionFacts =>
  fact({
    sessionId: 'a',
    state: 'awaiting-input',
    lastActivityAt: NOW - 4 * 60_000,
    askMessage: 'Run the migration against staging?',
    ...patch,
  })

const thread = (key: string, taskState: string, sessionState = 'idle') => ({
  key,
  title: key,
  state: taskState,
  focus: false,
  taskId: null,
  archived: false,
  facets: [],
  lanes: [],
  sessions: [{ state: sessionState }],
})

function useLayout(layout: HomeLayout): void {
  const defaults = defaultGlobalSettings('/bin/zsh')
  useSettingsStore.setState({
    globalSettings: { ...defaults, ui: { ...defaults.ui, homeLayout: layout } },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  state.facts = []
  state.threads = []
  useDeskFilter.getState().clear()
  installElectronApi({
    terminal: { input: vi.fn() },
    attention: { measures: vi.fn().mockResolvedValue({ data: { waitedOnYouToday: 0 } }) } as never,
  })
  useHomeFeedStore.setState({ asks: [], facets: [], measures: [], focus: [] })
  useHomeView.setState({ view: 'desk' })
  useDismissalsStore.setState({ entries: {} })
  useFocusStore.setState({ days: {}, planDismissedOn: null })
  useIntegrationsStore.setState({ connections: [] })
  resetStore(useHandoffsStore)
  resetStore(useExtensionRegistry)
  useLayout('tasks')
})

const home = () => screen.getByRole('region', { name: 'Home' })

/** Presses `key` with the Home screen focused, as its shortcuts need. */
async function pressOnHome(user: ReturnType<typeof userEvent.setup>, key: string): Promise<void> {
  home().focus()
  expect(home().matches(':focus')).toBe(true)
  await user.keyboard(key)
}

const recordUse = vi.hoisted(() => vi.fn())
vi.mock('../../../../../src/usage/record', () => ({ recordUse }))

describe('Home — the layout setting', () => {
  it('draws Needs you above Tasks and no In flight region in the Tasks layout', () => {
    state.facts = [asking()]
    render(<HomeScreen />)
    const needsYou = screen.getByRole('region', { name: 'Needs you' })
    const tasks = screen.getByRole('region', { name: 'Tasks' })
    expect(needsYou.compareDocumentPosition(tasks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByText('In flight rows')).toBeNull()
    expect(screen.queryByText('Today rail')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Needs you · 1' })).toBeTruthy()
  })

  it('still draws In flight and Your move in the Classic layout', () => {
    useLayout('classic')
    state.facts = [asking()]
    render(<HomeScreen />)
    expect(screen.getByText('In flight rows')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Your move' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull()
  })

  it('calls the Desk view Today in the Tasks layout and Desk in Classic', () => {
    const { unmount } = render(<HomeScreen />)
    expect(screen.getByRole('radio', { name: 'Today' })).toBeTruthy()
    unmount()
    useLayout('classic')
    render(<HomeScreen />)
    expect(screen.getByRole('radio', { name: 'Desk' })).toBeTruthy()
  })
})

describe('Home — the pulse line', () => {
  it('shows only the states that have tasks, with their counts', () => {
    state.threads = [
      thread('a', 'running', 'working'),
      thread('b', 'running', 'working'),
      thread('c', 'quiet'),
    ]
    render(<HomeScreen />)
    const pulse = screen.getByRole('group', { name: 'Task states' })
    expect(within(pulse).getByRole('button', { name: '2 running' })).toBeTruthy()
    expect(within(pulse).getByRole('button', { name: '1 quiet' })).toBeTruthy()
    expect(within(pulse).queryByRole('button', { name: /need you|waiting|done/ })).toBeNull()
  })

  it('leaves the needs-you count to the Needs you heading', () => {
    state.facts = [asking(), asking({ sessionId: 'b' })]
    render(<HomeScreen />)
    const pulse = screen.getByRole('group', { name: 'Task states' })
    expect(within(pulse).queryByRole('button', { name: /need you/ })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Needs you · 2' })).toBeTruthy()
  })
})

describe('Home — the pulse line as a filter', () => {
  it('narrows to one state when its count is pressed, and back when pressed again', async () => {
    const user = userEvent.setup()
    state.facts = [asking()]
    state.threads = [thread('a', 'running', 'working')]
    render(<HomeScreen />)
    const running = screen.getByRole('button', { name: '1 running' })
    await user.click(running)
    expect(running.getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Tasks' })).toBeTruthy()
    await user.click(running)
    expect(screen.getByRole('region', { name: 'Needs you' })).toBeTruthy()
  })
})

describe('Home — Needs you', () => {
  it('draws an inferred ask with the inferred glyph and says why it is a guess', () => {
    state.facts = [asking({ askInferred: true, askSignal: 'choice' })]
    render(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Needs you' })
    expect(within(queue).getByRole('img', { name: 'needs-you, inferred' })).toBeTruthy()
    expect(within(queue).getByText(/a numbered choice is on screen/)).toBeTruthy()
  })
})

/** An alert Claude raised through the MCP server: its title is what it says. */
const mcpAlert = {
  id: 'alert-1',
  source: 'core.mcp',
  kind: 'task',
  title: 'pants-mono#4 is ready to merge',
  detail: 'All checks passed',
  facts: [],
  workKey: null,
  since: new Date(NOW - 60_000).toISOString(),
  actions: [],
  open: { command: 'core:open-url', args: { url: 'https://example.com' } },
}

describe('Home — key hints show only while the queue has focus', () => {
  it('hides the Needs you key hints until focus moves into the section', () => {
    state.facts = [asking()]
    render(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Needs you' })
    expect(within(queue).queryByText(/from anywhere/)).toBeNull()
    const terminal = within(queue).getByRole('button', { name: 'Open terminal' })
    act(() => terminal.focus())
    expect(terminal.matches(':focus')).toBe(true)
    expect(within(queue).getByText(/from anywhere/)).toBeTruthy()
    act(() => home().focus())
    expect(within(queue).queryByText(/from anywhere/)).toBeNull()
  })

  it('hides the Your move key hints until focus moves into the section', () => {
    useLayout('classic')
    state.facts = [asking()]
    render(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Your move' })
    expect(within(queue).queryByText(/settle/)).toBeNull()
    const open = within(queue).getByRole('button', { name: 'Open' })
    act(() => open.focus())
    expect(open.matches(':focus')).toBe(true)
    expect(within(queue).getByText(/settle/)).toBeTruthy()
  })
})

describe("Home — Needs you keeps an extension's title", () => {
  it("keeps an extension's own title in front of its detail", () => {
    useHomeFeedStore.setState({ asks: [mcpAlert] } as never)
    render(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Needs you' })
    expect(within(queue).getByText('pants-mono#4 is ready to merge').tagName).toBe('B')
    expect(within(queue).getByText(/All checks passed/)).toBeTruthy()
  })
})

describe('Home — Needs you leads with the question', () => {
  const work = {
    ...thread('rate-limits', 'needs-you', 'awaiting-input'),
    title: 'Rate limits across services',
    sessions: [{ sessionId: 'a', state: 'awaiting-input' }],
  }

  it('shows the question in bold, then the work item, the lane and the guess', () => {
    state.threads = [work]
    state.facts = [asking({ askInferred: true, askSignal: 'choice' })]
    render(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Needs you' })
    expect(within(queue).getByText('Run the migration against staging?').tagName).toBe('B')
    expect(
      within(queue).getByText(
        'Rate limits across services · Personal · main · guessed: a numbered choice is on screen'
      )
    ).toBeTruthy()
    expect(within(queue).queryByText('Needs you')).toBeNull()
  })

  it('keeps Needs you in the Classic layout', () => {
    useLayout('classic')
    state.facts = [asking()]
    render(<HomeScreen />)
    expect(
      within(screen.getByRole('region', { name: 'Your move' })).getByText('Needs you')
    ).toBeTruthy()
  })
})

describe('Home — Needs you, a finished agent and the key hints', () => {
  it('says Finished before the line of a finished agent', () => {
    state.facts = [
      fact({
        sessionId: 'f',
        state: 'idle',
        agent: { agentId: 'claude' } as never,
        turnEndedAt: NOW - 60_000,
        lastActivityAt: NOW - 60_000,
        description: 'Add the rate limiter',
      }),
    ]
    render(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Needs you' })
    expect(within(queue).getByText('Finished · Add the rate limiter').tagName).toBe('B')
  })

  it('lists the keys that act on the queue in its header', () => {
    state.facts = [asking()]
    render(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Needs you' })
    act(() => within(queue).getByRole('button', { name: 'Open terminal' }).focus())
    expect(within(queue).getByText(/answer/).textContent).toBe(
      '1–9 answer · R reply · T terminal · H snooze'
    )
  })
})

describe('Home — Needs you, the shortcut from anywhere', () => {
  it('teaches the shortcut that jumps to the next waiting session from anywhere', () => {
    state.facts = [asking()]
    render(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Needs you' })
    act(() => within(queue).getByRole('button', { name: 'Open terminal' }).focus())
    expect(within(queue).getByText(/from anywhere/).textContent).toBe('⌘⇧A from anywhere')
  })
})

describe('Home — Needs you, the reasons and the calm line', () => {
  it('says the terminal rang its bell for an ask that came from a bell', () => {
    state.facts = [asking({ askInferred: true, askSignal: 'bell' })]
    render(<HomeScreen />)
    expect(screen.getByText(/the terminal rang its bell/)).toBeTruthy()
  })

  it('draws a reported ask without a reason', () => {
    state.facts = [asking()]
    render(<HomeScreen />)
    expect(screen.getByRole('heading', { name: 'Needs you · 1' })).not.toBeNull()
    expect(screen.queryByText(/on screen|rang its bell/)).toBeNull()
  })

  it('opens the first ask with its answers and lists the rest on one line', async () => {
    const user = userEvent.setup()
    state.facts = [asking(), asking({ sessionId: 'b', lastActivityAt: NOW - 60_000 })]
    render(<HomeScreen />)
    expect(screen.getByRole('heading', { name: 'Needs you · 2' })).not.toBeNull()
    expect(screen.getAllByLabelText('Terminal excerpt')).toHaveLength(1)
    await pressOnHome(user, 'j')
    expect(screen.getAllByLabelText('Terminal excerpt')).toHaveLength(1)
  })

  it('shows one dashed line and how many agents run when nothing needs you', () => {
    state.threads = [thread('a', 'running', 'working'), thread('b', 'running', 'working')]
    render(<HomeScreen />)
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull()
    expect(screen.getByText('Nothing needs you.')).toBeTruthy()
    expect(screen.getByText(/2 agents are running/)).toBeTruthy()
  })
})

describe('Home — the plan', () => {
  it('shows Plan today in the tooltip of its button, and Skip today takes it away', async () => {
    const user = userEvent.setup()
    render(<HomeScreen />)
    expect(screen.getByRole('button', { name: /^Plan today/ }).title).toMatch(
      /pick up to 3 to focus on/
    )
    expect(screen.queryByText(/0 tasks carried over/)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Skip today' }))
    expect(screen.queryByRole('button', { name: /^Plan today/ })).toBeNull()
  })
})

describe('Home — Plan today names its key without a key cap', () => {
  it('labels the button Plan today and keeps P in its shortcut and tooltip', () => {
    render(<HomeScreen />)
    const plan = screen.getByRole('button', { name: 'Plan today' })
    expect(plan.getAttribute('aria-keyshortcuts')).toBe('P')
    expect(plan.title).toMatch(/press P$/)
  })
})

describe('Home — one status line', () => {
  it('puts the counts, the wait of the day and the plan buttons in one row', async () => {
    installElectronApi({
      attention: {
        measures: vi.fn().mockResolvedValue({ data: { waitedOnYouToday: 7 } }),
      } as never,
    })
    state.threads = [thread('a', 'running', 'working')]
    render(<HomeScreen />)
    const row = screen.getByRole('group', { name: 'Task states' })
    expect(await within(row).findByText('7 min')).toBeTruthy()
    expect(within(row).getByRole('button', { name: '1 running' })).toBeTruthy()
    expect(within(row).getByRole('button', { name: /^Plan today/ })).toBeTruthy()
    expect(within(row).getByRole('button', { name: 'Skip today' })).toBeTruthy()
  })

  it('leaves the wait of the day out when nothing waited', () => {
    render(<HomeScreen />)
    expect(screen.queryByText(/Agents waited on you/)).toBeNull()
  })
})

describe('Home — the plan sheet', () => {
  it('opens the plan sheet with P and closes it with Escape', async () => {
    const user = userEvent.setup()
    render(<HomeScreen />)
    expect(screen.queryByRole('dialog', { name: 'Plan today' })).toBeNull()
    await pressOnHome(user, 'p')
    const sheet = await screen.findByRole('dialog', { name: 'Plan today' })
    expect(within(sheet).getByText(/Today's focus/i)).toBeTruthy()
    within(sheet).getAllByRole('button')[0].focus()
    expect(sheet.matches(':focus-within')).toBe(true)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Plan today' })).toBeNull())
  })

  it('opens the plan sheet from the Plan button', async () => {
    const user = userEvent.setup()
    render(<HomeScreen />)
    await user.click(screen.getByRole('button', { name: /^Plan today/ }))
    expect(await screen.findByRole('dialog', { name: 'Plan today' })).toBeTruthy()
  })
})

describe('Home — the plan sheet picks tasks', () => {
  it("lists open tasks to star and shows the starred ones as today's focus", async () => {
    state.threads = [
      { ...thread('Rate limits across services', 'running', 'working'), focus: true },
      thread('Billing page copy', 'quiet'),
      thread('Shipped already', 'done'),
    ]
    const user = userEvent.setup()
    render(<HomeScreen />)
    await pressOnHome(user, 'p')
    const sheet = await screen.findByRole('dialog', { name: 'Plan today' })
    const open = within(sheet).getByRole('list', { name: 'Open tasks' })
    expect(
      within(open)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-pressed'))
    ).toEqual(['true', 'false'])
    const focus = within(sheet).getByRole('list', { name: "Today's focus" })
    expect(
      within(focus)
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual([
      '1Rate limits across services',
      '2pick one more, or leave it empty',
      '3pick one more, or leave it empty',
    ])
    expect(within(sheet).queryByText('Press Add on any item')).toBeNull()
  })
})

describe('Home — the plan sheet offers to archive', () => {
  it('offers to archive a task quiet for three days or more, and only that one', async () => {
    const DAY = 24 * 60 * 60_000
    state.threads = [
      { ...thread('Rate-limit docs', 'quiet'), lastActivity: NOW - 3 * DAY - 1 },
      { ...thread('Billing page copy', 'quiet'), lastActivity: NOW - DAY },
    ]
    const user = userEvent.setup()
    render(<HomeScreen />)
    await pressOnHome(user, 'p')
    const sheet = await screen.findByRole('dialog', { name: 'Plan today' })
    expect(within(sheet).getByText('quiet 3 days')).toBeTruthy()
    expect(within(sheet).getAllByRole('button', { name: /^Archive/ })).toHaveLength(1)
    expect(within(sheet).getByRole('button', { name: 'Archive Rate-limit docs' })).toBeTruthy()
  })
})

describe('Home — the plan sheet and trackers', () => {
  it('leaves out the tickets column when no tracker is connected', async () => {
    const user = userEvent.setup()
    render(<HomeScreen />)
    await pressOnHome(user, 'p')
    const sheet = await screen.findByRole('dialog', { name: 'Plan today' })
    expect(within(sheet).queryByText('Tickets column')).toBeNull()
    expect(within(sheet).getByText(/Connect Linear/)).toBeTruthy()
  })

  it('draws the tickets column once a tracker is connected', async () => {
    useIntegrationsStore.setState({
      connections: [{ tracker: 'linear', connected: true } as never],
    })
    const user = userEvent.setup()
    render(<HomeScreen />)
    await pressOnHome(user, 'p')
    const sheet = await screen.findByRole('dialog', { name: 'Plan today' })
    expect(within(sheet).getByText('Tickets column')).toBeTruthy()
    expect(within(sheet).queryByText(/Connect Linear/)).toBeNull()
  })
})

describe('Home — the plan sheet, continued', () => {
  it('says how many agents already run across how many tasks', async () => {
    state.threads = [thread('a', 'running', 'working'), thread('b', 'running', 'working')]
    const user = userEvent.setup()
    render(<HomeScreen />)
    await pressOnHome(user, 'p')
    expect(await screen.findByText('Already running: 2 agents across 2 tasks.')).toBeTruthy()
  })
})

describe('Home — the footer', () => {
  it('hides Settled and Archived tasks while they hold nothing', () => {
    render(<HomeScreen />)
    expect(screen.queryByRole('button', { name: /^Settled/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Archived tasks/ })).toBeNull()
  })

  it('links to Insights', async () => {
    const user = userEvent.setup()
    render(<HomeScreen />)
    await user.click(screen.getByRole('button', { name: /Open Insights/ }))
    expect(useHomeView.getState().view).toBe('insights')
  })
})

const handoff = (id: string, title: string, overrides: Partial<Handoff> = {}): Handoff => ({
  id,
  title,
  why: 'The agent cannot do it from its terminal.',
  steps: [
    {
      action: 'Merge the PR',
      where: { kind: 'browser', url: 'https://example.test/pr/491' },
      expect: 'Merged',
      ifNot: 'Tell the agent',
    },
  ],
  doneWhen: 'The PR is merged.',
  claudeSessionId: null,
  terminalId: null,
  projectDir: '/repos/storefront',
  workspaceName: 'storefront',
  branch: 'main',
  createdAt: '2026-12-12T09:00:00.000Z',
  status: 'open',
  doneAt: null,
  doneBy: null,
  ticked: [],
  ...overrides,
})

describe('Home — the Handoffs section', () => {
  it('lists the open handoffs after Needs you, in order, with the next step only under the first', () => {
    state.facts = [asking()]
    resetStore(useHandoffsStore, {
      handoffs: [
        handoff('merge', 'Merge PR #491', { after: ['seed'], createdAt: '2026-12-12T08:00:00Z' }),
        handoff('seed', 'Run the seed script', { createdAt: '2026-12-12T09:00:00Z' }),
        handoff('approved', 'Approve the token', { status: 'done' }),
      ],
    })
    render(<HomeScreen />)
    const section = screen.getByRole('region', { name: 'Handoffs' })
    const needsYou = screen.getByRole('region', { name: 'Needs you' })
    expect(
      needsYou.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    expect(within(section).getByRole('heading', { name: 'Handoffs · 2' })).toBeTruthy()
    const rows = within(section).getAllByRole('listitem')
    expect(
      rows.map((row) => within(row).getAllByRole('button')[0].getAttribute('aria-label'))
    ).toEqual(['Run the seed script', 'Merge PR #491'])
    expect(within(rows[0]).getByText(/^Next: /)).toBeTruthy()
    expect(within(rows[1]).queryByText(/^Next: /)).toBeNull()
  })
})

describe('Home — no Handoffs section', () => {
  it('leaves the section out when no handoff is open', () => {
    resetStore(useHandoffsStore, {
      handoffs: [handoff('approved', 'Approve the token', { status: 'done' })],
    })
    render(<HomeScreen />)
    expect(screen.queryByRole('region', { name: 'Handoffs' })).toBeNull()
  })
})

describe('Home — the Handoffs See all link', () => {
  it('opens the Handoffs tab from See all', async () => {
    const user = userEvent.setup()
    resetStore(useHandoffsStore, { handoffs: [handoff('seed', 'Run the seed script')] })
    render(<HomeScreen />)
    await user.click(screen.getByRole('button', { name: 'See all' }))
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.handoffs')
  })
})
