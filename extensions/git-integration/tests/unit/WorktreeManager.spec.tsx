import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { WorktreeManager } from '../../src/components/worktrees/WorktreeManager'
import type { LocalInventoryRow } from '../../src/git/local-inventory'
import type { RemoveResult } from '../../src/git/remove-local'

const mockRecordUsage = vi.fn()
const mockInvoke = vi.fn()
const mockListSessions = vi.fn()
const mockListWorkspaces = vi.fn()

function inventoryRow(overrides: Partial<LocalInventoryRow>): LocalInventoryRow {
  return {
    branch: null,
    tip: '',
    worktreePath: null,
    isMain: false,
    isCurrent: false,
    lastCommitAt: 1700000000000,
    createdAt: 1699990000000,
    modifiedAt: 1699995000000,
    merged: false,
    upstream: null,
    upstreamGone: false,
    ahead: 0,
    behind: 0,
    prunable: false,
    locked: false,
    isAgent: false,
    project: null,
    ...overrides,
  }
}

const mainOf = (repoRoot: string) =>
  inventoryRow({ branch: 'main', worktreePath: repoRoot, isMain: true, isCurrent: true })
const MERGED = inventoryRow({ branch: 'feature-merged', merged: true })
const GONE = inventoryRow({ branch: 'feature-gone', upstreamGone: true })
const IDLE = inventoryRow({ branch: 'feature-idle', worktreePath: '/work/fluent/.worktrees/idle' })
const OPEN = inventoryRow({
  branch: 'feature-open',
  worktreePath: '/work/terminator/.worktrees/open',
  project: { id: 'p2', name: 'Open' },
})
const LOCKED_DIRTY = inventoryRow({
  branch: 'feature-locked',
  worktreePath: '/work/terminator/.worktrees/locked',
  locked: true,
  changes: { tracked: 1, untracked: 1 },
})
const OPEN_SESSION = { sessionId: 's1', projectId: 'p2', tabTitle: 'Fix', type: 'terminal' }

const WORKSPACES = [
  { id: 'w1', name: 'terminator', folderPath: '/work/terminator' },
  { id: 'w2', name: 'fluent', folderPath: '/work/fluent' },
  { id: 'w3', name: 'notes', folderPath: '/work/notes' },
]

interface Stub {
  rows: Record<string, LocalInventoryRow[]>
  removed?: RemoveResult[]
  cleanup?: unknown
}

/** Answers each channel per repoRoot; a folder with no rows answers git's error envelope. */
function stubChannels(stub: Stub): void {
  mockInvoke.mockImplementation((channel: string, payload: { repoRoot: string }) => {
    const rows = stub.rows[payload.repoRoot]
    if (channel === 'git:local-inventory')
      return Promise.resolve(rows ? { rows } : { error: 'Error: not a git repository' })
    if (channel === 'git:remove-local') return Promise.resolve({ results: stub.removed ?? [] })
    if (channel === 'git:cleanup-run')
      return Promise.resolve(stub.cleanup ?? { removed: [], kept: [] })
    return Promise.resolve({})
  })
}

const TWO_REPOS = {
  '/work/terminator': [mainOf('/work/terminator'), MERGED, OPEN, LOCKED_DIRTY],
  '/work/fluent': [mainOf('/work/fluent'), GONE, IDLE],
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  mockListSessions.mockResolvedValue([OPEN_SESSION])
  mockListWorkspaces.mockResolvedValue({ workspaces: WORKSPACES })
  vi.stubGlobal('electronAPI', {
    extensionBridge: { invoke: mockInvoke, on: () => () => {} },
    terminal: { listSessions: mockListSessions },
    workspace: { list: mockListWorkspaces },
    usage: { record: mockRecordUsage },
  })
})

async function renderAllWorkspaces(stub: Stub = { rows: TWO_REPOS }) {
  stubChannels(stub)
  const view = render(<WorktreeManager allWorkspaces />)
  await screen.findByRole('group', { name: 'fluent' })
  await screen.findByRole('group', { name: 'terminator' })
  return view
}

const checkbox = (name: string) => screen.queryByRole('checkbox', { name: `Select ${name}` })

