import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  createWorktree,
  getCurrentBranch,
  removeLeftoverWorktree,
  WorktreeError,
  type WorktreeFailure,
} from '../../../src/git/git-service'
import { makeTempDir } from '../../../../test-support/src/temp-dir'
import { eventually } from '../../../../test-support/src/eventually'

// Each lane of a task is a branch of its own in a worktree beside the repository, made by real git.

/** A repository with one commit, so a new branch has something to start from. */
function repositoryWithACommit(): string {
  const repo = makeTempDir('create-worktree-')
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'Start')
  return repo
}

function gitIn(repo: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8' })
}

function branchExists(repo: string, branch: string): boolean {
  return gitIn(repo, 'branch', '--list', branch).trim() !== ''
}

/** Makes every checkout stop on a command that never ends, after leaving `marker`, as a slow
 * checkout of a large repository would. */
function hangEveryCheckout(repo: string): string {
  const marker = join(repo, 'checkout-started')
  const hook = join(repo, '.git', 'hooks', 'post-checkout')
  writeFileSync(hook, `#!/bin/sh\ntouch '${marker}'\nexec sleep 60\n`, { mode: 0o755 })
  return marker
}

/** What createWorktree rejected with, which must be a WorktreeError. */
async function failureOf(attempt: Promise<void>): Promise<WorktreeFailure> {
  const error = await attempt.then(
    () => undefined,
    (e: unknown) => e
  )
  expect(error).toBeInstanceOf(WorktreeError)
  return (error as WorktreeError).reason
}

/** What a killed `git worktree add` leaves: the folder, half filled, with its `.git` file pointing
 * at a record under `.git/worktrees` that git already removed. */
function leftoverOf(repo: string, branch: string): string {
  const worktreePath = join(repo, '.worktrees', branch)
  mkdirSync(worktreePath, { recursive: true })
  writeFileSync(join(worktreePath, '.git'), `gitdir: ${join(repo, '.git', 'worktrees', branch)}\n`)
  writeFileSync(join(worktreePath, 'half-copied.txt'), 'x')
  return worktreePath
}

/** A folder the person made at a worktree's path: no `.git` file of git's. */
function handMadeFolder(repo: string, branch: string): string {
  const folder = join(repo, '.worktrees', branch)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'notes.txt'), 'mine')
  return folder
}

/** A second worktree whose folder has gone, so git counts it stale; prune would forget it. */
function staleWorktree(repo: string): void {
  const elsewhere = join(repo, '.worktrees', 'on-a-drive')
  gitIn(repo, 'worktree', 'add', '-q', '-b', 'on-a-drive', elsewhere)
  execFileSync('rm', ['-rf', elsewhere])
}

const recorded = (repo: string) => gitIn(repo, 'worktree', 'list', '--porcelain')

describe('createWorktree', () => {
  it('checks out a new branch in its own folder and leaves the repository on its branch', async () => {
    const repo = repositoryWithACommit()
    const worktreePath = join(repo, '.worktrees', 'rate-limits')

    await createWorktree({ repoRoot: repo, worktreePath, branch: 'rate-limits', isNewBranch: true })

    expect(await getCurrentBranch(worktreePath)).toBe('rate-limits')
    expect(await getCurrentBranch(repo)).toBe('main')
  })
})

describe('createWorktree — a checkout that does not finish', () => {
  it('reports a timeout and leaves no folder and no new branch', async () => {
    const repo = repositoryWithACommit()
    hangEveryCheckout(repo)
    const worktreePath = join(repo, '.worktrees', 'rate-limits')
    const request = { repoRoot: repo, worktreePath, branch: 'rate-limits', isNewBranch: true }

    const reason = await failureOf(createWorktree(request, undefined, 500))

    expect(reason).toBe('timeout')
    expect(existsSync(worktreePath)).toBe(false)
    expect(branchExists(repo, 'rate-limits')).toBe(false)
    expect(gitIn(repo, 'worktree', 'list', '--porcelain')).not.toContain('rate-limits')
  })

  it('reports it cancelled and leaves no folder and no new branch', async () => {
    const repo = repositoryWithACommit()
    const marker = hangEveryCheckout(repo)
    const worktreePath = join(repo, '.worktrees', 'rate-limits')
    const cancel = new AbortController()
    const request = { repoRoot: repo, worktreePath, branch: 'rate-limits', isNewBranch: true }

    const attempt = createWorktree(request, cancel.signal)
    await eventually(() => expect(existsSync(marker)).toBe(true))
    cancel.abort()

    expect(await failureOf(attempt)).toBe('cancelled')
    expect(existsSync(worktreePath)).toBe(false)
    expect(branchExists(repo, 'rate-limits')).toBe(false)
  })
})

describe('createWorktree — a checkout of an existing branch that does not finish', () => {
  it('keeps the branch', async () => {
    const repo = repositoryWithACommit()
    gitIn(repo, 'branch', 'rate-limits')
    hangEveryCheckout(repo)
    const worktreePath = join(repo, '.worktrees', 'rate-limits')
    const request = { repoRoot: repo, worktreePath, branch: 'rate-limits', isNewBranch: false }

    await failureOf(createWorktree(request, undefined, 500))

    expect(branchExists(repo, 'rate-limits')).toBe(true)
  })
})

