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
}))
const answer = vi.hoisted(() => vi.fn(() => true))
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
vi.mock('../../../../src/terminal/session-controller', () => ({ answerChoice: answer }))
vi.mock('../../../../src/terminal/navigate-to-session', () => ({ revealSession: vi.fn() }))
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

describe('HomeScreen — one search', () => {
  it('draws no search field, since the top bar holds the one search', () => {
    renderUnderTopBar(<HomeScreen />)
    expect(screen.queryByPlaceholderText('Search tasks, or type to start work')).toBeNull()
    expect(screen.queryByRole('searchbox', { name: 'Search work' })).toBeNull()
  })
})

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

describe('HomeScreen — Today', () => {
  it('closes an open task page when Today is chosen', async () => {
    const user = userEvent.setup()
    useDeskSelection.setState({ openThreadKey: 'task-1' })
    renderUnderTopBar(<HomeScreen />)
    await user.click(screen.getByRole('radio', { name: 'Today' }))
    expect(useDeskSelection.getState().openThreadKey).toBeNull()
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
