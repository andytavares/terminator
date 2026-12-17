import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { PrOverviewPanel } from '../../src/components/pr-review/PrOverviewPanel'
import { usePrReviewStore } from '../../src/stores/pr-review.store'
import type { PrReviewDetail } from '../../src/schemas/pr-review.schema'
import { githubAPI } from '../../src/api/github'
import { reviewAgentAPI } from '../../src/api/review-agent'

vi.mock('../../src/stores/pr-review.store', () => ({ usePrReviewStore: vi.fn() }))

const mockSetView = vi.fn()
vi.mock('../../src/stores/git.store', () => ({
  useGitStore: () => ({ setView: mockSetView }),
}))

const mockSetActiveProjectTab = vi.fn()
vi.mock('../../../../packages/core-renderer/src/extensions/registry', () => ({
  useExtensionRegistry: () => ({ setActiveProjectTab: mockSetActiveProjectTab }),
}))

/** The pane width usePaneWidth reports; null is a pane not yet measured, drawn as wide. */
const pane = vi.hoisted(() => ({ width: null as number | null }))
vi.mock('../../src/hooks/usePaneWidth', () => ({
  usePaneWidth: () => ({ paneRef: () => {}, width: pane.width }),
}))

vi.mock('../../src/hooks/usePrReview', () => ({
  useLoadIssueComments: () => async () => {},
}))

vi.mock('../../src/api/github', () => ({
  githubAPI: {
    prMarkReady: vi.fn(),
    prIssueCommentAdd: vi.fn(),
    prUpdateBranch: vi.fn(),
    mergeStackPlan: vi.fn(),
    mergeStack: vi.fn(),
    revert: vi.fn(),
  },
}))

const mockPreparePrWorktree = vi.fn()
vi.mock('../../src/api/merge-flow', () => ({
  mergeFlowAPI: {
    preparePrWorktree: (...a: unknown[]) => mockPreparePrWorktree(...a),
  },
}))

const mockCreateProject = vi.fn()
const mockSetActiveProject = vi.fn()
vi.mock('../../../../packages/core-renderer/src/stores/workspace.store', () => ({
  useWorkspaceStore: () => ({
    activeWorkspaceId: 'ws-1',
    createProject: mockCreateProject,
    setActiveProject: mockSetActiveProject,
  }),
}))

vi.mock('../../../../packages/core-renderer/src/stores/toast.store', () => ({
  useToastStore: () => ({ addToast: vi.fn() }),
}))

vi.mock('../../src/api/review-agent', () => ({
  reviewAgentAPI: { summarize: vi.fn() },
}))

vi.mock('../../src/components/pr-review/RichContent', () => ({
  RichContent: ({ children }: { children: string }) => (
    <div data-testid="rich-content">{children}</div>
  ),
}))

const makeFile = (path: string, size: { additions: number; deletions: number }) => ({
  path,
  oldPath: undefined,
  changeType: 'modified' as const,
  ...size,
  isBinary: false,
  whyHere: 'test',
  churn90d: 5,
  blastRadius: null,
  hunkCount: 1,
  role: 'core' as const,
})

const basePr: PrReviewDetail = {
  number: 42,
  title: 'Add feature X',
  body: 'This PR adds feature X.',
  author: 'alice',
  authorAvatarUrl: '',
  openedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
  headRefName: 'feature/x',
  baseRefName: 'main',
  headSHA: 'abc123',
  isDraft: false,
  state: 'open',
  mergeStateStatus: 'clean',
  ciStatus: 'passing',
  lintStatus: 'pass',
  statusChecks: [{ name: 'CI', state: 'pass' }],
  approvals: [],
  requestedReviewers: [],
  assigneeLogins: [],
  ownedPaths: [],
  issueRefs: [],
  dryViolations: [],
  chapters: [
    {
      id: 'ch1',
      name: 'Core',
      status: 'not-started',
      role: 'core',
      files: [
        makeFile('src/high.ts', { additions: 50, deletions: 20 }),
        makeFile('src/medium.ts', { additions: 30, deletions: 10 }),
        makeFile('src/low.ts', { additions: 5, deletions: 2 }),
      ],
    },
  ],
  readingOrder: [],
  movedBlocks: [],
  sameShape: [],
  insights: null,
}

