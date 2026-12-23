import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, screen, within } from '@testing-library/react'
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

import { renderUnderTopBar } from './top-bar-host'
import { HomeScreen } from '../../../../../src/components/home/HomeScreen'
import { useHomeFeedStore } from '../../../../../src/stores/home-feed.store'
import { useHomeView } from '../../../../../src/components/home/home-view'
import { useDeskFilter } from '../../../../../src/components/home/desk-filter'
import { useDismissalsStore } from '../../../../../src/home/dismissals'
import { useSettingsStore } from '../../../../../src/stores/settings.store'
import { defaultGlobalSettings } from '../../../../../../core-shared/src/settings-defaults'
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

/** A profile saved before the Classic layout was retired still carries the field in its store. */
function useStoredHomeLayout(homeLayout: string): void {
  const defaults = defaultGlobalSettings('/bin/zsh')
  useSettingsStore.setState({
    globalSettings: { ...defaults, ui: { ...defaults.ui, homeLayout } as typeof defaults.ui },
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
  resetStore(useHandoffsStore)
  resetStore(useExtensionRegistry)
  useSettingsStore.setState({ globalSettings: defaultGlobalSettings('/bin/zsh') })
})

/** The count beside the Needs you heading, apart from the heading's own name. */
const needsYouCount = () =>
  screen.getByRole('heading', { name: 'Needs you' }).nextElementSibling?.textContent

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
  it('draws Needs you above Tasks', () => {
    state.facts = [asking()]
    renderUnderTopBar(<HomeScreen />)
    const needsYou = screen.getByRole('region', { name: 'Needs you' })
    const tasks = screen.getByRole('region', { name: 'Tasks' })
    expect(needsYou.compareDocumentPosition(tasks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(needsYouCount()).toBe('1')
  })

  it('draws the Tasks layout for a profile that still stores Classic', () => {
    useStoredHomeLayout('classic')
    state.facts = [asking()]
    renderUnderTopBar(<HomeScreen />)
    expect(screen.getByRole('region', { name: 'Needs you' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Today' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Your move' })).toBeNull()
    expect(screen.queryByRole('radio', { name: 'Desk' })).toBeNull()
  })
})

describe('Home — the pulse line', () => {
  it('shows only the states that have tasks, with their counts', () => {
    state.threads = [
      thread('a', 'running', 'working'),
      thread('b', 'running', 'working'),
      thread('c', 'quiet'),
    ]
    renderUnderTopBar(<HomeScreen />)
    const pulse = screen.getByRole('group', { name: 'Task states' })
    expect(within(pulse).getByRole('button', { name: '2 running' })).toBeTruthy()
    expect(within(pulse).getByRole('button', { name: '1 quiet' })).toBeTruthy()
    expect(within(pulse).queryByRole('button', { name: /need you|waiting|done/ })).toBeNull()
  })

  it('counts the tasks that need you too, as the Needs you band does', () => {
    state.facts = [asking(), asking({ sessionId: 'b' })]
    state.threads = [
      thread('a', 'needs-you', 'awaiting-input'),
      thread('b', 'needs-you', 'awaiting-input'),
    ]
    renderUnderTopBar(<HomeScreen />)
    const pulse = screen.getByRole('group', { name: 'Task states' })
    expect(within(pulse).getByRole('button', { name: '2 needs you' })).toBeTruthy()
    expect(needsYouCount()).toBe('2')
  })
})

describe('Home — the headline leads with the date', () => {
  it('shows the date once, above the headline', () => {
    renderUnderTopBar(<HomeScreen />)
    const day = new Date(NOW)
    const part = (options: Intl.DateTimeFormatOptions) => day.toLocaleDateString('en-GB', options)
    const date = `${part({ weekday: 'long' })} ${part({ day: 'numeric' })} ${part({ month: 'long' })}`
    const [dateLine] = screen.getAllByText(date)
    expect(screen.getAllByText(date)).toHaveLength(1)
    const headline = screen.getByRole('heading', { level: 1 })
    expect(
      dateLine.compareDocumentPosition(headline) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })
})

describe('Home — the pulse line as a filter', () => {
  it('narrows to one state when its count is pressed, and back when pressed again', async () => {
    const user = userEvent.setup()
    state.facts = [asking()]
    state.threads = [thread('a', 'running', 'working')]
    renderUnderTopBar(<HomeScreen />)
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
  it('tags an inferred ask as guessed and says why it is a guess', () => {
    state.facts = [asking({ askInferred: true, askSignal: 'choice' })]
    renderUnderTopBar(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Needs you' })
    expect(within(queue).getByText('Guessed from the screen')).toBeTruthy()
    expect(within(queue).getByTitle(/a numbered choice is on screen/)).toBeTruthy()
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

describe('Home — key hints are always listed', () => {
  it('lists the Needs you key hints without focus in the section', () => {
    state.facts = [asking()]
    renderUnderTopBar(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Needs you' })
    expect(within(queue).getByText(/from anywhere/)).toBeTruthy()
  })
})

describe("Home — Needs you keeps an extension's title", () => {
  it("keeps an extension's own title in front of its detail", () => {
    useHomeFeedStore.setState({ asks: [mcpAlert] } as never)
    renderUnderTopBar(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Needs you' })
    expect(within(queue).getByText('pants-mono#4 is ready to merge').tagName).toBe('H3')
    expect(within(queue).getByText(/All checks passed/)).toBeTruthy()
  })
})

describe('Home — Needs you leads with the question', () => {
  const work = {
    ...thread('rate-limits', 'needs-you', 'awaiting-input'),
    title: 'Rate limits across services',
    sessions: [{ sessionId: 'a', state: 'awaiting-input' }],
  }

  it('shows the question as the heading, then the work item, the lane, the guess and the age', () => {
    state.threads = [work]
    state.facts = [asking({ askInferred: true, askSignal: 'choice' })]
    renderUnderTopBar(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Needs you' })
    expect(within(queue).getByText('Run the migration against staging?').tagName).toBe('H3')
    for (const part of ['Personal · main', 'Guessed from the screen', 'waiting 4 min'])
      expect(within(queue).getByText(part)).toBeTruthy()
    expect(within(queue).getByText('Rate limits across services').tagName).toBe('B')
    expect(within(within(queue).getByRole('list')).queryByText('Needs you')).toBeNull()
  })
})

const QUEUE_KEYS = [
  '1–9 answer',
  'R reply',
  'T open terminal',
  'H snooze',
  'E settle',
  '⌘⇧A from anywhere',
]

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
    renderUnderTopBar(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Needs you' })
    expect(within(queue).getByText('Finished · Add the rate limiter').tagName).toBe('H3')
  })

  it('lists the keys that act on the queue in its header', () => {
    state.facts = [asking()]
    renderUnderTopBar(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Needs you' })
    act(() => within(queue).getByRole('button', { name: 'T Terminal' }).focus())
    // Each key and its action is one element, so a wrap falls between pairs.
    for (const key of QUEUE_KEYS) {
      expect(within(queue).getByText((_, element) => element?.textContent === key)).toBeTruthy()
    }
  })
})

const askingAbout = (sessionId: string, question: string, minutes: number): SessionFacts =>
  asking({
    sessionId,
    lastActivityAt: NOW - minutes * 60_000,
    choicePrompt: {
      question,
      options: [
        { number: 1, label: 'Yes' },
        { number: 2, label: 'No' },
      ],
    } as SessionFacts['choicePrompt'],
  })

const threeAsks = (): void => {
  state.facts = [
    askingAbout('a', 'First question?', 30),
    askingAbout('b', 'Second question?', 20),
    askingAbout('c', 'Third question?', 10),
  ]
}
const queue = () => screen.getByRole('region', { name: 'Needs you' })
const sheet = (question: string) => within(queue()).getByRole('region', { name: question })
const hasAnswers = (question: string) =>
  within(sheet(question)).queryByRole('button', { name: /^1 Yes/ }) !== null

describe('Home — Needs you, one open ask and the rest on one line', () => {
  it('opens only the first ask when none is selected, and the others show no buttons', () => {
    threeAsks()
    renderUnderTopBar(<HomeScreen />)
    expect(hasAnswers('First question?')).toBe(true)
    expect(hasAnswers('Second question?')).toBe(false)
    expect(hasAnswers('Third question?')).toBe(false)
    expect(within(sheet('Second question?')).queryAllByRole('button')).toHaveLength(0)
    expect(within(sheet('Second question?')).getByText('waiting 20 min')).toBeTruthy()
  })

  it('opens the ask that is clicked and collapses the one that was open', async () => {
    const user = userEvent.setup()
    threeAsks()
    renderUnderTopBar(<HomeScreen />)
    await user.click(sheet('Second question?'))
    expect(hasAnswers('Second question?')).toBe(true)
    expect(hasAnswers('First question?')).toBe(false)
  })
})

describe('Home — Needs you, settling an ask', () => {
  it('takes an ask off the list when its Settle button is pressed', async () => {
    const user = userEvent.setup()
    threeAsks()
    renderUnderTopBar(<HomeScreen />)
    await user.click(within(sheet('First question?')).getByRole('button', { name: 'E Settle' }))
    expect(within(queue()).queryByRole('region', { name: 'First question?' })).toBeNull()
    expect(within(queue()).getAllByRole('listitem')).toHaveLength(2)
  })

  it('takes the selected ask off the list when E is pressed', async () => {
    const user = userEvent.setup()
    threeAsks()
    renderUnderTopBar(<HomeScreen />)
    await user.click(sheet('Second question?'))
    await pressOnHome(user, 'e')
    expect(within(queue()).queryByRole('region', { name: 'Second question?' })).toBeNull()
    expect(within(queue()).getAllByRole('listitem')).toHaveLength(2)
  })
})

describe('Home — Needs you, the shortcut from anywhere', () => {
  it('teaches the shortcut that jumps to the next waiting session from anywhere', () => {
    state.facts = [asking()]
    renderUnderTopBar(<HomeScreen />)
    const queue = screen.getByRole('region', { name: 'Needs you' })
    act(() => within(queue).getByRole('button', { name: 'T Terminal' }).focus())
    expect(within(queue).getByText(/from anywhere/).textContent).toBe('⌘⇧A from anywhere')
  })
})

describe('Home — Needs you, the reasons and the calm line', () => {
  it('says the terminal rang its bell for an ask that came from a bell', () => {
    state.facts = [asking({ askInferred: true, askSignal: 'bell' })]
    renderUnderTopBar(<HomeScreen />)
    expect(screen.getByTitle(/the terminal rang its bell/)).toBeTruthy()
  })

  it('draws a reported ask without a reason', () => {
    state.facts = [asking()]
    renderUnderTopBar(<HomeScreen />)
    expect(needsYouCount()).toBe('1')
    expect(screen.queryByText('Guessed from the screen')).toBeNull()
  })

  it('opens the first ask with its answers and lists the rest on one line', async () => {
    const user = userEvent.setup()
    state.facts = [asking(), asking({ sessionId: 'b', lastActivityAt: NOW - 60_000 })]
    renderUnderTopBar(<HomeScreen />)
    expect(needsYouCount()).toBe('2')
    expect(screen.getAllByLabelText('Terminal excerpt')).toHaveLength(1)
    await pressOnHome(user, 'j')
    expect(screen.getAllByLabelText('Terminal excerpt')).toHaveLength(1)
  })
})

describe('Home — the calm line', () => {
  it('says how many tasks run when nothing needs you, counting tasks and not sessions', () => {
    state.threads = [
      {
        ...thread('a', 'running', 'working'),
        sessions: [{ state: 'working' }, { state: 'working' }],
      },
      thread('b', 'running', 'working'),
    ]
    renderUnderTopBar(<HomeScreen />)
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull()
    expect(screen.getByText('Nothing needs you.')).toBeTruthy()
    expect(screen.getByText('2 tasks are running. Home tells you when one needs you.')).toBeTruthy()
  })

  it('leaves an archived running task out, as the status line does', () => {
    state.threads = [
      thread('a', 'running', 'working'),
      { ...thread('b', 'running', 'working'), archived: true },
    ]
    renderUnderTopBar(<HomeScreen />)
    expect(screen.getByText('1 task is running. Home tells you when it needs you.')).toBeTruthy()
  })

  it('says one task runs in the singular', () => {
    state.threads = [thread('a', 'running', 'working')]
    renderUnderTopBar(<HomeScreen />)
    expect(screen.getByText('1 task is running. Home tells you when it needs you.')).toBeTruthy()
  })
})

describe('Home — no plan on Home', () => {
  it('offers neither Plan today nor Skip today, even with tasks to pick from', () => {
    state.threads = [thread('a', 'running', 'working')]
    renderUnderTopBar(<HomeScreen />)
    expect(screen.queryByRole('button', { name: /Plan today/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Skip today' })).toBeNull()
  })
})

describe('Home — the footer', () => {
  it('hides Settled and Archived tasks while they hold nothing', () => {
    renderUnderTopBar(<HomeScreen />)
    expect(screen.queryByRole('button', { name: /^Settled/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Archived tasks/ })).toBeNull()
  })

  it('is not drawn while it holds nothing, and never links to Insights', () => {
    renderUnderTopBar(<HomeScreen />)
    expect(screen.queryByRole('contentinfo')).toBeNull()
    expect(screen.queryByRole('button', { name: /Open Insights/ })).toBeNull()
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
    renderUnderTopBar(<HomeScreen />)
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
    renderUnderTopBar(<HomeScreen />)
    expect(screen.queryByRole('region', { name: 'Handoffs' })).toBeNull()
  })
})

describe('Home — the Handoffs See all link', () => {
  it('opens the Handoffs tab from See all', async () => {
    const user = userEvent.setup()
    resetStore(useHandoffsStore, { handoffs: [handoff('seed', 'Run the seed script')] })
    renderUnderTopBar(<HomeScreen />)
    await user.click(screen.getByRole('button', { name: 'See all' }))
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.handoffs')
  })
})
