import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fact } from '../sidebar/fixtures/facts'
import { isoMinutesBefore } from '../home/desk-world'
import { installElectronApi } from '../../../../../test-support/src/electron-api'
import { resetStore } from '../../../../../test-support/src/renderer-stores'
import type { SessionFacts } from '../../../../src/sidebar/session-facts'
import type { HomeAsk } from '../../../../../core-shared/src/schemas/home-feed.schema'

const state = vi.hoisted(() => ({
  facts: [] as SessionFacts[],
  threads: [] as unknown[],
  tickets: [] as unknown[],
}))
const answer = vi.hoisted(() => vi.fn(() => true))
const reveal = vi.hoisted(() => vi.fn())
const startChat = vi.hoisted(() => vi.fn())

vi.mock('../../../../src/components/session/useSessionFacts', () => ({
  useSessionFacts: () => state.facts,
  useIssueTitles: () => new Map(),
}))
vi.mock('../../../../src/components/home/useWorkThreads', () => ({
  useWorkThreads: () => ({
    threads: state.threads,
    groups: [],
    allThreads: state.threads,
    settledThreads: [],
  }),
}))
vi.mock('../../../../src/components/home/start-work-model', () => ({
  useMyTickets: () => state.tickets,
}))
vi.mock('../../../../src/terminal/session-controller', () => ({ answerChoice: answer }))
vi.mock('../../../../src/terminal/navigate-to-session', () => ({ revealSession: reveal }))
vi.mock('../../../../src/terminal/chat', () => ({ startChat }))
vi.mock('../../../../src/components/home/TaskList', () => ({
  TaskList: () => null,
}))
vi.mock('../../../../src/components/home/Insights', () => ({
  Insights: () => <div>Insights view</div>,
}))
vi.mock('../../../../src/components/home/ScheduledView', () => ({
  ScheduledView: () => <div>Scheduled view</div>,
}))
vi.mock('../../../../src/components/home/InsightsBar', () => ({
  InsightsBar: () => <div>Insights window</div>,
}))

import { renderUnderTopBar } from './home/top-bar-host'
import { HomeScreen } from '../../../../src/components/home/HomeScreen'
import { HomeBadge } from '../../../../src/components/AppShellParts'
import { useHomeFeedStore } from '../../../../src/stores/home-feed.store'
import { useHomeView } from '../../../../src/components/home/home-view'
import { useDeskSelection } from '../../../../src/components/home/desk-selection'
import { useDismissalsStore } from '../../../../src/home/dismissals'
import { useDeskFilter } from '../../../../src/components/home/desk-filter'
import { useStartWorkStore } from '../../../../src/components/home/start-work'
import { useFocusStore } from '../../../../src/home/focus-store'
import { useSessionStore } from '../../../../src/stores/session.store'
import { useExtensionRegistry } from '../../../../src/extensions/registry'

const NOW = Date.now()

const REVIEW_ASK: HomeAsk & { source: string } = {
  id: '',
  kind: 'review',
  title: 'Review requested',
  detail: 'Add offline cache',
  facts: [],
  workKey: null,
  since: isoMinutesBefore(NOW, 30),
  actions: [{ id: 'start-review', label: 'Start review', primary: true }],
  open: { command: 'open' },
  source: 'git-integration',
}

const homeFeedAsk = (patch: Partial<HomeAsk> & { id: string }): HomeAsk & { source: string } => ({
  ...REVIEW_ASK,
  ...patch,
})

const asking = (): SessionFacts =>
  fact({
    sessionId: 'a',
    state: 'awaiting-input',
    lastActivityAt: NOW - 4 * 60_000,
    choicePrompt: {
      question: 'Run the migration against staging?',
      options: [
        { number: 1, label: 'Yes' },
        { number: 2, label: 'No, stop here' },
      ],
    } as SessionFacts['choicePrompt'],
  })

let input: Mock<(sessionId: string, data: string) => void>

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  state.facts = []
  state.threads = []
  state.tickets = []
  useDeskFilter.getState().clear()
  input = vi.fn()
  installElectronApi({
    terminal: { input },
    attention: {
      measures: vi.fn().mockResolvedValue({ data: { waitedOnYouToday: 14 } }),
    } as never,
  })
  useHomeFeedStore.setState({ asks: [], facets: [], measures: [], focus: [] })
  useHomeView.setState({ view: 'desk' })
  useDeskSelection.setState({ selectedThreadKey: null, openThreadKey: null })
  useDismissalsStore.setState({ entries: {} })
  useStartWorkStore.setState({ open: false })
  useFocusStore.setState({ days: {} })
  resetStore(useExtensionRegistry)
  useSessionStore.setState({
    getTerminalInstance: () =>
      ({ readVisibleRows: () => ['Do you want to run it?', '❯ 1. Yes', '', ''] }) as never,
  })
})