beforeEach(() => {
  vi.mocked(githubAPI.prMarkReady).mockResolvedValue({})
  vi.mocked(githubAPI.prIssueCommentAdd).mockResolvedValue({ comment: {} })
  vi.mocked(githubAPI.prUpdateBranch).mockResolvedValue({ ok: true })
  vi.mocked(githubAPI.mergeStackPlan).mockResolvedValue({ into: 'main', stack: [] })
  vi.mocked(githubAPI.mergeStack).mockResolvedValue({ merged: [41, 42] })
  vi.mocked(githubAPI.revert).mockResolvedValue({
    number: 43,
    url: 'https://github.com/o/r/pull/43',
  })
  vi.mocked(reviewAgentAPI.summarize).mockResolvedValue({ summary: 'A summary.' })
  pane.width = null
  mockPreparePrWorktree.mockResolvedValue({ hasConflicts: true })
  mockCreateProject.mockResolvedValue({ project: { id: 'proj-conflict' } })
  // Stub window.electronAPI.git.suggestWorktreePath
  Object.assign(window, {
    electronAPI: {
      git: {
        suggestWorktreePath: vi.fn().mockResolvedValue({ path: '/tmp/worktree/branch' }),
      },
    },
  })
  vi.mocked(usePrReviewStore).mockReturnValue({
    viewedFiles: new Set(),
    issueComments: [],
    currentUserLogin: null,
  })
})

function renderPanel(overrides: Partial<PrReviewDetail> = {}, props = {}) {
  return render(
    <PrOverviewPanel
      repoRoot="/repo"
      pr={{ ...basePr, ...overrides }}
      sessionStatus="not-started"
      onStartReview={vi.fn()}
      onClose={vi.fn()}
      {...props}
    />
  )
}

const bobsComment = {
  id: 1,
  author: 'bob',
  authorAvatarUrl: '',
  body: 'Looks off',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
}

/** The buttons in the header, where Mark as ready and Start review first sit. */
function headerActions(): HTMLElement {
  return screen.getByRole('region', { name: 'Decision bar' })
}

function readiness(): HTMLElement {
  return screen.getByRole('group', { name: 'Status' })
}

async function openDiscussion(user: UserEvent) {
  await user.click(screen.getByRole('tab', { name: /Discussion/ }))
}

const approval = (author: string) => ({
  author,
  authorAvatarUrl: '',
  submittedAt: new Date().toISOString(),
})

describe('PrOverviewPanel — the header', () => {
  it('shows the title and number in the page heading', () => {
    renderPanel()
    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading.textContent).toContain('Add feature X')
    expect(heading.textContent).toContain('#42')
    expect(heading.textContent).not.toContain('Draft')
  })

  it('uses the decision bar: state in words, branch, then Start review', () => {
    renderPanel()
    const bar = within(screen.getByRole('region', { name: 'Decision bar' }))
    expect(bar.getByText('Open').getAttribute('data-state')).toBe('neutral')
    expect(bar.getByText('feature/x → main')).toBeTruthy()
    expect(bar.getByRole('button', { name: 'Start review' })).toBeTruthy()
  })

  it('grades the risk and reading time of the whole pull request in the decision bar', () => {
    renderPanel()
    const bar = within(screen.getByRole('region', { name: 'Decision bar' }))
    expect(bar.getByText('Medium risk')).toBeTruthy()
    expect(bar.getByText('~3 min read')).toBeTruthy()
  })

  it('states the size of the change as a sentence with its real numbers', () => {
    renderPanel()
    expect(screen.getByText('3 files change, +85 −32, in 1 chapter.')).toBeTruthy()
  })
})

