import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotesRail } from '../../src/components/pr-review/NotesRail'
import { usePrReviewStore } from '../../src/stores/pr-review.store'
import { useReviewUiStore } from '../../src/stores/review-ui.store'
import type { PrReviewDetail } from '../../src/schemas/pr-review.schema'
import type { AgentRun, AgentScope } from '../../src/schemas/review-agent.schema'
import type { Thread } from '../../src/schemas/pr-review.schema'

const mockStart = vi.fn()
const mockCancel = vi.fn()
const mockOpenTerminal = vi.fn()
const mockDismiss = vi.fn()
const mockSettings = vi.fn()

vi.mock('../../src/api/review-agent', () => ({
  reviewAgentAPI: {
    start: (...args: unknown[]) => mockStart(...args),
    cancel: (...args: unknown[]) => mockCancel(...args),
    openTerminal: (...args: unknown[]) => mockOpenTerminal(...args),
    dismiss: (...args: unknown[]) => mockDismiss(...args),
    settings: (...args: unknown[]) => mockSettings(...args),
  },
}))

function makePr(overrides: Partial<PrReviewDetail> = {}): PrReviewDetail {
  return {
    number: 42,
    title: 'Test PR',
    body: '',
    author: 'octocat',
    authorAvatarUrl: '',
    openedAt: new Date().toISOString(),
    headRefName: 'feature',
    baseRefName: 'main',
    headSHA: 'abc123',
    isDraft: false,
    mergeStateStatus: 'clean',
    ciStatus: 'passing',
    lintStatus: 'unknown',
    statusChecks: [],
    approvals: [],
    requestedReviewers: [],
    assigneeLogins: [],
    chapters: [],
    issueRefs: [],
    dryViolations: [],
    readingOrder: [],
    movedBlocks: [],
    sameShape: [],
    insights: null,
    ownedPaths: [],
    ...overrides,
  }
}

const linesScope: AgentScope = {
  kind: 'lines',
  path: 'extensions/git-integration/src/hooks/usePrReview.ts',
  startLine: 309,
  endLine: 317,
  side: 'RIGHT',
  chapter: null,
}

function makeRun(overrides: Partial<AgentRun> = {}): AgentRun {
  return {
    id: 'run-1',
    repoRoot: '/repo',
    prNumber: 42,
    headSHA: 'abc123',
    sessionId: 'sess-1',
    scope: linesScope,
    request: 'review',
    question: null,
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    activity: [],
    summary: null,
    findings: [],
    walkthrough: [],
    error: null,
    ...overrides,
  }
}

type ReviewUiState = ReturnType<typeof useReviewUiStore.getState>

function setStoreState(overrides: Partial<ReviewUiState>) {
  useReviewUiStore.setState(useReviewUiStore.getInitialState(), true)
  useReviewUiStore.setState(overrides)
}

const finding1 = {
  id: 'f1',
  severity: 'suggestion' as const,
  path: 'extensions/git-integration/src/hooks/usePrReview.ts',
  startLine: 317,
  endLine: 317,
  side: 'RIGHT' as const,
  title: 'Risk scored twice per file',
  body: 'Line 317 calls computeRiskScore again for every file already scored on line 312.',
  suggestedCode: null,
  dismissed: false,
}

const finding2 = {
  id: 'f2',
  severity: 'question' as const,
  path: 'extensions/git-integration/src/github/pr-review-service.ts',
  startLine: 109,
  endLine: 109,
  side: 'RIGHT' as const,
  title: 'Coverage comes from your checkout',
  body: 'coverage_n uses patchCoverage read from the local checkout, which is not the PR head.',
  suggestedCode: null,
  dismissed: false,
}

beforeEach(() => {
  vi.clearAllMocks()
  usePrReviewStore.getState().reset()
  mockSettings.mockResolvedValue({ model: 'sonnet' })
  mockStart.mockResolvedValue({ run: makeRun({ status: 'running' }) })
  mockCancel.mockResolvedValue({ ok: true })
  mockDismiss.mockResolvedValue({ ok: true })
})

