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

let repoPath = ''
const recent = () => channels()('git:recent-commits', { repoRoot: repoPath })

beforeEach(() => {
  bindRealShell(GIT_FREE_ENV)
  repoPath = newRepo()
  bindWorkspaceRoots(() => [repoPath])
})
afterEach(() => rmSync(repoPath, { recursive: true, force: true }))

describe('git:recent-commits', () => {
  it('lists the newest commits first, each with its short hash and subject', async () => {
    commit(repoPath, 'chore: scaffold rate-limits')
    commit(repoPath, 'feat(limits): add the sliding window')
    commit(repoPath, 'test(limits): cover the window reset')
    const hash = runGitIn(repoPath, ['rev-parse', '--short', 'HEAD'])
    expect(await recent()).toMatchObject({
      commits: [
        { hash, subject: 'test(limits): cover the window reset' },
        { subject: 'feat(limits): add the sliding window' },
        { subject: 'chore: scaffold rate-limits' },
      ],
    })
  })

  it('keeps to the last five', async () => {
    for (const n of [1, 2, 3, 4, 5, 6]) commit(repoPath, `change ${'x'.repeat(n)}`)
    expect(((await recent()) as { commits: unknown[] }).commits).toHaveLength(5)
  })

  it('answers no commits for a branch with none yet', async () => {
    expect(await recent()).toEqual({ commits: [] })
  })
})