describe('PrOverviewPanel — the checks', () => {
  it('lists each check by name with a dot that says its state', () => {
    renderPanel({
      statusChecks: [
        { name: 'ci / test', state: 'pass' },
        { name: 'ci / lint', state: 'fail' },
      ],
    })
    const list = screen.getByRole('list', { name: 'Checks' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual(['ci / test', 'ci / lint'])
    expect(within(rows[0]).getByRole('img', { name: 'Passed' })).toBeTruthy()
    expect(within(rows[1]).getByRole('img', { name: 'Failed' })).toBeTruthy()
  })

  it('leaves the list out when the pull request has no checks', () => {
    renderPanel({ statusChecks: [] })
    expect(screen.queryByRole('list', { name: 'Checks' })).toBeNull()
  })
})

describe('PrOverviewPanel — the header actions', () => {
  it('closes from the Close button', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    renderPanel({}, { onClose })
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('offers pop out only when the caller can', () => {
    renderPanel()
    expect(screen.queryByRole('button', { name: 'Open in focused window' })).toBeNull()
  })

  it('pops out when asked to', async () => {
    const user = userEvent.setup()
    const onPopOut = vi.fn()
    renderPanel({}, { onPopOut })
    await user.click(screen.getByRole('button', { name: 'Open in focused window' }))
    expect(onPopOut).toHaveBeenCalledOnce()
  })
})

describe('PrOverviewPanel — marking a draft ready', () => {
  it('offers Mark as ready only on a draft', () => {
    renderPanel()
    expect(within(headerActions()).queryByRole('button', { name: 'Mark as ready' })).toBeNull()
  })

  it('marks a draft ready', async () => {
    const user = userEvent.setup()
    const { githubAPI } = await import('../../src/api/github')
    renderPanel({ isDraft: true })
    await user.click(within(headerActions()).getByRole('button', { name: 'Mark as ready' }))
    await waitFor(() => expect(githubAPI.prMarkReady).toHaveBeenCalledWith('/repo', 42))
  })
})

describe('PrOverviewPanel — the start button label', () => {
  it.each([
    ['not-started', 'Start review'],
    ['paused', 'Resume review · 0 of 3 viewed'],
    ['in-progress', 'Continue review · 0 of 3 viewed'],
  ])('labels the button for a %s review', (sessionStatus, label) => {
    renderPanel({}, { sessionStatus })
    expect(within(headerActions()).getByRole('button', { name: label })).toBeTruthy()
  })
})

describe('PrOverviewPanel — starting the review', () => {
  it('counts the files already viewed', () => {
    vi.mocked(usePrReviewStore).mockReturnValue({
      viewedFiles: new Set(['src/high.ts']),
      issueComments: [],
    })
    renderPanel({}, { sessionStatus: 'in-progress' })
    expect(screen.getAllByRole('button', { name: 'Continue review · 1 of 3 viewed' })).toHaveLength(
      2
    )
  })

  it('starts at the first chapter when no chapter is chosen', async () => {
    const user = userEvent.setup()
    const onStartReview = vi.fn()
    renderPanel({}, { onStartReview })
    await user.click(within(headerActions()).getByRole('button', { name: 'Start review' }))
    expect(onStartReview).toHaveBeenCalledWith()
  })

  it('starts at the chapter whose plan row is clicked', async () => {
    const user = userEvent.setup()
    const onStartReview = vi.fn()
    renderPanel({}, { onStartReview })
    await user.click(screen.getByRole('button', { name: 'Start here: Core' }))
    expect(onStartReview).toHaveBeenCalledWith('ch1')
  })
})

describe('PrOverviewPanel — the tabs', () => {
  it('offers Change and Discussion with its count, and no Insights', () => {
    renderPanel()
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Change', 'Discussion · 0'])
    expect(screen.getByRole('tab', { name: 'Discussion, 0' })).toBe(tabs[1])
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByRole('tab', { name: 'Insights' })).toBeNull()
  })

  it('draws the properties rail beside the tab panel, not inside it', () => {
    renderPanel()
    const rail = screen.getByRole('complementary', { name: 'Pull request details' })
    expect(screen.getByRole('tabpanel', { name: 'Change' }).contains(rail)).toBe(false)
  })

  it('keeps the properties rail beside the discussion', async () => {
    const user = userEvent.setup()
    renderPanel()
    await openDiscussion(user)
    const rail = screen.getByRole('complementary', { name: 'Pull request details' })
    expect(within(rail).getByRole('heading', { name: 'About this change' })).toBeTruthy()
  })

  it('keeps only the selected tab in the document', async () => {
    const user = userEvent.setup()
    renderPanel()
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
    await openDiscussion(user)
    expect(screen.queryByText('This PR adds feature X.')).toBeNull()
  })
})

describe('PrOverviewPanel — the readiness strip', () => {
  it('is present under the header', () => {
    renderPanel()
    expect(within(readiness()).getByText('Checks')).toBeTruthy()
    expect(within(readiness()).getByText('Merge')).toBeTruthy()
  })

  it('names approvers and who the review is still waiting on', () => {
    renderPanel({ approvals: [approval('bob'), approval('carol')], requestedReviewers: ['dave'] })
    expect(within(readiness()).getByText(/Approved by bob, carol/)).toBeTruthy()
  })

  it.each([
    ['a requested reviewer', { requestedReviewers: ['alice', 'bob'] }],
    ['an assignee', { assigneeLogins: ['alice'] }],
  ])('flags that your review is requested when you are %s', (_who, overrides) => {
    vi.mocked(usePrReviewStore).mockReturnValue({
      viewedFiles: new Set(),
      issueComments: [],
      currentUserLogin: 'alice',
    })
    renderPanel(overrides)
    expect(within(readiness()).getByText('Your review requested')).toBeTruthy()
  })

  it('does not flag a review nobody asked you for', () => {
    renderPanel({ requestedReviewers: ['bob'] })
    expect(screen.queryByText('Your review requested')).toBeNull()
  })
})

describe('PrOverviewPanel — the description', () => {
  it('reads the description under its own heading', () => {
    renderPanel()
    expect(screen.getByRole('heading', { name: 'Description' })).toBeTruthy()
    expect(screen.getByText('alice wrote')).toBeTruthy()
    expect(screen.getByTestId('rich-content').textContent).toBe('This PR adds feature X.')
  })

  it('says so when there is no description', () => {
    renderPanel({ body: '' })
    expect(screen.getByText('No description provided.')).toBeTruthy()
  })

  it('clamps the description before any summary exists', () => {
    renderPanel()
    const reading = readingOf('This PR adds feature X.')
    expect(reading.classList.contains('pr-overview-reading--clamped')).toBe(true)
  })
})

/** The clamped box that holds `text`: the description or a comment. */
function readingOf(text: string): HTMLElement {
  return screen.getAllByTestId('reading').find((reading) => reading.textContent === text)!
}

function stubDescriptionHeights(scrollHeight: number, clientHeight: number) {
  const proto = HTMLElement.prototype
  const original = {
    scrollHeight: Object.getOwnPropertyDescriptor(proto, 'scrollHeight'),
    clientHeight: Object.getOwnPropertyDescriptor(proto, 'clientHeight'),
  }
  Object.defineProperty(proto, 'scrollHeight', { configurable: true, value: scrollHeight })
  Object.defineProperty(proto, 'clientHeight', { configurable: true, value: clientHeight })
  return () => {
    for (const key of ['scrollHeight', 'clientHeight'] as const) {
      const descriptor = original[key]
      if (descriptor) Object.defineProperty(proto, key, descriptor)
      else delete (proto as unknown as Record<string, unknown>)[key]
    }
  }
}

describe('PrOverviewPanel — clamping the description', () => {
  it('offers no expand button when the clamped description fits', async () => {
    const user = userEvent.setup()
    renderPanel()
    await user.click(screen.getByRole('button', { name: 'Summarize' }))
    await screen.findByText('A summary.')
    expect(screen.queryByRole('button', { name: 'Show full description' })).toBeNull()
  })

  it('offers the full description of a long one, and clamps it again on request', async () => {
    const restore = stubDescriptionHeights(900, 300)
    try {
      await expectClampThenExpand(userEvent.setup())
    } finally {
      restore()
    }
  })

  async function expectClampThenExpand(user: UserEvent) {
    renderPanel()
    await user.click(await screen.findByRole('button', { name: 'Show full description' }))
    const reading = readingOf('This PR adds feature X.')
    expect(reading.classList.contains('pr-overview-reading--clamped')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Show less' }))
    expect(reading.classList.contains('pr-overview-reading--clamped')).toBe(true)
  }
})

describe('PrOverviewPanel — the summary and tabs', () => {
  it('keeps the summary across a tab switch', async () => {
    const user = userEvent.setup()
    renderPanel()
    await user.click(screen.getByRole('button', { name: 'Summarize' }))
    await screen.findByText('A summary.')
    await openDiscussion(user)
    expect(screen.queryByText('A summary.')).toBeNull()
    await user.click(screen.getByRole('tab', { name: 'Change' }))
    expect(screen.getByText('A summary.')).toBeTruthy()
  })

  it('draws the description summary inside the Change panel', async () => {
    const user = userEvent.setup()
    renderPanel()
    const change = screen.getByRole('tabpanel', { name: 'Change' })
    await user.click(within(change).getByRole('button', { name: 'Summarize' }))
    expect(await within(change).findByText('A summary.')).toBeTruthy()
  })
})

describe('PrOverviewPanel — the discussion summary', () => {
  it('draws the discussion summary inside the Discussion panel only', async () => {
    const user = userEvent.setup()
    withComments([bobsComment])
    renderPanel()
    await openDiscussion(user)
    const discussion = screen.getByRole('tabpanel', { name: 'Discussion, 1' })
    await user.click(within(discussion).getByRole('button', { name: 'Summarize' }))
    expect(await within(discussion).findByText('A summary.')).toBeTruthy()
    await user.click(screen.getByRole('tab', { name: 'Change' }))
    const change = screen.getByRole('tabpanel', { name: 'Change' })
    expect(within(change).queryByText('A summary.')).toBeNull()
  })
})

describe('PrOverviewPanel — the discussion composer', () => {
  it('shows no composer until the Discussion tab is selected', async () => {
    const user = userEvent.setup()
    renderPanel()
    expect(screen.queryByPlaceholderText('Leave a comment…')).toBeNull()
    await openDiscussion(user)
    expect(screen.getByPlaceholderText('Leave a comment…')).toBeTruthy()
  })

  it('counts the comments on the tab and lists them once it is selected', async () => {
    const user = userEvent.setup()
    vi.mocked(usePrReviewStore).mockReturnValue({
      viewedFiles: new Set(),
      issueComments: [bobsComment],
      currentUserLogin: null,
    })
    renderPanel()
    await user.click(screen.getByRole('tab', { name: 'Discussion, 1' }))
    expect(screen.getByText('Looks off')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reply' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Summarize' })).toBeTruthy()
  })

  it('offers no Summarize on a discussion with no comments', async () => {
    const user = userEvent.setup()
    renderPanel()
    await openDiscussion(user)
    expect(screen.queryByRole('button', { name: 'Summarize' })).toBeNull()
  })
})

describe('PrOverviewPanel — replying and posting', () => {
  it('quotes a comment into the composer on Reply', async () => {
    const user = userEvent.setup()
    vi.mocked(usePrReviewStore).mockReturnValue({
      viewedFiles: new Set(),
      issueComments: [bobsComment],
      currentUserLogin: null,
    })
    renderPanel()
    await user.click(screen.getByRole('tab', { name: 'Discussion, 1' }))
    await user.click(screen.getByRole('button', { name: 'Reply' }))
    expect((screen.getByPlaceholderText('Leave a comment…') as HTMLTextAreaElement).value).toBe(
      '> Looks off\n\n'
    )
  })
})

describe('PrOverviewPanel — writing a comment', () => {
  it('says the comment goes to the conversation at once', async () => {
    const user = userEvent.setup()
    renderPanel()
    await openDiscussion(user)
    expect(screen.getByText('Posted to the conversation now')).toBeTruthy()
  })

  it('posts a comment from the composer', async () => {
    const user = userEvent.setup()
    const { githubAPI } = await import('../../src/api/github')
    renderPanel()
    await openDiscussion(user)
    await user.type(screen.getByPlaceholderText('Leave a comment…'), 'Ship it')
    await user.click(screen.getByRole('button', { name: 'Comment' }))
    await waitFor(() =>
      expect(githubAPI.prIssueCommentAdd).toHaveBeenCalledWith({
        repoRoot: '/repo',
        prNumber: 42,
        body: 'Ship it',
      })
    )
  })
})

describe('PrOverviewPanel — a branch that is behind', () => {
  const behind = { mergeStateStatus: 'behind' as const }

  it('says so and offers the update', () => {
    renderPanel(behind)
    expect(within(readiness()).getByText('Behind main')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Update from main' })).toBeTruthy()
  })

  it('updates the branch, then refreshes the pull request', async () => {
    const user = userEvent.setup()
    const { githubAPI } = await import('../../src/api/github')
    const onRefresh = vi.fn().mockResolvedValue(undefined)
    renderPanel(behind, { onRefresh })
    await user.click(screen.getByRole('button', { name: 'Update from main' }))
    await waitFor(() => {
      expect(githubAPI.prUpdateBranch).toHaveBeenCalledWith('/repo', 42)
      expect(onRefresh).toHaveBeenCalled()
    })
  })

  it('shows the error when GitHub refuses the update', async () => {
    const user = userEvent.setup()
    const { githubAPI } = await import('../../src/api/github')
    vi.mocked(githubAPI.prUpdateBranch).mockResolvedValueOnce({ error: 'update failed' })
    renderPanel(behind)
    await user.click(screen.getByRole('button', { name: 'Update from main' }))
    expect(await screen.findByText('update failed')).toBeTruthy()
  })
})

describe('PrOverviewPanel — a branch with conflicts', () => {
  it('offers no branch action on a clean branch', () => {
    renderPanel()
    expect(screen.queryByRole('button', { name: /Update from|Resolve conflicts/ })).toBeNull()
  })

  it('prepares a worktree, then opens the merge flow on it', async () => {
    const user = userEvent.setup()
    const onStartMergeFlow = vi.fn()
    renderPanel({ mergeStateStatus: 'dirty' }, { onStartMergeFlow })
    await user.click(screen.getByRole('button', { name: 'Resolve conflicts' }))
    await waitFor(() => expect(onStartMergeFlow).toHaveBeenCalledWith('/tmp/worktree/branch'))
    expect(mockPreparePrWorktree).toHaveBeenCalledWith({
      repoRoot: '/repo',
      worktreePath: '/tmp/worktree/branch',
      headRefName: basePr.headRefName,
      baseRefName: basePr.baseRefName,
    })
  })
})

function withComments(issueComments: (typeof bobsComment)[]) {
  vi.mocked(usePrReviewStore).mockReturnValue({
    viewedFiles: new Set(),
    issueComments,
    currentUserLogin: null,
  })
}

const commentsNumbered = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    ...bobsComment,
    id: index + 1,
    body: `Comment ${index + 1}`,
  }))