describe('WorktreeManager — every workspace', () => {
  it('draws one group per workspace with its counts and leaves out a folder git cannot read', async () => {
    await renderAllWorkspaces()
    const terminator = screen.getByRole('group', { name: 'terminator' })
    expect(within(terminator).getByText('/work/terminator')).toBeDefined()
    expect(within(terminator).getByText('4 worktrees')).toBeDefined()
    expect(within(terminator).getByText('1 safe')).toBeDefined()
    const fluent = screen.getByRole('group', { name: 'fluent' })
    expect(within(fluent).getByText('3 worktrees')).toBeDefined()
    expect(screen.queryByRole('group', { name: 'notes' })).toBeNull()
    expect(screen.getByText('7 worktrees in 2 workspaces.')).toBeDefined()
  })

  it('"Remove N safe" asks about exactly the safe rows', async () => {
    const user = userEvent.setup()
    await renderAllWorkspaces()
    await user.click(screen.getByRole('button', { name: 'Remove 2 safe' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Remove 2 worktrees?')).toBeDefined()
    expect(within(dialog).getByText('feature-merged')).toBeDefined()
    expect(within(dialog).getByText('feature-gone')).toBeDefined()
    expect(checkbox('feature-locked')!.getAttribute('aria-checked')).toBe('false')
    expect(checkbox('feature-idle')!.getAttribute('aria-checked')).toBe('false')
  })
})

describe('WorktreeManager — cancelling "Remove N safe"', () => {
  it('leaves no row checked and no remove button behind', async () => {
    const user = userEvent.setup()
    await renderAllWorkspaces()
    await user.click(screen.getByRole('button', { name: 'Remove 2 safe' }))
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' })
    )
    expect(checkbox('feature-merged')!.getAttribute('aria-checked')).toBe('false')
    expect(screen.queryByRole('button', { name: /^Remove \d+$/ })).toBeNull()
  })
})

describe('WorktreeManager — folding a workspace', () => {
  it('hides the rows of a folded workspace and keeps the others', async () => {
    const user = userEvent.setup()
    await renderAllWorkspaces()
    await user.click(screen.getByRole('button', { name: 'terminator', expanded: true }))
    expect(screen.queryByRole('row', { name: /feature-merged/ })).toBeNull()
    expect(screen.getByRole('row', { name: /feature-gone/ })).toBeDefined()
    expect(screen.getByRole('button', { name: 'terminator', expanded: false })).toBeDefined()
  })

  it('folds every workspace from "Collapse all", then opens them from "Expand all"', async () => {
    const user = userEvent.setup()
    await renderAllWorkspaces()
    await user.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(screen.queryByRole('row', { name: /feature-/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(screen.getByRole('row', { name: /feature-merged/ })).toBeDefined()
    expect(screen.getByRole('row', { name: /feature-gone/ })).toBeDefined()
  })

  it('keeps a folded workspace folded when the view opens again', async () => {
    const user = userEvent.setup()
    const view = await renderAllWorkspaces()
    await user.click(screen.getByRole('button', { name: 'terminator', expanded: true }))
    view.unmount()
    await renderAllWorkspaces()
    expect(screen.getByRole('button', { name: 'terminator', expanded: false })).toBeDefined()
  })
})

describe('WorktreeManager — the verdict filter', () => {
  it('counts each verdict and, on "Safe to remove", shows only the safe rows', async () => {
    const user = userEvent.setup()
    await renderAllWorkspaces()
    expect(screen.getByRole('radio', { name: 'All 7' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('radio', { name: 'In use 4' })).toBeDefined()
    await user.click(screen.getByRole('radio', { name: 'Safe to remove 2' }))
    expect(screen.getByRole('row', { name: /feature-merged/ })).toBeDefined()
    expect(screen.getByRole('row', { name: /feature-gone/ })).toBeDefined()
    expect(
      screen.queryByRole('row', { name: /feature-idle|feature-locked|feature-open/ })
    ).toBeNull()
  })

  it('hides a workspace with no row left by the filter', async () => {
    const user = userEvent.setup()
    await renderAllWorkspaces({
      rows: {
        ...TWO_REPOS,
        '/work/fluent': [inventoryRow({ branch: 'feature-gone', upstreamGone: true })],
      },
    })
    await user.click(screen.getByRole('radio', { name: 'In use 3' }))
    expect(screen.getByRole('group', { name: 'terminator' })).toBeDefined()
    expect(screen.queryByRole('group', { name: 'fluent' })).toBeNull()
  })
})

describe('WorktreeManager — blocked rows', () => {
  it('shows a lock with the reason, and no checkbox or remove button, on main and an open terminal', async () => {
    await renderAllWorkspaces()
    expect(screen.getAllByRole('img', { name: 'Main checkout' })).toHaveLength(2)
    expect(screen.getByRole('img', { name: 'Terminal open' })).toBeDefined()
    expect(checkbox('main')).toBeNull()
    expect(checkbox('feature-open')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remove main' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remove feature-open' })).toBeNull()
  })

  it('lets a locked row be selected and removed', async () => {
    await renderAllWorkspaces()
    expect(checkbox('feature-locked')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Remove feature-locked' })).toBeDefined()
    expect(screen.getByText('2 uncommitted changes')).toBeDefined()
  })
})

describe('WorktreeManager — the removal dialog', () => {
  it('says per row what goes, and lists no git commands', async () => {
    const user = userEvent.setup()
    await renderAllWorkspaces()
    await user.click(checkbox('feature-locked')!)
    await user.click(checkbox('feature-merged')!)
    await user.click(checkbox('feature-idle')!)
    await user.click(screen.getByRole('button', { name: 'Remove 3' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Remove 3 worktrees?')).toBeDefined()
    expect(within(dialog).getByText('Deletes 2 uncommitted changes')).toBeDefined()
    expect(within(dialog).getByText('Unlocks it')).toBeDefined()
    expect(within(dialog).getByText('Merged')).toBeDefined()
    expect(within(dialog).getAllByText('Not merged: its commits go')).toHaveLength(2)
    expect(within(dialog).getByText('Remote branches stay.')).toBeDefined()
    expect(within(dialog).queryByText(/git /)).toBeNull()
  })
})

describe('WorktreeManager — confirming a removal', () => {
  it('removes each workspace’s rows from its own repository and counts the use', async () => {
    const user = userEvent.setup()
    const removed = [{ branch: 'feature-merged', worktreePath: null, ok: true }]
    await renderAllWorkspaces({ rows: TWO_REPOS, removed })
    await user.click(checkbox('feature-merged')!)
    await user.click(checkbox('feature-gone')!)
    await user.click(screen.getByRole('button', { name: 'Remove 2' }))
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove 2' })
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const removals = mockInvoke.mock.calls.filter(([c]) => c === 'git:remove-local')
    expect(removals.map(([, payload]) => payload)).toEqual([
      { repoRoot: '/work/terminator', items: [{ branch: 'feature-merged', worktreePath: null }] },
      { repoRoot: '/work/fluent', items: [{ branch: 'feature-gone', worktreePath: null }] },
    ])
    expect(mockRecordUsage).toHaveBeenCalledExactlyOnceWith('worktree-remove', {})
  })
})

const KEPT: RemoveResult[] = [
  { branch: 'feature-merged', worktreePath: null, ok: true },
  { branch: 'feature-locked', worktreePath: null, ok: false, reason: 'open session' },
  { branch: 'feature-gone', worktreePath: null, ok: false, reason: 'fatal: cannot lock ref' },
]

describe('WorktreeManager — a removal git partly refused', () => {
  it('names the kept rows with plain reasons and keeps git’s text out of sight', async () => {
    const user = userEvent.setup()
    await renderAllWorkspaces({ rows: TWO_REPOS, removed: KEPT })
    await user.click(screen.getByRole('button', { name: 'Remove feature-merged' }))
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove 1' })
    )
    const note = await screen.findByRole('status')
    expect(within(note).getByText(/Removed 1 worktree\./)).toBeDefined()
    expect(within(note).getByText(/Kept 2:/)).toBeDefined()
    expect(within(note).getByText(/a terminal runs in it/)).toBeDefined()
    expect(
      within(note)
        .getByText(/git refused it/)
        .getAttribute('title')
    ).toBe('fatal: cannot lock ref')
    expect(screen.queryByText(/fatal: cannot lock ref/)).toBeNull()
    expect(mockRecordUsage).toHaveBeenCalledExactlyOnceWith('worktree-remove', {})
  })
})

const CLEANUP_REPORT = {
  removed: [{ branch: 'feat/rate-limit', worktreePath: null, reason: 'Its pull request merged' }],
  kept: [],
}

describe('WorktreeManager — Clean up now', () => {
  it('runs the cleanup rules once in every workspace, then shows the report', async () => {
    const user = userEvent.setup()
    await renderAllWorkspaces()
    stubChannels({ rows: TWO_REPOS, cleanup: CLEANUP_REPORT })
    mockInvoke.mockClear()
    await user.click(screen.getByRole('button', { name: 'Clean up now' }))
    const report = await screen.findByRole('region', { name: 'Cleanup report' })
    expect(within(report).getAllByText('feat/rate-limit').length).toBeGreaterThan(0)
    await screen.findByRole('button', { name: 'Clean up now' })
    const runs = mockInvoke.mock.calls.filter(([c]) => c === 'git:cleanup-run')
    expect(runs.map(([, p]) => p.repoRoot).sort()).toEqual(['/work/fluent', '/work/terminator'])
    expect(mockRecordUsage).toHaveBeenCalledExactlyOnceWith('worktree-cleanup', {})
  })
})

describe('WorktreeManager — Clean up now while it runs', () => {
  it('shows progress, takes no second press and marks each workspace as it finishes', async () => {
    const user = userEvent.setup()
    await renderAllWorkspaces()
    let finishTerminator: (report: unknown) => void = () => {}
    mockInvoke.mockImplementation((channel: string, payload: { repoRoot: string }) => {
      if (channel !== 'git:cleanup-run') return Promise.resolve({})
      if (payload.repoRoot === '/work/terminator')
        return new Promise((resolve) => (finishTerminator = resolve))
      return new Promise(() => {})
    })
    await user.click(screen.getByRole('button', { name: 'Clean up now' }))
    const busy = screen.getByRole('button', { name: 'Cleaning up, 0 of 2 workspaces' })
    expect((busy as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Refresh' }) as HTMLButtonElement).disabled).toBe(
      true
    )
    expect(
      within(screen.getByRole('group', { name: 'fluent' })).getByText('Checking')
    ).toBeDefined()
    finishTerminator(CLEANUP_REPORT)
    await screen.findByRole('button', { name: 'Cleaning up, 1 of 2 workspaces' })
    const terminator = screen.getByRole('group', { name: 'terminator' })
    expect(within(terminator).getByText('Removed 1')).toBeDefined()
  })
})

describe('WorktreeManager — one repository', () => {
  it('draws a single group and its own summary sentence', async () => {
    stubChannels({ rows: TWO_REPOS })
    render(<WorktreeManager repoRoot="/work/fluent" />)
    expect(await screen.findByText('3 worktrees.')).toBeDefined()
    expect(screen.getAllByRole('group')).toHaveLength(1)
    expect(mockListWorkspaces).not.toHaveBeenCalled()
  })

  it('reloads from the refresh button', async () => {
    const user = userEvent.setup()
    stubChannels({ rows: TWO_REPOS })
    render(<WorktreeManager repoRoot="/work/fluent" />)
    await screen.findByText('3 worktrees.')
    const loads = () => mockInvoke.mock.calls.filter(([c]) => c === 'git:local-inventory').length
    const before = loads()
    await user.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(loads()).toBe(before + 1))
  })
})

describe('WorktreeManager — confirming twice', () => {
  it('shows the confirm button busy and disabled while the removal is running', async () => {
    const user = userEvent.setup()
    await renderAllWorkspaces()
    mockInvoke.mockImplementation(() => new Promise(() => {}))
    await user.click(screen.getByRole('button', { name: 'Remove feature-merged' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Remove 1' }))
    const busy = await within(dialog).findByRole('button', { name: 'Removing…' })
    expect((busy as HTMLButtonElement).disabled).toBe(true)
    await user.click(busy)
    expect(mockInvoke.mock.calls.filter(([c]) => c === 'git:remove-local')).toHaveLength(1)
  })
})

describe('WorktreeManager — the verdict on each row', () => {
  it.each([
    ['feature-merged', 'Safe to remove'],
    ['feature-locked', 'In use'],
    ['feature-open', 'In use'],
  ])('says %s is %s', async (branch, verdict) => {
    await renderAllWorkspaces()
    const row = screen.getByRole('row', { name: new RegExp(branch) })
    expect(within(row).getByText(verdict)).toBeDefined()
  })
})

describe('WorktreeManager — the headline', () => {
  it('states how many worktrees are safe to remove out of all of them', async () => {
    await renderAllWorkspaces()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      '2 of 7 worktrees are safe to remove.'
    )
  })
})