const home = () => screen.getByRole('region', { name: 'Home' })
const askRows = () =>
  within(screen.getByRole('region', { name: 'Needs you' })).getAllByRole('listitem')

const recordUse = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/usage/record', () => ({ recordUse }))

describe('HomeScreen — New chat', () => {
  it('starts a new chat from the header button left of Start work', async () => {
    const user = userEvent.setup()
    renderUnderTopBar(<HomeScreen />)
    const newChat = screen.getByRole('button', { name: 'New chat ⌘⌥N' })
    const startWork = screen.getAllByRole('button', { name: /Start work/ })[0]
    expect(newChat.compareDocumentPosition(startWork)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    await user.click(newChat)
    expect(startChat).toHaveBeenCalledOnce()
  })
})

describe('HomeScreen — keys — search', () => {
  it('moves focus to the search field on Command K', async () => {
    const user = userEvent.setup()
    renderUnderTopBar(<HomeScreen />)
    expect(home().matches(':focus-within')).toBe(true)
    await user.keyboard('{Meta>}k{/Meta}')
    expect(screen.getByRole('searchbox', { name: 'Search work' }).matches(':focus')).toBe(true)
  })

  it('invites a search or a prompt in words that fit the field', () => {
    renderUnderTopBar(<HomeScreen />)
    expect(screen.getByPlaceholderText('Search tasks, or type to start work')).toBeTruthy()
  })
})

const bareThread = {
  sessions: [],
  facets: [],
  archived: false,
  state: 'running',
  lanes: [],
}
describe('HomeScreen — Desk and Insights', () => {
  it('shows Insights in place of the Desk, and G then D brings the Desk back', async () => {
    const user = userEvent.setup()
    useHomeFeedStore.setState({ asks: [homeFeedAsk({ id: 'r1' })] })
    renderUnderTopBar(<HomeScreen />)
    await user.click(screen.getByRole('radio', { name: 'Insights' }))
    expect(await screen.findByText('Insights view')).toBeTruthy()
    expect(screen.getByText('Insights window')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Start work/ })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull()
    await user.keyboard('g')
    await user.keyboard('d')
    expect(screen.queryByText('Insights view')).toBeNull()
    expect(askRows()).toHaveLength(1)
  })
})

describe('HomeScreen — Scheduled', () => {
  it('shows the Scheduled view from its segment and from G then S', async () => {
    const user = userEvent.setup()
    renderUnderTopBar(<HomeScreen />)
    await user.click(screen.getByRole('radio', { name: 'Scheduled' }))
    expect(await screen.findByText('Scheduled view')).toBeTruthy()
    expect(screen.queryByRole('searchbox', { name: 'Search work' })).toBeNull()
    await user.keyboard('g')
    await user.keyboard('d')
    expect(screen.queryByText('Scheduled view')).toBeNull()
    await user.keyboard('g')
    await user.keyboard('s')
    expect(await screen.findByText('Scheduled view')).toBeTruthy()
  })

  it('opens Start work for a new scheduled run on a repeat from the header', async () => {
    const user = userEvent.setup()
    useHomeView.setState({ view: 'scheduled' })
    renderUnderTopBar(<HomeScreen />)
    await user.click(screen.getByRole('button', { name: 'New scheduled run' }))
    expect(useStartWorkStore.getState()).toMatchObject({ open: true, repeat: true, editing: null })
  })
})

describe('HomeBadge', () => {
  it('counts every ask waiting on you, from core and from extensions', () => {
    state.facts = [asking()]
    useHomeFeedStore.setState({ asks: [homeFeedAsk({ id: 'r1' })] })
    useExtensionRegistry.getState().registerGlobalTab({
      id: 'core.home',
      label: 'Home',
      icon: null,
      component: () => null,
    })
    render(<HomeBadge />)
    const tab = useExtensionRegistry.getState().globalTabs.get('core.home')
    expect(tab?.badge).toBe(2)
    expect(tab?.badgeLabel).toBe('2 need you')
  })
})

const searchFor = async (user: ReturnType<typeof userEvent.setup>, text: string) => {
  const searchbox = screen.getByRole('searchbox', { name: 'Search work' })
  await user.clear(searchbox)
  await user.type(searchbox, text)
}