function shownCommentBodies(): string[] {
  return screen
    .queryAllByTestId('rich-content')
    .map((element) => element.textContent ?? '')
    .filter((text) => text.startsWith('Comment '))
}

describe('PrOverviewPanel — the clamp fade', () => {
  const fades = (element: Element) => element.classList.contains('pr-overview-reading--overflows')

  it('draws no fade over text that fits', async () => {
    const user = userEvent.setup()
    withComments([bobsComment])
    renderPanel()
    expect(fades(readingOf('This PR adds feature X.'))).toBe(false)
    await openDiscussion(user)
    expect(fades(readingOf('Looks off'))).toBe(false)
  })

  it('fades text that overflows the clamp, and not once it is opened', async () => {
    const user = userEvent.setup()
    const restore = stubDescriptionHeights(900, 300)
    try {
      renderPanel()
      const reading = readingOf('This PR adds feature X.')
      expect(fades(reading)).toBe(true)
      await user.click(screen.getByRole('button', { name: 'Show full description' }))
      expect(fades(reading)).toBe(false)
    } finally {
      restore()
    }
  })
})

describe('PrOverviewPanel — earlier comments', () => {
  it('shows the last three of five comments, and the rest on request', async () => {
    const user = userEvent.setup()
    withComments(commentsNumbered(5))
    renderPanel()
    await openDiscussion(user)
    expect(shownCommentBodies()).toEqual(['Comment 3', 'Comment 4', 'Comment 5'])
    await user.click(screen.getByRole('button', { name: 'Show 2 earlier comments' }))
    expect(shownCommentBodies()).toEqual([1, 2, 3, 4, 5].map((n) => `Comment ${n}`))
    expect(screen.queryByRole('button', { name: /earlier comment/ })).toBeNull()
  })

  it.each([0, 1, 3])('collapses nothing in a discussion of %i comments', async (count) => {
    const user = userEvent.setup()
    withComments(commentsNumbered(count))
    renderPanel()
    await openDiscussion(user)
    expect(shownCommentBodies()).toHaveLength(count)
    expect(screen.queryByRole('button', { name: /earlier comment/ })).toBeNull()
  })

  it('names one earlier comment in the singular', async () => {
    const user = userEvent.setup()
    withComments(commentsNumbered(4))
    renderPanel()
    await openDiscussion(user)
    expect(screen.getByRole('button', { name: 'Show 1 earlier comment' })).toBeTruthy()
  })
})

