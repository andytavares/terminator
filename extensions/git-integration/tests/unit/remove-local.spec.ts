import { describe, it, expect } from 'vitest'
import { removeLocalItems, type RemoveShell } from '../../src/git/remove-local'
import type { WorktreeEntry } from '../../src/git/local-inventory'

interface Call {
  cwd: string
  args: string[]
}

interface FakeShellOptions {
  mainWorktree?: string
  currentBranch?: string
  /** Worktrees git lists besides the main one; a path not here is already gone. */
  worktrees?: Array<{ path: string; locked?: boolean }>
  /** Branches `rev-parse --verify` does not find. */
  missingBranches?: string[]
  projects?: Array<{ id: string; name: string; worktreePath?: string }>
  sessions?: Array<{ cwd: string; projectId?: string }>
  failOn?: (args: string[]) => string | null
}

/** The main worktree, then the ones the options list. */
function listedWorktrees(options: FakeShellOptions): WorktreeEntry[] {
  const main = { path: options.mainWorktree ?? '/repo', locked: false }
  return [main, ...(options.worktrees ?? [])].map((worktree) => ({
    path: worktree.path,
    branch: null,
    detached: false,
    prunable: false,
    locked: worktree.locked === true,
  }))
}

/** A RemoveShell over recorded calls; git answers from `failOn`, success otherwise. */
function recordingShell(options: FakeShellOptions) {
  const calls: Call[] = []
  const deleted: string[] = []
  const removedFolders: string[] = []
  const shell: RemoveShell = {
    exec: async (cwd, args) => {
      calls.push({ cwd, args })
      if (args[1] === '--abbrev-ref') return options.currentBranch ?? 'main'
      if (
        args[1] === '--verify' &&
        options.missingBranches?.some((b) => args[3] === `refs/heads/${b}`)
      )
        throw new Error('exit 1')
      const failure = options.failOn?.(args)
      if (failure) throw new Error(failure)
      return ''
    },
    listWorktrees: async () => {
      calls.push({ cwd: '', args: ['worktree', 'list'] })
      return listedWorktrees(options)
    },
    listProjects: async () => options.projects ?? [],
    listSessions: async () => options.sessions ?? [],
    deleteProject: (id) => deleted.push(id),
    removeFolder: async (path) => void removedFolders.push(path),
  }
  return { shell, calls, deleted, removedFolders }
}

const gitArgs = (calls: Call[]) => calls.map((c) => c.args.join(' '))

describe('removeLocalItems — refusals', () => {
  it('refuses the main worktree and the current branch', async () => {
    const { shell, calls } = recordingShell({ currentBranch: 'main' })
    const { results } = await removeLocalItems('/repo', shell, [
      { branch: null, worktreePath: '/repo' },
      { branch: 'main', worktreePath: null },
    ])
    expect(results).toEqual([
      { branch: null, worktreePath: '/repo', ok: false, reason: 'main worktree' },
      { branch: 'main', worktreePath: null, ok: false, reason: 'current branch' },
    ])
    expect(calls.filter((c) => c.args[0] === 'branch')).toEqual([])
  })
})

const removalItem = (branch: string | null, worktreePath: string | null) => ({
  branch,
  worktreePath,
})

const FEATURE = '/repo/.worktrees/feature'
const FIX = '/repo/.worktrees/fix'
const FIX_PROJECT = [{ id: 'p1', name: 'Fix', worktreePath: FIX }]

describe('removeLocalItems — removal', () => {
  it('force-removes the worktree, force-deletes the branch, and prunes once', async () => {
    const { shell, calls } = recordingShell({ worktrees: [{ path: FEATURE }] })
    const { results } = await removeLocalItems('/repo', shell, [removalItem('feature', FEATURE)])
    expect(gitArgs(calls)).toEqual([
      'worktree list',
      'rev-parse --abbrev-ref HEAD',
      'worktree list',
      `worktree remove --force ${FEATURE}`,
      'rev-parse --verify --quiet refs/heads/feature',
      'branch -D feature',
      'worktree prune',
    ])
    expect(results).toEqual([{ branch: 'feature', worktreePath: FEATURE, ok: true }])
  })

  it('unlocks a locked worktree before it removes it', async () => {
    const { shell, calls } = recordingShell({ worktrees: [{ path: FEATURE, locked: true }] })
    const { results } = await removeLocalItems('/repo', shell, [removalItem(null, FEATURE)])
    const worktreeCommands = gitArgs(calls).filter((args) => args.includes(FEATURE))
    expect(worktreeCommands).toEqual([
      `worktree unlock ${FEATURE}`,
      `worktree remove --force ${FEATURE}`,
    ])
    expect(results[0]).toMatchObject({ ok: true })
  })
})

describe('removeLocalItems — git refuses the forced removal', () => {
  it('deletes the folder itself, prunes, and reports the item removed', async () => {
    const { shell, calls, removedFolders } = recordingShell({
      worktrees: [{ path: FEATURE }],
      failOn: (args) => (args[1] === 'remove' ? 'fatal: validation failed' : null),
    })
    const { results } = await removeLocalItems('/repo', shell, [removalItem(null, FEATURE)])
    expect(removedFolders).toEqual([FEATURE])
    expect(gitArgs(calls).filter((args) => args === 'worktree prune')).toHaveLength(2)
    expect(results[0]).toMatchObject({ ok: true })
  })
})

