import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThreadDrawer } from '../../../../src/components/home/ThreadDrawer'
import { useDeskSelection } from '../../../../src/components/home/desk-selection'
import { useHomeFeedStore } from '../../../../src/stores/home-feed.store'
import { useIntegrationsStore } from '../../../../src/stores/integrations.store'
import { resumableSessionOf } from '../../../../src/components/home/thread-actions'
import { useParkedThreads } from '../../../../src/components/home/parked-threads'
import { installElectronApi } from '../../../../../test-support/src/electron-api'
import { FACETS, FACTS, seedDesk, ticket } from '../home/desk-world'
import { fact } from '../sidebar/fixtures/facts'
import type { SessionFacts } from '../../../../src/sidebar/session-facts'

const spies = vi.hoisted(() => ({
  open: vi.fn(),
  resume: vi.fn(),
  startWork: vi.fn(),
  facts: [] as SessionFacts[],
}))
vi.mock('../../../../src/components/session/LivePreview', () => ({
  LivePreview: function StubPreview({ sessionId }: { sessionId: string }) {
    return <div data-testid={`preview-${sessionId}`} />
  },
}))
vi.mock('../../../../src/components/session/useSessionFacts', () => ({
  useSessionFacts: () => spies.facts,
}))
vi.mock('../../../../src/components/session/session-actions', () => ({
  SESSION_ACTIONS: { onOpen: spies.open, onResume: spies.resume },
}))
vi.mock('../../../../src/components/home/start-work', () => ({ startWork: spies.startWork }))

const summaryGet = vi.fn()
const usageGet = vi.fn()
const openExternal = vi.fn()

function resetDrawerWorld(): void {
  localStorage.clear()
  spies.facts = FACTS
  seedDesk()
  useDeskSelection.setState({ selectedThreadKey: null, openThreadKey: null, groupBy: 'move' })
  useDeskSelection.setState({ expandedGroupIds: [] })
  useParkedThreads.setState({ keys: [] })
}

beforeEach(() => {
  vi.clearAllMocks()
  resetDrawerWorld()
  summaryGet.mockResolvedValue({ text: 'Two agents are on this.', generatedAt: 'now' })
  usageGet.mockResolvedValue({ data: { sessions: [], totals: {} } })
  installElectronApi({
    homeThreadSummary: { get: summaryGet },
    agentUsage: { get: usageGet },
    shell: { openExternal },
  })
})

function openDrawerFor(facts: SessionFacts[], threadKey: string): void {
  spies.facts = facts
  useDeskSelection.getState().openThread(threadKey)
}

const terminalBox = () => screen.getByRole('button', { name: /terminal full size$/ })

const OPEN_SESSION = {
  sessionId: 's9',
  branch: 'tav-20',
  projectId: 'p20',
  workItem: ticket('TAV-20'),
}

const recordUse = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/usage/record', () => ({ recordUse }))

describe('ThreadDrawer terminal section', () => {
  it("shows the lead agent session's live terminal and opens it on click", async () => {
    const agent = {
      agentId: 'claude',
      transport: 'tui',
      sessionId: 'agent-1',
      transcriptPath: '/t.jsonl',
      cwd: '/repos/terminator',
      capturedAt: 'now',
    } as SessionFacts['agent']
    openDrawerFor([fact({ ...OPEN_SESSION, agent })], 'linear:TAV-20')
    render(<ThreadDrawer />)
    expect(screen.getByText('LIVE TERMINAL · claude')).toBeTruthy()
    expect(screen.getByTestId('preview-s9')).toBeTruthy()
    expect(screen.getByText('Click the terminal to open it full size.')).toBeTruthy()
    await userEvent.click(terminalBox())
    expect(spies.open.mock.calls.map(([id]) => id)).toContain('s9')
  })
})