describe('PrOverviewPanel — clamping a comment', () => {
  it('clamps each comment body', async () => {
    const user = userEvent.setup()
    withComments(commentsNumbered(2))
    renderPanel()
    await openDiscussion(user)
    const bodies = [readingOf('Comment 1'), readingOf('Comment 2')]
    expect(bodies.map((body) => body.classList.contains('pr-overview-reading--clamped'))).toEqual([
      true,
      true,
    ])
  })

  it('offers the full text of a long comment', async () => {
    const user = userEvent.setup()
    const restore = stubDescriptionHeights(900, 160)
    try {
      withComments([bobsComment])
      renderPanel()
      await openDiscussion(user)
      await user.click(screen.getByRole('button', { name: 'Show full comment' }))
      const body = readingOf('Looks off')
      expect(body?.classList.contains('pr-overview-reading--clamped')).toBe(false)
    } finally {
      restore()
    }
  })
})

describe('PrOverviewPanel — a narrow pane', () => {
  it('moves the properties rail into a third tab', async () => {
    const user = userEvent.setup()
    pane.width = 760
    renderPanel()
    expect(screen.queryByRole('complementary', { name: 'Pull request details' })).toBeNull()
    await user.click(screen.getByRole('tab', { name: 'Properties' }))
    const panel = screen.getByRole('tabpanel', { name: 'Properties' })
    expect(within(panel).getByRole('heading', { name: 'About this change' })).toBeTruthy()
  })

  it('offers no Properties tab at 900px', () => {
    pane.width = 900
    renderPanel()
    expect(screen.queryByRole('tab', { name: 'Properties' })).toBeNull()
    expect(screen.getByRole('complementary', { name: 'Pull request details' })).toBeTruthy()
  })
})