const draft = {
  id: 'd1',
  path: 'src/math.ts',
  line: 6,
  startLine: 5,
  side: 'RIGHT' as const,
  body: 'Swap the operands back\nsubtract(5, 3) gives -2.',
  fromFindingId: null,
}

const thread: Thread = {
  id: 't1',
  path: 'src/math.ts',
  line: 9,
  startLine: null,
  side: 'RIGHT',
  outdated: false,
  collapsed: false,
  resolved: false,
  comments: [
    {
      id: 1,
      author: 'octo-reviewer',
      authorAvatarUrl: '',
      body: 'Does multiply need a test?',
      createdAt: '2026-10-01T00:00:00Z',
      updatedAt: '2026-10-01T00:00:00Z',
      path: 'src/math.ts',
      line: 9,
      startLine: null,
      side: 'RIGHT',
      diffHunk: '',
      outdated: false,
      threadId: 't1',
      isReply: false,
      parentId: null,
    },
  ],
}

function renderRail(onAsk = vi.fn()) {
  render(<NotesRail repoRoot="/repo" pr={makePr()} onAsk={onAsk} />)
}

const rail = () => within(screen.getByRole('complementary', { name: 'Notes' }))

describe('NotesRail', () => {
  it('renders null when there is no scope', () => {
    setStoreState({ agentPanelScope: null })
    const { container } = render(<NotesRail repoRoot="/repo" pr={makePr()} onAsk={vi.fn()} />)
    expect(container.innerHTML).toBe('')
  })

  it('auto-starts with the explain request when agentPanelAutoStart is true', async () => {
    setStoreState({
      agentPanelScope: linesScope,
      agentPanelRequest: 'explain',
      agentPanelAutoStart: true,
    })
    renderRail()

    await waitFor(() => {
      expect(mockStart).toHaveBeenCalledWith(expect.objectContaining({ request: 'explain' }))
    })
  })
})

describe('NotesRail — shows the running state and cancels the run', () => {
  it('shows the running state and cancels the run', async () => {
    const user = userEvent.setup()
    const run = makeRun({ status: 'running', activity: [] })
    setStoreState({ agentPanelScope: linesScope, agentRuns: [run] })
    renderRail()

    expect(rail().getByText(/Reviewing lines 309–317/)).toBeTruthy()
    await user.click(rail().getByRole('button', { name: 'Cancel' }))
    expect(mockCancel).toHaveBeenCalledWith('run-1')
  })
})

describe('NotesRail — a finding card is a line in a table of contents', () => {
  it('shows the state tag, the location and the title, and leaves the body to the diff', () => {
    const run = makeRun({ status: 'done', findings: [finding1, finding2] })
    setStoreState({ agentPanelScope: linesScope, agentRuns: [run] })
    renderRail()

    expect(rail().getByText('2 findings · lines 309–317')).toBeTruthy()
    expect(rail().getByText('Suggestion').getAttribute('data-state')).toBe('neutral')
    expect(rail().getByText('Question').getAttribute('data-state')).toBe('attention')
    expect(rail().getByText('Risk scored twice per file')).toBeTruthy()
    expect(rail().getByText('usePrReview.ts:317')).toBeTruthy()
    expect(rail().queryByText(/calls computeRiskScore again/)).toBeNull()
  })

  it('names a range of lines by its first and last line', () => {
    const range = { ...finding1, path: 'src/math.ts', startLine: 5, endLine: 6 }
    setStoreState({
      agentPanelScope: linesScope,
      agentRuns: [makeRun({ status: 'done', findings: [range] })],
    })
    renderRail()
    expect(rail().getByText('math.ts:5–6')).toBeTruthy()
  })
})

function seedEveryLane() {
  const run = makeRun({ status: 'done', findings: [finding1, finding2] })
  setStoreState({ agentPanelScope: linesScope, agentRuns: [run] })
  usePrReviewStore.setState({ drafts: [draft], threads: { 'src/math.ts': [thread] } })
}