describe('ThreadDrawer terminal section — the keyboard', () => {
  it('opens the terminal on Enter from the terminal box', async () => {
    const user = userEvent.setup()
    openDrawerFor([fact({ ...OPEN_SESSION })], 'linear:TAV-20')
    render(<ThreadDrawer />)
    terminalBox().focus()
    expect(terminalBox().matches(':focus')).toBe(true)
    await user.keyboard('{Enter}')
    expect(spies.open.mock.calls.map(([id]) => id)).toContain('s9')
  })
})

describe('ThreadDrawer terminal section — the name', () => {
  it('names a shell session by its shell basename', () => {
    openDrawerFor([fact({ ...OPEN_SESSION, shell: '/bin/zsh' })], 'linear:TAV-20')
    render(<ThreadDrawer />)
    expect(screen.getByText('LIVE TERMINAL · zsh')).toBeTruthy()
  })
})

describe('ThreadDrawer terminal section lifecycle', () => {
  it('shows no terminal section when every session is closed', () => {
    openDrawerFor([fact({ ...OPEN_SESSION, isClosed: true })], 'linear:TAV-20')
    render(<ThreadDrawer />)
    expect(screen.queryByTestId('preview-s9')).toBeNull()
    expect(screen.queryByText(/^LIVE TERMINAL/)).toBeNull()
  })
})

describe('ThreadDrawer outputs', () => {
  it('shows a chip for each link a facet publishes and opens its address', async () => {
    const user = userEvent.setup()
    const url = 'https://claude.ai/artifact/abc'
    useHomeFeedStore.setState({
      facets: [
        ...FACETS,
        {
          ...FACETS[0],
          source: 'foundry',
          kind: 'order',
          links: [{ label: 'Open artifact', url }],
        },
      ],
    })
    openDrawerFor([fact({ ...OPEN_SESSION })], 'linear:TAV-20')
    render(<ThreadDrawer />)
    const outputs = within(screen.getByRole('group', { name: 'Outputs' }))
    await user.click(outputs.getByRole('button', { name: 'Open artifact' }))
    expect(openExternal).toHaveBeenCalledWith(url)
    expect(recordUse).toHaveBeenCalledWith('core.home.task-output', 'click')
  })
})

describe('ThreadDrawer outputs — every pull request', () => {
  it('lists every pull request of the task, then its ticket, as chips and in the section', () => {
    useHomeFeedStore.setState({
      facets: [
        ...FACETS,
        {
          ...FACETS[0],
          line: '#465 merged',
          url: 'https://github.com/o/api/pull/465',
          checks: [{ name: 'Lint', state: 'passed' }],
        },
      ],
    })
    openDrawerFor([fact({ ...OPEN_SESSION })], 'linear:TAV-20')
    render(<ThreadDrawer />)
    const outputs = within(screen.getByRole('group', { name: 'Outputs' }))
    expect(screen.getByText('Outputs · 3')).toBeTruthy()
    expect(outputs.getAllByRole('button').map((chip) => chip.textContent)).toEqual([
      '#275 r · checks failing',
      '#465 api · merged',
      'Open in Linear',
    ])
    expect(screen.getByText('PULL REQUESTS · 2')).toBeTruthy()
    expect(screen.getByText('End-to-end tests')).toBeTruthy()
    expect(screen.getByText('Lint')).toBeTruthy()
  })
})

describe('ThreadDrawer outputs — recorded by an agent', () => {
  it("shows a session's recorded page and drops a recorded pull request a facet already shows", () => {
    const outputs = [
      { kind: 'page' as const, label: 'plan.html', url: 'https://claude.ai/artifact/plan' },
      { kind: 'pull-request' as const, label: 'r#275', url: 'https://github.com/o/r/pull/275' },
    ]
    openDrawerFor([fact({ ...OPEN_SESSION, outputs })], 'linear:TAV-20')
    render(<ThreadDrawer />)
    const chips = within(screen.getByRole('group', { name: 'Outputs' })).getAllByRole('button')
    expect(chips.map((chip) => chip.textContent)).toEqual([
      '#275 r · checks failing',
      'plan.html',
      'Open in Linear',
    ])
  })
})