describe('HomeScreen — search', () => {
  it('narrows the band to the asks that match what was typed', async () => {
    const user = userEvent.setup()
    useHomeFeedStore.setState({
      asks: [
        homeFeedAsk({ id: 'r1' }),
        homeFeedAsk({ id: 'r2', detail: 'Fix the tests', title: 'Check failed' }),
      ],
    })
    renderUnderTopBar(<HomeScreen />)
    await searchFor(user, 'offline')
    expect(askRows()).toHaveLength(1)
    expect(screen.getByText('Add offline cache')).toBeTruthy()
  })
})

function seedRateMatches(): void {
  state.threads = [
    {
      ...bareThread,
      key: 't1',
      title: 'Rate limit',
      ticketKey: 'TAV-31',
      lanes: [{ repoName: 'cli', branch: 'rl' }],
    },
  ]
  state.facts = [fact({ sessionId: 's9', name: 'rate shell', branch: 'rl' })]
  state.tickets = [{ key: 'TAV-40', title: 'Rate card', tracker: 'linear' }]
}

const pickResult = async (user: ReturnType<typeof userEvent.setup>, name: RegExp) => {
  const results = within(screen.getByRole('listbox', { name: 'Search results' }))
  await user.click(results.getByRole('button', { name }))
}

describe('HomeScreen — search results', () => {
  it('opens a matching session in its terminal', async () => {
    const user = userEvent.setup()
    seedRateMatches()
    renderUnderTopBar(<HomeScreen />)
    await searchFor(user, 'rate')
    await pickResult(user, /rate shell/)
    expect(reveal).toHaveBeenCalledWith('s9')
  })

  it('opens a matching thread on the Desk', async () => {
    const user = userEvent.setup()
    seedRateMatches()
    renderUnderTopBar(<HomeScreen />)
    await searchFor(user, 'rate')
    await pickResult(user, /Rate limit/)
    expect(useDeskSelection.getState().openThreadKey).toBe('t1')
  })

  it('starts work on a matching ticket', async () => {
    const user = userEvent.setup()
    seedRateMatches()
    renderUnderTopBar(<HomeScreen />)
    await searchFor(user, 'rate')
    await pickResult(user, /Rate card/)
    expect(useStartWorkStore.getState().prefill).toBe('TAV-40')
  })
})

describe('HomeScreen — search results, continued', () => {
  it('leaves out a ticket a thread already covers', async () => {
    const user = userEvent.setup()
    state.threads = [{ ...bareThread, key: 't1', title: 'Rate limit', ticketKey: 'TAV-31' }]
    state.tickets = [{ key: 'TAV-31', title: 'Rate limit ticket', tracker: 'linear' }]
    renderUnderTopBar(<HomeScreen />)
    await searchFor(user, 'rate')
    expect(screen.queryByRole('button', { name: /Rate limit ticket/ })).toBeNull()
  })

  it('offers Start work on the text as the last row, and Enter takes it when nothing matches', async () => {
    const user = userEvent.setup()
    renderUnderTopBar(<HomeScreen />)
    await searchFor(user, 'zzz nothing')
    await user.type(screen.getByRole('searchbox', { name: 'Search work' }), '{Enter}')
    expect(useStartWorkStore.getState().open).toBe(true)
    expect(useStartWorkStore.getState().prefill).toBe('zzz nothing')
  })
})

// Home loads lazily, so it can mount after the person has already reached for a menu.
const outsideHome: HTMLElement[] = []

afterEach(() => {
  outsideHome.splice(0).forEach((element) => element.remove())
})

function focusedOutside(attributes: Record<string, string>): HTMLElement {
  const button = Object.assign(document.createElement('button'), { textContent: 'Display' })
  for (const [name, value] of Object.entries(attributes)) button.setAttribute(name, value)
  document.body.append(button)
  outsideHome.push(button)
  button.focus()
  return button
}

describe('focus when Home mounts', () => {
  it('takes focus from a plain button, so its keys work at once', () => {
    focusedOutside({})
    renderUnderTopBar(<HomeScreen />)
    expect(home().matches(':focus')).toBe(true)
  })

  it('leaves focus on a menu button', () => {
    const trigger = focusedOutside({ 'aria-haspopup': 'menu' })
    renderUnderTopBar(<HomeScreen />)
    expect(trigger.matches(':focus')).toBe(true)
  })
})

describe('focus when Home mounts inside a popover', () => {
  it('leaves focus inside an open popover', () => {
    const surface = document.createElement('div')
    surface.setAttribute('popover', 'auto')
    // jsdom has no showPopover() and hides a closed popover, whose content cannot take focus.
    surface.style.display = 'block'
    document.body.append(surface)
    outsideHome.push(surface)
    const item = document.createElement('button')
    surface.append(item)
    item.focus()
    renderUnderTopBar(<HomeScreen />)
    expect(item.matches(':focus')).toBe(true)
  })
})