describe('PrOverviewPanel — a pane that widens', () => {
  it('goes back to Change when the pane widens on the Properties tab', async () => {
    const user = userEvent.setup()
    pane.width = 760
    const { rerender } = renderPanel()
    await user.click(screen.getByRole('tab', { name: 'Properties' }))
    pane.width = 1180
    rerender(
      <PrOverviewPanel
        repoRoot="/repo"
        pr={basePr}
        sessionStatus="not-started"
        onStartReview={vi.fn()}
        onClose={vi.fn()}
      />
    )
    expect(screen.getByRole('tabpanel', { name: 'Change' })).toBeTruthy()
  })
})

/** The plan of #42 stacked on #41, which the header and the strip read. */
async function mockStackedPlan() {
  const { githubAPI } = await import('../../src/api/github')
  vi.mocked(githubAPI.mergeStackPlan).mockResolvedValue({
    into: 'main',
    stack: [
      { number: 41, title: 'Base work', headRefName: 'feat/base', baseRefName: 'main' },
      { number: 42, title: 'Add feature X', headRefName: 'feature/x', baseRefName: 'feat/base' },
    ],
  })
}

describe('PrOverviewPanel — the state of the pull request', () => {
  it.each([
    [{ state: 'merged' as const }, 'Merged'],
    [{ state: 'closed' as const }, 'Closed'],
    [{ isDraft: true }, 'Draft'],
    [{}, 'Open'],
  ])('draws the state for %o as %s in the decision bar', (overrides, pill) => {
    renderPanel(overrides)
    const bar = within(screen.getByRole('region', { name: 'Decision bar' }))
    expect(bar.getByText(pill).getAttribute('data-state')).toBe('neutral')
  })

  it('replaces Start review with Open revert PR on a merged pull request', async () => {
    const user = userEvent.setup()
    const { githubAPI } = await import('../../src/api/github')
    window.electronAPI.shell = { openExternal: vi.fn().mockResolvedValue(undefined) } as never
    renderPanel({ state: 'merged' })
    expect(within(headerActions()).queryByRole('button', { name: /review/ })).toBeNull()
    expect(within(readiness()).getByText('Merged into main')).toBeTruthy()
    await user.click(within(headerActions()).getByRole('button', { name: 'Open revert PR' }))
    await waitFor(() => expect(githubAPI.revert).toHaveBeenCalledWith('/repo', 42))
    expect(await screen.findByText('Opened revert pull request #43.')).toBeTruthy()
    // Says so in place: launching a browser unasked would take the operator out of the app.
    expect(window.electronAPI.shell.openExternal).not.toHaveBeenCalled()
  })
})