describe('ThreadDrawer outputs — none', () => {
  it('says how outputs appear when the task has none', () => {
    useIntegrationsStore.setState({ issuesByKey: new Map() })
    useHomeFeedStore.setState({ facets: [] })
    openDrawerFor(
      [fact({ ...OPEN_SESSION, state: 'working', lastActivityAt: Date.now() })],
      'linear:TAV-20'
    )
    render(<ThreadDrawer />)
    expect(screen.getByText('Outputs · 0')).toBeTruthy()
    expect(
      screen.getByText("Pull requests and pages this task's agents make show here.")
    ).toBeTruthy()
  })
})

const RESUMABLE_AGENT = {
  agentId: 'claude',
  transport: 'tui',
  sessionId: '0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d',
  transcriptPath: '/t.jsonl',
  cwd: '/repos/terminator',
  capturedAt: 'now',
} as SessionFacts['agent']

const PULL_REQUEST_ONLY_KEY = '/repos/terminator#tav-14'

describe('ThreadDrawer primary button', () => {
  it('reads Open terminal and reveals the open session', async () => {
    openDrawerFor([fact({ ...OPEN_SESSION })], 'linear:TAV-20')
    render(<ThreadDrawer />)
    await userEvent.click(screen.getByRole('button', { name: 'Open terminal' }))
    expect(spies.open).toHaveBeenCalledWith('s9')
  })

  it('reads New terminal and starts work on the lane branch when there is no session', async () => {
    spies.startWork.mockResolvedValue(null)
    openDrawerFor([], PULL_REQUEST_ONLY_KEY)
    render(<ThreadDrawer />)
    const [headerButton] = screen.getAllByRole('button', { name: 'New terminal' })
    await userEvent.click(headerButton)
    expect(spies.startWork).toHaveBeenCalledWith({
      kind: 'branch',
      branch: 'tav-14',
      workspace: expect.objectContaining({ folderPath: '/repos/terminator' }),
      runAs: 'terminal',
    })
  })
})

describe('ThreadDrawer primary button — an ended session', () => {
  it('reads Resume session and resumes the ended session when none is open', async () => {
    const stopped = fact({
      ...OPEN_SESSION,
      isClosed: true,
      state: 'exited',
      resumable: true,
      agent: RESUMABLE_AGENT,
      snapshot: { ...fact().snapshot, sessionId: 's9', projectId: 'p20' },
    })
    openDrawerFor([stopped], 'linear:TAV-20')
    render(<ThreadDrawer />)
    await userEvent.click(screen.getByRole('button', { name: 'Resume session' }))
    expect(spies.resume).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 's9' }))
  })
})

describe('ThreadDrawer lane rows', () => {
  it('shows New terminal on a lane that has no session', () => {
    openDrawerFor([], PULL_REQUEST_ONLY_KEY)
    render(<ThreadDrawer />)
    const lane = screen.getByRole('listitem', { name: 'tav-14 lane' })
    expect(within(lane).getByRole('button', { name: 'New terminal' })).toBeTruthy()
  })
})

describe('resumableSessionOf', () => {
  const stopped = (sessionId: string, lastActivityAt: number) =>
    fact({
      sessionId,
      isClosed: true,
      resumable: true,
      lastActivityAt,
      agent: RESUMABLE_AGENT,
      snapshot: { ...fact().snapshot, sessionId, projectId: 'p20' },
    })

  it('picks the most recent stopped session that can be resumed', () => {
    const older = stopped('older', 1)
    const newer = stopped('newer', 2)
    const notResumable = fact({ sessionId: 'plain', isClosed: true, lastActivityAt: 3 })
    expect(resumableSessionOf([older, notResumable, newer])?.sessionId).toBe('newer')
  })

  it('finds none when no session can be resumed', () => {
    expect(resumableSessionOf([fact({ sessionId: 'live' })])).toBeUndefined()
  })
})
