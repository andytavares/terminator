import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fact } from '../../sidebar/fixtures/facts'
import { installElectronApi } from '../../../../../../test-support/src/electron-api'
import { resetStore } from '../../../../../../test-support/src/renderer-stores'
import type { SessionFacts } from '../../../../../src/sidebar/session-facts'

const state = vi.hoisted(() => ({ facts: [] as SessionFacts[], threads: [] as unknown[] }))
const answer = vi.hoisted(() => vi.fn(() => true))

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
vi.mock('../../../../../src/terminal/session-controller', () => ({ answerChoice: answer }))
vi.mock('../../../../../src/components/home/TaskList', () => ({
  TaskList: () => <section aria-label="Tasks">Task rows</section>,
}))
vi.mock('../../../../../src/usage/record', () => ({ recordUse: vi.fn() }))

import { HomeScreen } from '../../../../../src/components/home/HomeScreen'
import { useHomeFeedStore } from '../../../../../src/stores/home-feed.store'
import { useHomeView } from '../../../../../src/components/home/home-view'
import { useDeskSelection } from '../../../../../src/components/home/desk-selection'
import { useDismissalsStore } from '../../../../../src/home/dismissals'
import { useDeskFilter } from '../../../../../src/components/home/desk-filter'
import { useExtensionRegistry } from '../../../../../src/extensions/registry'
import { useStartWorkStore } from '../../../../../src/components/home/start-work'

const NOW = Date.now()

const asking = (sessionId: string, minutesAgo: number, question: string): SessionFacts =>
  fact({
    sessionId,
    state: 'awaiting-input',
    lastActivityAt: NOW - minutesAgo * 60_000,
    choicePrompt: {
      question,
      options: [
        { number: 1, label: 'Yes' },
        { number: 2, label: 'No' },
      ],
    } as SessionFacts['choicePrompt'],
  })

const working = (sessionId: string): SessionFacts =>
  fact({ sessionId, name: `agent ${sessionId}`, state: 'working', lastActivityAt: NOW })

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
  useDeskSelection.setState({ selectedThreadKey: null, openThreadKey: null })
  useDismissalsStore.setState({ entries: {} })
  resetStore(useExtensionRegistry)
  useStartWorkStore.setState({ open: false })
})

const home = () => screen.getByRole('region', { name: 'Home' })

/** A task with every WorkThread field, running, with no lanes yet. */
const openTask = (key: string, title: string) => ({
  key,
  title,
  taskId: null,
  lanes: [],
  sessions: [],
  facets: [],
  links: [],
  state: 'running',
  inboxState: 'running',
  inferred: false,
  focus: false,
  doneAt: null,
  nowLine: '',
  agentsLabel: '',
  prChip: null,
  changes: null,
  lastActivity: NOW,
  startedAt: NOW,
  archived: false,
  closed: false,
  opensIn: null,
})

const doneTask = (key: string, doneAt: number) => ({
  ...openTask(key, key),
  state: 'done',
  doneAt: new Date(doneAt).toISOString(),
})

describe('Home Today — the headline', () => {
  it('says how many agents need you, in one line without who is working', () => {
    state.facts = [asking('a', 2, 'Create BoardScreen.tsx?'), working('w1'), working('w2')]
    render(<HomeScreen />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('One agent needs you.')
  })

  it('says nothing needs you, and never says nothing is working', () => {
    render(<HomeScreen />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Nothing needs you.')
    expect(screen.queryByText('Nothing is working.')).toBeNull()
  })

  it('adds the tasks done today, leaving out a task done yesterday', () => {
    state.threads = [
      doneTask('t1', NOW),
      doneTask('t2', NOW),
      doneTask('t3', NOW - 24 * 60 * 60_000),
    ]
    render(<HomeScreen />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Nothing needs you. 2 tasks done today.'
    )
  })
})

describe('Home Today — the wait line', () => {
  it('sets the minutes agents waited today against the median of the week', async () => {
    installElectronApi({
      attention: {
        measures: vi.fn().mockResolvedValue({
          data: { waitedOnYouToday: 2, waitsOnYou: { medianMinutes: 1, count: 4 }, agentHours: 1 },
        }),
      } as never,
      agentUsage: { get: vi.fn().mockResolvedValue({ data: { sessions: [] } }) } as never,
    })
    render(<HomeScreen />)
    expect(
      await screen.findByText(
        'Agents waited on you 2 minutes today, against a 1 minute median this week.'
      )
    ).toBeTruthy()
  })
})

describe('Home Today — no repeated counts', () => {
  it('draws no done chip, no asks handled card and no weekly footer line', () => {
    state.threads = [doneTask('t1', NOW)]
    useDismissalsStore.setState({ entries: { a: { kind: 'done', at: NOW } } })
    render(<HomeScreen />)
    const pulse = screen.getByRole('group', { name: 'Task states' })
    expect(within(pulse).queryByRole('button', { name: /done/ })).toBeNull()
    expect(screen.queryByText(/asks? handled/)).toBeNull()
    expect(screen.queryByText(/^This week:/)).toBeNull()
  })
})

describe('Home Today — one amber sheet per ask', () => {
  it('draws one region per open ask, the oldest first', () => {
    state.facts = [
      asking('new', 1, 'Run the migration?'),
      asking('old', 9, 'Create BoardScreen.tsx?'),
    ]
    render(<HomeScreen />)
    const needsYou = screen.getByRole('region', { name: 'Needs you' })
    const sheets = within(needsYou).getAllByRole('region')
    expect(sheets.map((sheet) => sheet.getAttribute('aria-label'))).toEqual([
      'Create BoardScreen.tsx?',
      'Run the migration?',
    ])
  })

  it('answers the first sheet with choice 1 when 1 is pressed', async () => {
    const user = userEvent.setup()
    state.facts = [
      asking('new', 1, 'Run the migration?'),
      asking('old', 9, 'Create BoardScreen.tsx?'),
    ]
    render(<HomeScreen />)
    home().focus()
    expect(home().matches(':focus')).toBe(true)
    await user.keyboard('1')
    expect(answer).toHaveBeenCalledWith('old', 1)
  })
})

describe('Home Today — Live now', () => {
  it('previews at most three working terminals', () => {
    state.facts = ['w1', 'w2', 'w3', 'w4'].map(working)
    render(<HomeScreen />)
    const live = screen.getByRole('region', { name: 'Live now' })
    expect(within(live).getAllByRole('article')).toHaveLength(3)
  })
})

describe('Home Today — Live now, empty', () => {
  it('says no terminal is running, with no example terminal and no second Start work', () => {
    state.facts = [asking('a', 2, 'Create BoardScreen.tsx?')]
    render(<HomeScreen />)
    const live = screen.getByRole('region', { name: 'Live now' })
    expect(within(live).queryByRole('article')).toBeNull()
    expect(within(live).getByText('No terminal is running.')).toBeTruthy()
    expect(within(live).getByText('Live output shows here when an agent starts.')).toBeTruthy()
    expect(within(live).queryByText(/14 passed/)).toBeNull()
    expect(within(live).queryByRole('button', { name: /Start work/ })).toBeNull()
  })
})

describe('Home Today — a task opens as a page', () => {
  it('shows the task as a page with its title as the heading, not as a dialog', async () => {
    state.threads = [openTask('t1', 'Rate limits across services')]
    useDeskSelection.setState({ openThreadKey: 't1' })
    render(<HomeScreen />)
    const page = await screen.findByRole('region', { name: 'Rate limits across services' })
    expect(within(page).getByRole('heading', { level: 1 }).textContent).toContain(
      'Rate limits across services'
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
