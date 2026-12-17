import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { removeLocalItems, type RemoveShell } from '../../src/git/remove-local'
import type { WorktreeEntry } from '../../src/git/local-inventory'
import { makeTempDir } from '../../../../packages/test-support/src/temp-dir'

// Real git in a temp repository: each case git refused before removal forced it.
function realGitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  delete env['GIT_DIR']
  delete env['GIT_WORK_TREE']
  return env
}

function gitSync(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: realGitEnv(), stdio: 'pipe' })
}

/** The worktrees as the core lists them, read from real git's own list. */
async function realWorktrees(repoRoot: string): Promise<WorktreeEntry[]> {
  return gitSync(repoRoot, ['worktree', 'list', '--porcelain'])
    .trim()
    .split('\n\n')
    .map((block) => {
      const lines = block.split('\n')
      return {
        path: lines[0].slice('worktree '.length),
        branch: null,
        detached: lines.includes('detached'),
        prunable: false,
        locked: lines.some((l) => l === 'locked' || l.startsWith('locked ')),
      }
    })
}

const realGitShell = (): RemoveShell => ({
  exec: async (cwd, args) => gitSync(cwd, args),
  listWorktrees: realWorktrees,
  listProjects: async () => [],
  listSessions: async () => [],
  deleteProject: () => {},
  removeFolder: (path) => rm(path, { recursive: true, force: true }),
})

function initRepo(parent: string): string {
  const repo = join(parent, 'app')
  gitSync(parent, ['init', '-q', '-b', 'main', 'app'])
  gitSync(repo, ['config', 'user.name', 'Test'])
  gitSync(repo, ['config', 'user.email', 'test@example.com'])
  gitSync(repo, ['config', 'commit.gpgsign', 'false'])
  gitSync(repo, ['commit', '-q', '--allow-empty', '-m', 'seed'])
  gitSync(parent, ['init', '-q', '--bare', 'origin.git'])
  gitSync(repo, ['remote', 'add', 'origin', join(parent, 'origin.git')])
  gitSync(repo, ['push', '-q', '-u', 'origin', 'main'])
  return repo
}

/** A worktree with an untracked file, a locked one, and a branch merged into main whose
 *  upstream lacks its last commit, so `git branch -d` calls it not fully merged. */
async function seedRepo(parent: string) {
  const repo = initRepo(parent)
  const dirty = join(parent, 'wt-dirty')
  const locked = join(parent, 'wt-locked')
  gitSync(repo, ['worktree', 'add', '-q', '-b', 'dirty', dirty])
  await writeFile(join(dirty, 'notes.txt'), 'scratch')
  gitSync(repo, ['worktree', 'add', '-q', '-b', 'locked', locked])
  gitSync(repo, ['worktree', 'lock', locked])
  gitSync(repo, ['checkout', '-q', '-b', 'behind'])
  gitSync(repo, ['push', '-q', '-u', 'origin', 'behind'])
  gitSync(repo, ['commit', '-q', '--allow-empty', '-m', 'unpushed'])
  gitSync(repo, ['checkout', '-q', 'main'])
  gitSync(repo, ['merge', '-q', '--ff-only', 'behind'])
  return { repo, dirty, locked }
}

describe('removeLocalItems over real git', () => {
  it('removes a dirty worktree, a locked one and a merged branch whose upstream is behind', async () => {
    const { repo, dirty, locked } = await seedRepo(makeTempDir('gi-remove-'))
    const { results } = await removeLocalItems(repo, realGitShell(), [
      { branch: 'dirty', worktreePath: dirty },
      { branch: 'locked', worktreePath: locked },
      { branch: 'behind', worktreePath: null },
    ])
    expect(results.map((r) => [r.branch, r.ok, r.reason])).toEqual([
      ['dirty', true, undefined],
      ['locked', true, undefined],
      ['behind', true, undefined],
    ])
    expect((await realWorktrees(repo)).map((w) => w.path)).toEqual([repo])
    expect(gitSync(repo, ['branch', '--format=%(refname:short)']).trim()).toBe('main')
  })
})
