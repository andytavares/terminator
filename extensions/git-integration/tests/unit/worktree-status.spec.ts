import { describe, it, expect } from 'vitest'
import {
  worktreeStatus,
  worktreeVerdict,
  type ViewRow,
} from '../../src/components/worktrees/worktree-status'

function viewRow(overrides: Partial<ViewRow>): ViewRow {
  return {
    repoRoot: '/repo',
    branch: 'feature',
    tip: 'abc',
    worktreePath: '/repo/.worktrees/feature',
    isMain: false,
    isCurrent: false,
    lastCommitAt: 1700000000000,
    createdAt: null,
    modifiedAt: null,
    merged: false,
    upstream: null,
    upstreamGone: false,
    ahead: 0,
    behind: 0,
    prunable: false,
    locked: false,
    isAgent: false,
    project: null,
    session: null,
    ...overrides,
  }
}

const SESSION = { sessionId: 's1', projectId: 'p1', tabTitle: 'Fix', type: 'terminal' }
const DIRTY = { changes: { tracked: 1, untracked: 0 } }

describe('worktreeStatus — the first matching status wins', () => {
  it.each([
    ['Main checkout', 'neutral', { isMain: true, isCurrent: true, session: SESSION, merged: true }],
    ['Current branch', 'neutral', { isCurrent: true, session: SESSION, locked: true }],
    ['Terminal open', 'neutral', { session: SESSION, locked: true, ...DIRTY }],
    ['Locked', 'waiting', { locked: true, ...DIRTY, prunable: true }],
    ['Uncommitted work', 'waiting', { changes: { tracked: 0, untracked: 2 }, prunable: true }],
    ['Folder missing', 'neutral', { prunable: true, merged: true }],
    ['Merged', 'good', { merged: true, upstreamGone: true }],
    ['Upstream gone', 'neutral', { upstreamGone: true }],
  ] as const)('is %s (%s)', (text, tone, overrides) => {
    expect(worktreeStatus(viewRow(overrides))).toEqual({ text, tone })
  })

  it('is none for an idle branch with no changes', () => {
    expect(worktreeStatus(viewRow({ changes: { tracked: 0, untracked: 0 } }))).toBeNull()
  })
})

describe('worktreeVerdict — what removing the row would cost', () => {
  it.each([
    ['In use', { isMain: true, merged: true }],
    ['In use', { isCurrent: true, merged: true }],
    ['In use', { session: SESSION, merged: true }],
    ['In use', { locked: true, merged: true }],
    ['Has changes', { ...DIRTY, merged: true }],
    ['Has changes', { ahead: 2 }],
    ['Safe to remove', { merged: true }],
    ['Safe to remove', { upstreamGone: true }],
    ['Safe to remove', { prunable: true }],
  ] as const)('is %s for %o', (verdict, overrides) => {
    expect(worktreeVerdict(viewRow(overrides))?.text).toBe(verdict)
  })

  it('gives no verdict for an idle branch that is neither merged nor ahead', () => {
    expect(worktreeVerdict(viewRow({}))).toBeNull()
  })
})
