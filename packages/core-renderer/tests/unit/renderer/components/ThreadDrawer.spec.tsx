import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThreadDrawer } from '../../../../src/components/home/ThreadDrawer'
import { useDeskSelection } from '../../../../src/components/home/desk-selection'
import { useHomeFeedStore } from '../../../../src/stores/home-feed.store'
import { useIntegrationsStore } from '../../../../src/stores/integrations.store'
import { resumableSessionOf } from '../../../../src/components/home/thread-actions'
import { useParkedThreads } from '../../../../src/components/home/parked-threads'
import { useWorkMarks } from '../../../../src/home/work-marks'
import { useDismissalsStore } from '../../../../src/home/dismissals'
import { askSignature } from '../../../../src/home/desk-order'
import { coreAsksFrom } from '../../../../src/home/core-asks'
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
  useWorkMarks.setState({ settled: {}, pinned: {}, snoozed: {}, restored: {} })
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
    expect(screen.getByText('Live terminal · claude')).toBeTruthy()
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
    expect(screen.getByText('Live terminal · zsh')).toBeTruthy()
  })
})

describe('ThreadDrawer terminal section lifecycle', () => {
  it('shows no terminal section when every session is closed', () => {
    openDrawerFor([fact({ ...OPEN_SESSION, isClosed: true })], 'linear:TAV-20')
    render(<ThreadDrawer />)
    expect(screen.queryByTestId('preview-s9')).toBeNull()
    expect(screen.queryByText(/^Live terminal/)).toBeNull()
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
    expect(screen.getByText('Pull requests · 2')).toBeTruthy()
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
    expect(
      screen.getByText("No outputs yet. Pull requests and pages this task's agents make show here.")
    ).toBeTruthy()
    expect(screen.queryByText(/^Outputs ·/)).toBeNull()
  })
})

describe('ThreadDrawer outputs — placement', () => {
  it('puts Outputs below the live terminal, not in the header', () => {
    openDrawerFor([fact({ ...OPEN_SESSION })], 'linear:TAV-20')
    render(<ThreadDrawer />)
    const terminal = screen.getByText(/^Live terminal/)
    const outputs = screen.getByRole('group', { name: 'Outputs' })
    expect(
      terminal.compareDocumentPosition(outputs) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })
})

describe('ThreadDrawer section names', () => {
  it('writes every section name in sentence case', () => {
    openDrawerFor([fact({ ...OPEN_SESSION, shell: '/bin/zsh' })], 'linear:TAV-20')
    render(<ThreadDrawer />)
    const names = screen.getAllByRole('heading', { level: 6 }).map((h) => h.textContent)
    expect(names).toEqual([
      'Lanes',
      'Live terminal · zsh',
      'What is happening',
      'Agents and terminals · 1',
      'Timeline',
      'Outputs · 2',
      'Pull request #275',
      'Task',
    ])
  })
})

const ASKING_FACT = fact({
  sessionId: 'asking',
  state: 'awaiting-input',
  projectId: 'p31',
  branch: 'tav-31',
  workItem: ticket('TAV-31'),
  choicePrompt: {
    question: 'Do you want to create BoardScreen.tsx?',
    options: [
      { number: 1, label: 'Yes' },
      { number: 2, label: 'No' },
    ],
  },
} as Partial<SessionFacts>)

describe('ThreadDrawer open ask', () => {
  it('shows the ask with its answer buttons before the lanes', () => {
    openDrawerFor([ASKING_FACT], 'linear:TAV-31')
    render(<ThreadDrawer />)
    const ask = screen.getByRole('region', { name: 'Open ask' })
    expect(within(ask).getByText(/ asks: Do you want to create BoardScreen\.tsx\?$/)).toBeTruthy()
    expect(within(ask).getByRole('button', { name: /Yes/ })).toBeTruthy()
    expect(within(ask).getByRole('button', { name: /No/ })).toBeTruthy()
    expect(within(ask).getByRole('button', { name: 'Reply' })).toBeTruthy()
    const lanes = screen.getByRole('list', { name: 'Lanes' })
    expect(ask.compareDocumentPosition(lanes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('ThreadDrawer open ask — reply', () => {
  it('types the reply into the asking session', async () => {
    const user = userEvent.setup()
    const input = vi.fn()
    installElectronApi({ terminal: { input }, agentUsage: { get: usageGet } })
    openDrawerFor([ASKING_FACT], 'linear:TAV-31')
    render(<ThreadDrawer />)
    await user.click(screen.getByRole('button', { name: 'Reply' }))
    await user.type(
      screen.getByRole('textbox', { name: 'Reply in your own words' }),
      'use staging{Enter}'
    )
    expect(input).toHaveBeenCalledWith('asking', expect.stringContaining('use staging'))
  })
})

describe('ThreadDrawer open ask — snoozed', () => {
  it('hides an ask the operator snoozed, as the Needs you band does', () => {
    const [ask] = coreAsksFrom([ASKING_FACT], new Map())
    useDismissalsStore.setState({ entries: {} })
    useDismissalsStore.getState().snooze(ask.id, Date.now() + 3_600_000, askSignature(ask))
    openDrawerFor([ASKING_FACT], 'linear:TAV-31')
    render(<ThreadDrawer />)
    expect(screen.queryByRole('region', { name: 'Open ask' })).toBeNull()
    useDismissalsStore.setState({ entries: {} })
  })
})

describe('ThreadDrawer open ask — none', () => {
  it('shows no ask block when nothing is asking', () => {
    openDrawerFor([fact({ ...OPEN_SESSION, state: 'working' })], 'linear:TAV-20')
    render(<ThreadDrawer />)
    expect(screen.queryByRole('region', { name: 'Open ask' })).toBeNull()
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

describe('ThreadDrawer settled and missing tasks', () => {
  it('draws the page of a settled task, which the active list leaves out', () => {
    useWorkMarks.getState().settle('linear:TAV-20', Date.now())
    openDrawerFor([fact({ ...OPEN_SESSION })], 'linear:TAV-20')
    render(<ThreadDrawer />)
    expect(
      screen.getByRole('region', { name: 'PR overview shows status before story' })
    ).toBeTruthy()
  })

  it('closes the page when the open key matches no task, so Home falls back to Today', async () => {
    openDrawerFor([], 'linear:NO-SUCH-TASK')
    render(<ThreadDrawer />)
    await waitFor(() => expect(useDeskSelection.getState().openThreadKey).toBeNull())
  })
})
