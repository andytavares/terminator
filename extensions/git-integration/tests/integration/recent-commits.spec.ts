import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { registerGitExtensionHandlers } from '../../src/ipc/git.ipc'
import { bindWorkspaceRoots } from '../../src/ipc/repo-root'
import { channelRegistry } from '../unit/support/channels'
import { bindRealShell } from '../unit/support/shell'
import { GIT_FREE_ENV, runGitIn } from '../unit/support/git-repo'

// The Git tab lists the branch's last commits under the commit box, read through
// git:recent-commits against real git.

function newRepo(): string {
  const repo = mkdtempSync(join(tmpdir(), 'recent-commits-'))
  runGitIn(repo, ['init', '-q', '-b', 'main'])
  runGitIn(repo, ['config', 'user.email', 'e@x.dev'])
  runGitIn(repo, ['config', 'user.name', 'E'])
  return repo
}

function commit(repo: string, subject: string): void {
  writeFileSync(join(repo, `${subject.length}.txt`), subject)
  runGitIn(repo, ['add', '.'])
  runGitIn(repo, ['commit', '-q', '-m', subject])
}

function channels() {
  const registry = channelRegistry()
  registerGitExtensionHandlers(registry.register, {
    signOff: () => false,
    maxDisplayedFiles: () => 500,
  })
  return registry.invoke
}

const repo = { path: '' }

describe('git:recent-commits', () => {
  beforeEach(() => {
    bindRealShell(GIT_FREE_ENV)
    repo.path = newRepo()
    bindWorkspaceRoots(() => [repo.path])
  })
  afterEach(() => rmSync(repo.path, { recursive: true, force: true }))

  it('lists the newest commits first, each with its short hash and subject', async () => {
    commit(repo.path, 'chore: scaffold rate-limits')
    commit(repo.path, 'feat(limits): add the sliding window')
    commit(repo.path, 'test(limits): cover the window reset')

    const answer = await channels()('git:recent-commits', { repoRoot: repo.path })
    const hash = runGitIn(repo.path, ['rev-parse', '--short', 'HEAD'])
    expect(answer).toMatchObject({
      commits: [
        { hash, subject: 'test(limits): cover the window reset' },
        { subject: 'feat(limits): add the sliding window' },
        { subject: 'chore: scaffold rate-limits' },
      ],
    })
  })
})

describe('git:recent-commits, at its edges', () => {
  beforeEach(() => {
    bindRealShell(GIT_FREE_ENV)
    repo.path = newRepo()
    bindWorkspaceRoots(() => [repo.path])
  })
  afterEach(() => rmSync(repo.path, { recursive: true, force: true }))

  it('keeps to the last five', async () => {
    for (const n of [1, 2, 3, 4, 5, 6]) commit(repo.path, `change ${'x'.repeat(n)}`)

    const answer = (await channels()('git:recent-commits', { repoRoot: repo.path })) as {
      commits: unknown[]
    }

    expect(answer.commits).toHaveLength(5)
  })

  it('answers no commits for a branch with none yet', async () => {
    expect(await channels()('git:recent-commits', { repoRoot: repo.path })).toEqual({
      commits: [],
    })
  })
})
