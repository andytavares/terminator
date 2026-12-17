import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fact } from '../sidebar/fixtures/facts'
import type { SessionFacts } from '../../../../src/sidebar/session-facts'

const state = vi.hoisted(() => ({ facts: [] as SessionFacts[], threads: [] as unknown[] }))
const navigate = vi.hoisted(() => vi.fn())
const startScratch = vi.hoisted(() => vi.fn())
const closeFromFacts = vi.hoisted(() => vi.fn())

vi.mock('../../../../src/components/session/useSessionFacts', () => ({
  useSessionFacts: () => state.facts,
  useIssue: () => undefined,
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
vi.mock('../../../../src/components/session/LivePreview', () => ({
  LivePreview: ({ sessionId }: { sessionId: string }) => (
    <div data-testid={`preview-${sessionId}`} />
  ),
}))
vi.mock('../../../../src/terminal/navigate-to-session', () => ({
  revealSession: navigate,
}))
vi.mock('../../../../src/terminal/start-session', () => ({
  resumeSession: vi.fn(),
  startScratchSession: startScratch,
  startSessionInBranch: vi.fn(),
}))
vi.mock('../../../../src/terminal/close-session', () => ({
  closeSessionFromFacts: closeFromFacts,
}))

vi.mock('../../../../src/components/session/SessionLinkDialog', () => ({
  SessionLinkDialog: ({ facts, onClose }: { facts: { name: string }; onClose: () => void }) => (
    <div role="dialog" aria-label={`Link ${facts.name}`}>
      <button type="button" onClick={onClose}>
        Close link
      </button>
    </div>
  ),
}))

import { OverviewScreen } from '../../../../src/components/overview/OverviewScreen'
import { TopBarHost } from '../shell/top-bar-host'
import { useSessionRecordsStore } from '../../../../src/stores/session-records.store'
import { useMetricsStore } from '../../../../src/stores/metrics.store'
import { useExtensionRegistry } from '../../../../src/extensions/registry'
import { resetStore } from '../../../../../test-support/src/renderer-stores'

// The real metrics store polls these; the wall shows what it holds.
const metricsApi = {
  getPids: vi.fn(),
  getSystem: vi.fn(),
  getProcesses: vi.fn(),
}
const setDescription = vi.fn(async () => ({ data: null }))

beforeEach(() => {
  state.threads = []
})

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  metricsApi.getPids.mockResolvedValue({ data: [{ sessionId: 'b', pid: 42 }] })
  metricsApi.getSystem.mockResolvedValue({ error: 'not measured' })
  metricsApi.getProcesses.mockResolvedValue({
    data: [{ pid: 42, cpuPercent: 12.5, rssBytes: 1_048_576 }],
  })
  vi.stubGlobal('electronAPI', { metrics: metricsApi, sessionRecords: { setDescription } })
  resetStore(useSessionRecordsStore)
  useMetricsStore.setState(useMetricsStore.getInitialState(), true)
  useExtensionRegistry.setState(useExtensionRegistry.getInitialState(), true)
  state.facts = [
    fact({ sessionId: 'a', name: 'claude', state: 'awaiting-input', lastActivityAt: 2 }),
    fact({ sessionId: 'b', name: 'vitest', state: 'working', lastActivityAt: 5 }),
    fact({ sessionId: 'c', name: 'zsh', state: 'idle', description: 'Ghostty keybinds' }),
    fact({
      sessionId: 'x',
      name: 'gone',
      isClosed: true,
      state: 'exited',
      closedAt: '2026-09-15T00:00:00.000Z',
    }),
  ]
})

const renderWall = () => render(<OverviewScreen />, { wrapper: TopBarHost })

const tiles = () => screen.getAllByRole('article')

const overviewTileOf = (name: string) =>
  tiles().find((t) => t.getAttribute('aria-label')?.endsWith(name))!

describe('OverviewScreen — the Monitor wall', () => {
  it('draws every open session as a tile, and no closed history', () => {
    renderWall()
    expect(tiles().map((t) => t.getAttribute('aria-label'))).toEqual([
      'Personal / terminator / main, claude',
      'Personal / terminator / main, vitest',
      'Personal / terminator / main, zsh',
    ])
  })

  it('by state, pins sessions that need you in a band, double width, before everything else', () => {
    localStorage.setItem(
      'terminator.wall.prefs',
      JSON.stringify({ size: 'm', pinNeeds: true, thenBy: 'state' })
    )
    renderWall()
    const heading = screen.getByRole('heading', { name: 'Needs you' })
    expect(heading.style.order).toBe('0')
    const needs = tiles().find((t) => t.getAttribute('aria-label')?.endsWith('claude'))!
    expect(needs.style.gridColumn).toBe('span 2')
    expect(screen.getByRole('heading', { name: 'Everything else' }).style.order).toBe('2')
  })

  it('draws no band when nothing needs you', () => {
    state.facts = state.facts.filter((f) => f.state !== 'awaiting-input')
    renderWall()
    expect(screen.queryByRole('heading', { name: 'Needs you' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Everything else' })).toBeNull()
  })
})

describe('OverviewScreen — the Monitor wall — keeps every tile in one grid, so a state change moves a tile without remounting it', () => {
  it('keeps every tile in one grid, so a state change moves a tile without remounting it', () => {
    const { rerender } = renderWall()
    const grid = screen.getByRole('group', { name: 'Terminals' })
    // eslint-disable-next-line testing-library/no-node-access -- the claim is that each tile is a direct child of the one grid
    expect(tiles().every((t) => t.parentElement === grid)).toBe(true)
    const preview = screen.getByTestId('preview-b')
    state.facts = state.facts.map((f) =>
      f.sessionId === 'b' ? { ...f, state: 'awaiting-input' as const } : f
    )
    rerender(<OverviewScreen />)
    expect(screen.getByTestId('preview-b')).toBe(preview)
    const moved = tiles().find((t) => t.getAttribute('aria-label')?.endsWith('vitest'))!
    expect(moved.getAttribute('data-band')).toBe('needs')
  })

  it('stops pinning when the switch is turned off, and remembers it', async () => {
    const user = userEvent.setup()
    renderWall()
    const pin = screen.getByRole('switch', { name: 'Pin sessions that need you' })
    expect(pin.getAttribute('aria-checked')).toBe('true')
    await user.click(pin)
    expect(screen.queryByRole('heading', { name: 'Needs you' })).toBeNull()
    expect(JSON.parse(localStorage.getItem('terminator.wall.prefs')!).pinNeeds).toBe(false)
  })
})

describe('OverviewScreen — the Monitor wall — changes tile size and remembers it', () => {
  it('changes tile size and remembers it', async () => {
    const user = userEvent.setup()
    renderWall()
    const sizes = screen.getByRole('radiogroup', { name: 'Tile size' })
    expect(within(sizes).getByRole('radio', { name: 'Medium' }).getAttribute('aria-checked')).toBe(
      'true'
    )
    await user.click(within(sizes).getByRole('radio', { name: 'Large' }))
    expect(screen.getByRole('group', { name: 'Terminals' }).getAttribute('data-size')).toBe('l')
    expect(JSON.parse(localStorage.getItem('terminator.wall.prefs')!).size).toBe('l')
  })
})

describe('OverviewScreen — the Monitor wall — order', () => {
  it('orders the rest as chosen and remembers it', async () => {
    const user = userEvent.setup()
    state.facts = state.facts.map((f) => (f.sessionId === 'c' ? { ...f, lastAttendedAt: 10 } : f))
    renderWall()
    const tileOrder = (name: string) => Number(overviewTileOf(name).style.order)
    // By state the working vitest comes before the idle zsh.
    expect(tileOrder('vitest')).toBeLessThan(tileOrder('zsh'))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Then by' }), 'Recently opened')
    expect(tileOrder('zsh')).toBeLessThan(tileOrder('vitest'))
    expect(JSON.parse(localStorage.getItem('terminator.wall.prefs')!).thenBy).toBe('recent')
  })

  it('opens a saved arrangement', () => {
    localStorage.setItem(
      'terminator.wall.prefs',
      JSON.stringify({ size: 's', pinNeeds: false, thenBy: 'state' })
    )
    renderWall()
    expect(screen.getByRole('group', { name: 'Terminals' }).getAttribute('data-size')).toBe('s')
    expect(screen.queryByRole('heading', { name: 'Needs you' })).toBeNull()
  })
})

describe('OverviewScreen — the Monitor wall — filters tiles by what is typed', () => {
  it('filters tiles by what is typed', async () => {
    const user = userEvent.setup()
    renderWall()
    await user.type(screen.getByRole('searchbox', { name: 'Filter sessions' }), 'ghostty')
    expect(tiles()).toHaveLength(1)
    expect(tiles()[0].getAttribute('aria-label')).toContain('zsh')
  })

  it('says when nothing matches the filter, and clears it', async () => {
    const user = userEvent.setup()
    renderWall()
    const search = screen.getByRole('searchbox', { name: 'Filter sessions' }) as HTMLInputElement
    await user.type(search, 'nothing like this')
    expect(screen.getByText('No sessions match')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(search.value).toBe('')
  })

  it('opens a session from its tile', async () => {
    const user = userEvent.setup()
    renderWall()
    await user.click(screen.getByRole('button', { name: 'Open zsh' }))
    expect(navigate).toHaveBeenCalledWith('c')
  })
})

describe('OverviewScreen — the Monitor wall — saves a description typed on a tile', () => {
  it('saves a description typed on a tile', async () => {
    const user = userEvent.setup()
    renderWall()
    const box = within(overviewTileOf('claude')).getByRole('textbox', {
      name: 'What is this session doing?',
    })
    await user.type(box, 'Session home view{Enter}')
    expect(setDescription).toHaveBeenCalledWith({
      session: state.facts[0].snapshot,
      description: 'Session home view',
    })
  })

  it('shows the process load of each session on the wall', async () => {
    renderWall()
    expect(await within(overviewTileOf('vitest')).findByText(/12\.5%/)).toBeTruthy()
    expect(useMetricsStore.getState().processesBySessionId.has('a')).toBe(false)
  })
})

describe('OverviewScreen — the Monitor wall — when the pid lookup fails', () => {
  it.each([
    ['rejects', () => metricsApi.getPids.mockRejectedValue(new Error('gone'))],
    ['reports an error', () => metricsApi.getPids.mockResolvedValue({ error: 'nope' })],
  ])('shows no load when the pid lookup %s', async (_case, failLookup) => {
    failLookup()
    renderWall()
    await act(async () => {})
    expect(useMetricsStore.getState().pollingActive).toBe(true)
    expect(metricsApi.getProcesses).not.toHaveBeenCalled()
    expect(overviewTileOf('vitest').textContent).not.toContain('%')
  })
})

describe('OverviewScreen — the Monitor wall — closing it, and with nothing open', () => {
  it('stops polling when the wall closes', async () => {
    const { unmount } = renderWall()
    await act(async () => {})
    unmount()
    expect(useMetricsStore.getState().pollingActive).toBe(false)
    expect(useMetricsStore.getState().processesBySessionId.size).toBe(0)
  })

  it('says no terminals are open, and offers the way to them', async () => {
    const user = userEvent.setup()
    state.facts = []
    useExtensionRegistry.getState().setActiveGlobalTab('core.overview')
    renderWall()
    await act(async () => {})
    expect(screen.getByText('No terminals are open')).toBeTruthy()
    expect(metricsApi.getPids).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Go to terminals' }))
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBeNull()
  })
})

describe('OverviewScreen — the Monitor wall — opens the link dialog for a session, and closes it', () => {
  it('opens the link dialog for a session, and closes it', async () => {
    const user = userEvent.setup()
    renderWall()
    const host = tiles().find((t) => t.getAttribute('aria-label')?.endsWith('claude'))!
    await user.click(within(host).getByRole('button', { name: 'Link a ticket' }))
    expect(screen.getByRole('dialog', { name: 'Link claude' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Close link' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  // Starting work and ending it both belong where the work is shown, not only
  // in the sidebar.
  it('starts a scratch terminal from its bar', async () => {
    const user = userEvent.setup()
    renderWall()
    await user.click(screen.getByRole('button', { name: 'New terminal' }))
    await user.click(screen.getByRole('menuitem', { name: 'New scratch terminal' }))
    expect(startScratch).toHaveBeenCalled()
  })

  it('ends a session from its tile', async () => {
    const user = userEvent.setup()
    renderWall()
    await user.click(within(overviewTileOf('zsh')).getByRole('button', { name: /^Close / }))
    expect(closeFromFacts).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'c' }))
  })
})

describe('OverviewScreen — starting and resuming from the wall', () => {
  it('starts a terminal in a branch from its bar', async () => {
    const user = userEvent.setup()
    const { useWorkspaceStore } = await import('../../../../src/stores/workspace.store')
    const { startSessionInBranch } = await import('../../../../src/terminal/start-session')
    const { workspaceFixture: workspaceOf, projectFixture: projectOf } =
      await import('../../../../../test-support/src/renderer-stores')
    useWorkspaceStore.setState({
      workspaces: [workspaceOf({ id: 'w1', name: 'repo' })],
      projectsByWorkspaceId: new Map([
        ['w1', [projectOf({ id: 'p1', workspaceId: 'w1', name: 'main' })]],
      ]),
    })
    renderWall()
    await user.click(screen.getByRole('button', { name: 'New terminal' }))
    await user.click(screen.getByRole('menuitem', { name: 'New terminal in repo / main' }))
    expect(startSessionInBranch).toHaveBeenCalledWith('p1')
  })
})

describe('OverviewScreen — starting and resuming from the wall — resumes a stopped session whose conversation is still there', () => {
  it('resumes a stopped session whose conversation is still there', async () => {
    const user = userEvent.setup()
    const { resumeSession } = await import('../../../../src/terminal/start-session')
    const stopped = fact({
      sessionId: 'r',
      name: 'claude',
      state: 'exited',
      agent: {
        agentId: 'claude',
        transport: 'tui',
        sessionId: 'conv-1',
        transcriptPath: '/t/c.jsonl',
        cwd: '/code/repo',
        branch: null,
        capturedAt: '2026-09-15T18:00:00.000Z',
      },
      resumable: true,
    })
    state.facts = [stopped]
    renderWall()
    await user.click(screen.getByRole('button', { name: 'Resume claude' }))
    expect(resumeSession).toHaveBeenCalledWith(stopped)
  })
})

describe('OverviewScreen — ordered by task', () => {
  it('bands the tiles under their task, and puts the terminal that asks first and wide', () => {
    state.threads = [
      {
        taskId: 'task-1',
        archived: false,
        title: 'Login rework',
        sessions: state.facts.filter((f) => f.sessionId === 'c'),
      },
    ]
    renderWall()
    const band = screen.getByRole('heading', { name: /Login rework/ })
    expect(band.textContent).toContain('1 workspace · 1 terminal')
    expect(Number(band.style.order)).toBeLessThan(Number(overviewTileOf('zsh').style.order))
    const loose = screen.getByRole('heading', { name: /Not in a task/ })
    const asking = overviewTileOf('claude')
    expect(Number(loose.style.order)).toBeLessThan(Number(asking.style.order))
    expect(Number(asking.style.order)).toBeLessThan(Number(overviewTileOf('vitest').style.order))
    expect(asking.style.gridColumn).toBe('span 2')
    expect(screen.queryByRole('heading', { name: 'Needs you' })).toBeNull()
  })
})

describe('OverviewScreen — headline and tile header', () => {
  it('states how many terminals are live and how many ask', () => {
    renderWall()
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('3 terminals. 1 asks you.')
  })

  it('names the task a terminal works on in its tile header', () => {
    state.threads = [
      {
        taskId: 'task-1',
        archived: false,
        title: 'Login rework',
        sessions: state.facts.filter((f) => f.sessionId === 'c'),
      },
    ]
    renderWall()
    expect(within(overviewTileOf('zsh')).getByText('Login rework')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      '3 terminals in 1 task. 1 asks you.'
    )
  })
})

describe('OverviewScreen — top bar', () => {
  it('puts New terminal and the arrangement controls in the top bar actions', () => {
    renderWall()
    const actions = screen.getByRole('group', { name: 'Top bar actions' })
    expect(within(actions).getByRole('button', { name: 'New terminal' })).toBeTruthy()
    expect(within(actions).getByRole('radiogroup', { name: 'Tile size' })).toBeTruthy()
    expect(within(actions).getByRole('combobox', { name: 'Then by' })).toBeTruthy()
  })
})