describe('PrOverviewPanel — a pull request stacked on another', () => {
  beforeEach(mockStackedPlan)

  it('says what it is stacked on and offers Merge stack before Start review', async () => {
    renderPanel({ baseRefName: 'feat/base' })
    const button = await within(headerActions()).findByRole('button', { name: 'Merge stack · 2' })
    expect(
      button.compareDocumentPosition(
        within(headerActions()).getByRole('button', { name: 'Start review' })
      )
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(within(readiness()).getByText(/Stacked on #41/)).toBeTruthy()
  })
})

describe('PrOverviewPanel — merging the stack', () => {
  beforeEach(mockStackedPlan)

  it('lists the steps, merges on confirm and reports the result', async () => {
    const user = userEvent.setup()
    const { githubAPI } = await import('../../src/api/github')
    renderPanel({ baseRefName: 'feat/base' })
    await user.click(
      await within(headerActions()).findByRole('button', { name: 'Merge stack · 2' })
    )
    const confirm = screen.getAllByRole('group', { name: 'Merge stack' })[0]
    expect(confirm.textContent).toContain('Squash-merge into main')
    expect(confirm.textContent).toContain(
      'Retarget from feat/base to main, wait for GitHub to recheck, then squash-merge'
    )
    expect(confirm.textContent).toContain(
      'Stops at the first pull request that cannot merge and says why.'
    )
    await user.click(within(confirm).getByRole('button', { name: 'Merge 2 pull requests' }))
    await waitFor(() => expect(githubAPI.mergeStack).toHaveBeenCalledWith('/repo', 42))
    expect(await screen.findByText('Merged 2 pull requests.')).toBeTruthy()
  })
})

describe('PrOverviewPanel — after the stack merges', () => {
  beforeEach(mockStackedPlan)

  it('reloads the pull request, so the overview shows it merged', async () => {
    const user = userEvent.setup()
    /** The tab that owns the overview: its reload reads the pull request GitHub now reports. */
    function OwningTab() {
      const [pr, setPr] = React.useState<PrReviewDetail>({ ...basePr, baseRefName: 'feat/base' })
      const reload = async () => setPr((shown) => ({ ...shown, state: 'merged' }))
      return (
        <PrOverviewPanel
          repoRoot="/repo"
          pr={pr}
          sessionStatus="not-started"
          onStartReview={vi.fn()}
          onClose={vi.fn()}
          onRefresh={reload}
        />
      )
    }
    render(<OwningTab />)
    await user.click(
      await within(headerActions()).findByRole('button', { name: 'Merge stack · 2' })
    )
    await user.click(screen.getAllByRole('button', { name: 'Merge 2 pull requests' })[0])
    expect(
      await within(headerActions()).findByRole('button', { name: 'Open revert PR' })
    ).toBeTruthy()
    expect(within(headerActions()).getByText('Merged')).toBeTruthy()
  })
})

describe('PrOverviewPanel — a stack that cannot merge', () => {
  beforeEach(mockStackedPlan)

  it('names the pull request and the reason when the stack stops', async () => {
    const user = userEvent.setup()
    const { githubAPI } = await import('../../src/api/github')
    vi.mocked(githubAPI.mergeStack).mockResolvedValueOnce({
      merged: [41],
      failed: { number: 42, reason: '#42 has conflicts with main' },
    })
    renderPanel({ baseRefName: 'feat/base' })
    await user.click(
      await within(headerActions()).findByRole('button', { name: 'Merge stack · 2' })
    )
    await user.click(screen.getAllByRole('button', { name: 'Merge 2 pull requests' })[0])
    expect(
      await screen.findByText('Merged 1 pull request. Stopped at #42: #42 has conflicts with main')
    ).toBeTruthy()
  })
})

describe('PrOverviewPanel — a pull request that is not stacked', () => {
  it('offers no Merge stack on a pull request that is not stacked', async () => {
    renderPanel()
    // The plan shows nothing while it loads: wait for its reply before asserting the absence.
    await act(() => vi.mocked(githubAPI.mergeStackPlan).mock.results[0].value)
    expect(githubAPI.mergeStackPlan).toHaveBeenCalledWith('/repo', 42)
    expect(screen.queryByRole('button', { name: /Merge stack/ })).toBeNull()
  })
})