describe('removeLocalItems — already gone', () => {
  it('counts a worktree git no longer lists as removed, without a remove command', async () => {
    const { shell, calls, deleted } = recordingShell({ projects: FIX_PROJECT })
    const { results } = await removeLocalItems('/repo', shell, [removalItem(null, FIX)])
    expect(gitArgs(calls).some((args) => args.startsWith('worktree remove'))).toBe(false)
    expect(results[0]).toMatchObject({ ok: true })
    expect(deleted).toEqual(['p1'])
  })

  it('counts a branch that no longer exists as removed, without a branch command', async () => {
    const { shell, calls } = recordingShell({ missingBranches: ['stale'] })
    const { results } = await removeLocalItems('/repo', shell, [removalItem('stale', null)])
    expect(gitArgs(calls).some((args) => args.startsWith('branch '))).toBe(false)
    expect(results).toEqual([{ branch: 'stale', worktreePath: null, ok: true }])
  })
})

describe('removeLocalItems — failures', () => {
  it('reports a failed item with git’s message and keeps going', async () => {
    const { shell, calls } = recordingShell({
      worktrees: [{ path: FIX, locked: true }],
      failOn: (args) => (args[1] === 'unlock' ? 'fatal: cannot unlock' : null),
    })
    const { results } = await removeLocalItems('/repo', shell, [
      removalItem('fix', FIX),
      removalItem('other', null),
    ])
    expect(results).toEqual([
      { branch: 'fix', worktreePath: FIX, ok: false, reason: 'fatal: cannot unlock' },
      { branch: 'other', worktreePath: null, ok: true },
    ])
    // The branch stays too: the item failed as a whole. Prune still runs.
    expect(gitArgs(calls)).toContain('worktree prune')
    expect(gitArgs(calls)).not.toContain('branch -D fix')
  })
})

describe('removeLocalItems — the project of a removed worktree', () => {
  it('deletes the Terminator project of a removed worktree', async () => {
    const { shell, deleted } = recordingShell({ worktrees: [{ path: FIX }], projects: FIX_PROJECT })
    await removeLocalItems('/repo', shell, [removalItem(null, FIX)])
    expect(deleted).toEqual(['p1'])
  })

  it('keeps the project when the removal failed', async () => {
    const { shell, deleted } = recordingShell({
      worktrees: [{ path: FIX, locked: true }],
      projects: FIX_PROJECT,
      failOn: (args) => (args[1] === 'unlock' ? 'fatal: nope' : null),
    })
    await removeLocalItems('/repo', shell, [removalItem(null, FIX)])
    expect(deleted).toEqual([])
  })
})

describe('removeLocalItems — a worktree with an open session', () => {
  const OPEN = '/repo/.worktrees/open'

  it('refuses a worktree a terminal runs in', async () => {
    const { shell, calls } = recordingShell({
      worktrees: [{ path: OPEN }],
      sessions: [{ cwd: `${OPEN}/src` }],
    })
    const { results } = await removeLocalItems('/repo', shell, [removalItem('open', OPEN)])
    expect(results).toEqual([
      { branch: 'open', worktreePath: OPEN, ok: false, reason: 'open session' },
    ])
    expect(gitArgs(calls).some((args) => args.startsWith('worktree remove'))).toBe(false)
    expect(gitArgs(calls).some((args) => args.startsWith('branch -'))).toBe(false)
  })

  it('refuses a worktree whose project card has a terminal, even one that runs elsewhere', async () => {
    const { shell } = recordingShell({
      projects: [{ id: 'p9', name: 'Open', worktreePath: OPEN }],
      sessions: [{ cwd: '/somewhere/else', projectId: 'p9' }],
    })
    const { results } = await removeLocalItems('/repo', shell, [removalItem('open', OPEN)])
    expect(results[0]).toMatchObject({ ok: false, reason: 'open session' })
  })

  it('does not treat a sibling folder with the same prefix as the same worktree', async () => {
    const { shell } = recordingShell({ sessions: [{ cwd: `${OPEN}-other` }] })
    const { results } = await removeLocalItems('/repo', shell, [removalItem(null, OPEN)])
    expect(results[0]).toMatchObject({ ok: true })
  })
})

describe('removeLocalItems — the branch fails after the worktree went', () => {
  it('reports the failure but still removes the project card of the deleted folder', async () => {
    const { shell, deleted } = recordingShell({
      worktrees: [{ path: FIX }],
      projects: FIX_PROJECT,
      failOn: (args) => (args[0] === 'branch' ? 'error: cannot lock ref' : null),
    })
    const { results } = await removeLocalItems('/repo', shell, [removalItem('fix', FIX)])
    expect(results[0]).toMatchObject({ ok: false, reason: 'error: cannot lock ref' })
    expect(deleted).toEqual(['p1'])
  })
})