describe('NotesRail — filters notes by who wrote them', () => {
  it('counts each lane on its chip and lists every note under All', () => {
    seedEveryLane()
    renderRail()

    expect(rail().getByRole('button', { name: 'All 4' }).getAttribute('aria-pressed')).toBe('true')
    expect(rail().getByRole('button', { name: 'You 1' })).toBeTruthy()
    expect(rail().getByRole('button', { name: 'Agent 2' })).toBeTruthy()
    expect(rail().getByRole('button', { name: 'People 1' })).toBeTruthy()
    expect(rail().getAllByRole('listitem')).toHaveLength(4)
  })

  it('shows only your drafts under You, titled by their first line', async () => {
    const user = userEvent.setup()
    seedEveryLane()
    renderRail()

    await user.click(rail().getByRole('button', { name: 'You 1' }))

    const [card] = rail().getAllByRole('listitem')
    expect(rail().getAllByRole('listitem')).toHaveLength(1)
    expect(card.textContent).toBe('Draftmath.ts:5–6Swap the operands back')
  })

  it("shows only teammates' threads under People", async () => {
    const user = userEvent.setup()
    seedEveryLane()
    renderRail()

    await user.click(rail().getByRole('button', { name: 'People 1' }))

    const [card] = rail().getAllByRole('listitem')
    expect(rail().getAllByRole('listitem')).toHaveLength(1)
    expect(card.textContent).toBe('Unresolvedmath.ts:9Does multiply need a test?')
  })
})

describe('NotesRail — posts a finding as a comment with fromFindingId and the finding line', () => {
  it('posts a finding as a comment with fromFindingId and the finding line', async () => {
    const user = userEvent.setup()
    const run = makeRun({ status: 'done', findings: [finding1, finding2] })
    setStoreState({ agentPanelScope: linesScope, agentRuns: [run] })
    renderRail()

    await user.click(rail().getAllByRole('button', { name: 'Post as my comment' })[0])

    expect(useReviewUiStore.getState().composerRequest).toEqual(
      expect.objectContaining({
        fromFindingId: 'f1',
        line: 317,
        path: 'extensions/git-integration/src/hooks/usePrReview.ts',
      })
    )
  })
})

describe('NotesRail — dismisses a finding and hides its card', () => {
  it('dismisses a finding and hides its card', async () => {
    const user = userEvent.setup()
    const run = makeRun({ status: 'done', findings: [finding1, finding2] })
    setStoreState({ agentPanelScope: linesScope, agentRuns: [run] })
    renderRail()

    await user.click(rail().getAllByRole('button', { name: 'Dismiss' })[0])

    expect(rail().queryByText('Risk scored twice per file')).toBeNull()
    expect(rail().getByText('1 findings · lines 309–317')).toBeTruthy()
    expect(mockDismiss).toHaveBeenCalledWith(
      expect.objectContaining({ runId: 'run-1', findingId: 'f1' })
    )
  })
})

describe('NotesRail — asking again', () => {
  it('opens the ask form from Ask again after a finished run', async () => {
    const user = userEvent.setup()
    const onAsk = vi.fn()
    setStoreState({ agentPanelScope: linesScope, agentRuns: [makeRun({ status: 'done' })] })
    renderRail(onAsk)

    await user.click(rail().getByRole('button', { name: 'Ask again' }))

    expect(onAsk).toHaveBeenCalledTimes(1)
  })

  it('opens the ask form from Try again after a failed run', async () => {
    const user = userEvent.setup()
    const onAsk = vi.fn()
    const run = makeRun({ status: 'failed', error: 'The agent stopped.' })
    setStoreState({ agentPanelScope: linesScope, agentRuns: [run] })
    renderRail(onAsk)

    expect(rail().getByText('The agent stopped.')).toBeTruthy()
    await user.click(rail().getByRole('button', { name: 'Try again' }))

    expect(onAsk).toHaveBeenCalledTimes(1)
  })
})