describe('createWorktree — a folder in the way', () => {
  it('reports a leftover and touches nothing when an unfinished setup left the folder', async () => {
    const repo = repositoryWithACommit()
    const worktreePath = leftoverOf(repo, 'rate-limits')
    const request = { repoRoot: repo, worktreePath, branch: 'rate-limits', isNewBranch: true }

    expect(await failureOf(createWorktree(request))).toBe('leftover')
    expect(existsSync(join(worktreePath, 'half-copied.txt'))).toBe(true)
  })

  it('reports path-exists, not a leftover, for a folder the person made', async () => {
    const repo = repositoryWithACommit()
    const folder = handMadeFolder(repo, 'rate-limits')
    const request = {
      repoRoot: repo,
      worktreePath: folder,
      branch: 'rate-limits',
      isNewBranch: true,
    }

    expect(await failureOf(createWorktree(request))).toBe('path-exists')
    expect(existsSync(join(folder, 'notes.txt'))).toBe(true)
  })

  it('keeps the record of another stale worktree when an add fails', async () => {
    const repo = repositoryWithACommit()
    staleWorktree(repo)
    hangEveryCheckout(repo)
    const worktreePath = join(repo, '.worktrees', 'rate-limits')
    const request = { repoRoot: repo, worktreePath, branch: 'rate-limits', isNewBranch: true }

    await failureOf(createWorktree(request, undefined, 500))

    expect(recorded(repo)).toContain('on-a-drive')
  })
})

describe('createWorktree — a branch checked out elsewhere', () => {
  it('reports checked-out and leaves no folder', async () => {
    const repo = repositoryWithACommit()
    const first = join(repo, '.worktrees', 'first')
    const second = join(repo, '.worktrees', 'second')
    await createWorktree({
      repoRoot: repo,
      worktreePath: first,
      branch: 'rate-limits',
      isNewBranch: true,
    })

    const reason = await failureOf(
      createWorktree({
        repoRoot: repo,
        worktreePath: second,
        branch: 'rate-limits',
        isNewBranch: false,
      })
    )

    expect(reason).toBe('checked-out')
    expect(existsSync(second)).toBe(false)
    expect(branchExists(repo, 'rate-limits')).toBe(true)
  })
})

describe('createWorktree — any other failure', () => {
  it('names the fatal line of git', async () => {
    const repo = repositoryWithACommit()
    const request = {
      repoRoot: repo,
      worktreePath: join(repo, '.worktrees', 'ghost'),
      branch: 'no-such-branch',
      isNewBranch: false,
    }

    const error = await createWorktree(request).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(WorktreeError)
    expect((error as WorktreeError).reason).toBe('other')
    expect((error as WorktreeError).message).toMatch(/^fatal: /)
  })
})

describe('removeLeftoverWorktree — what it removes', () => {
  it('deletes the leftover folder and keeps the branch', async () => {
    const repo = repositoryWithACommit()
    gitIn(repo, 'branch', 'rate-limits')
    const worktreePath = leftoverOf(repo, 'rate-limits')

    await removeLeftoverWorktree(repo, worktreePath, 'rate-limits')

    expect(existsSync(worktreePath)).toBe(false)
    expect(branchExists(repo, 'rate-limits')).toBe(true)
  })

  it('keeps the record of another stale worktree', async () => {
    const repo = repositoryWithACommit()
    staleWorktree(repo)
    const worktreePath = leftoverOf(repo, 'rate-limits')

    await removeLeftoverWorktree(repo, worktreePath, 'rate-limits')

    expect(recorded(repo)).toContain('on-a-drive')
  })
})

describe('removeLeftoverWorktree — what it refuses', () => {
  it('refuses a folder the person made and keeps it', async () => {
    const repo = repositoryWithACommit()
    const folder = handMadeFolder(repo, 'rate-limits')

    await expect(removeLeftoverWorktree(repo, folder, 'rate-limits')).rejects.toThrow()

    expect(existsSync(join(folder, 'notes.txt'))).toBe(true)
  })

  it('refuses a path that is not the branch folder under .worktrees, and keeps it', async () => {
    const repo = repositoryWithACommit()
    leftoverOf(repo, 'rate-limits')

    await expect(
      removeLeftoverWorktree(repo, join(repo, '.worktrees'), 'rate-limits')
    ).rejects.toThrow()

    expect(existsSync(join(repo, '.worktrees', 'rate-limits'))).toBe(true)
  })

  it('refuses a registered worktree and keeps it', async () => {
    const repo = repositoryWithACommit()
    const worktreePath = join(repo, '.worktrees', 'rate-limits')
    await createWorktree({ repoRoot: repo, worktreePath, branch: 'rate-limits', isNewBranch: true })

    await expect(removeLeftoverWorktree(repo, worktreePath, 'rate-limits')).rejects.toThrow()

    expect(await getCurrentBranch(worktreePath)).toBe('rate-limits')
  })
})
