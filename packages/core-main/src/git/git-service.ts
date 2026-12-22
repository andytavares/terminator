import { access, readFile, realpath, rm, stat } from 'fs/promises'
import { basename, dirname, join, resolve } from 'path'
import type { Branch, WorktreeInfo } from '../../../core-shared/src/types/index.js'
import type { ChangeStats, WorktreeFailure } from '../../../core-shared/src/schemas/git.schema.js'
import { runTextCommand } from '../shell/command-runner.js'
import { GIT_ENV } from './git-env.js'
import { stopEnvironment } from '../environments/stop-environment.js'

const GIT_TIMEOUT = 10_000
const FETCH_TIMEOUT = 60_000
/** A checkout of a large repository can take minutes. */
const WORKTREE_TIMEOUT = 180_000

export type { WorktreeFailure }

/** A git command that did not succeed: `kind` says whether it ran out of time, was cancelled, or
 * ended with an error, whose words are in `stderr`. */
class GitCommandError extends Error {
  constructor(
    message: string,
    readonly kind: 'timeout' | 'cancelled' | 'failed',
    readonly stderr: string
  ) {
    super(message)
    this.name = 'GitCommandError'
  }
}

/** Runs git and resolves with its trimmed stdout, or rejects with a GitCommandError. Through
 * runTextCommand, so a git still running when the app quits is stopped with whatever it started
 * (stopRunningCommands). */
async function git(
  args: string[],
  cwd: string,
  limits: { timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<string> {
  const { timeoutMs = GIT_TIMEOUT, signal } = limits
  const result = await runTextCommand({ command: 'git', args, cwd, timeoutMs, signal }, GIT_ENV)
  const command = `git ${args.join(' ')}`
  if (result.cancelled) throw new GitCommandError(`Command cancelled: ${command}`, 'cancelled', '')
  if (result.timedOut) {
    throw new GitCommandError(`Command timed out after ${timeoutMs} ms: ${command}`, 'timeout', '')
  }
  if (result.exitCode !== 0) {
    const message = `Command failed: ${command}\n${result.stderr}`
    throw new GitCommandError(message, 'failed', result.stderr)
  }
  return result.stdout.trim()
}

/**
 * Uncommitted change volume for one working tree.
 *
 * `cwd` is the branch's own directory — its worktree path when it has one, the
 * repo root otherwise. Diffing against HEAD counts staged and unstaged work in
 * a single call, which is the number a sidebar row wants: "how much have I
 * changed on this branch". Untracked files are not counted, consistent with
 * `git diff` everywhere else in the app.
 */
export async function getChangeStats(cwd: string): Promise<ChangeStats> {
  let out: string
  try {
    // Without the refresh, a diff after a file is saved unchanged rewrites `.git/index`, which
    // the file watch reports (https://git-scm.com/docs/diff-config). The counts are the same.
    out = await git(['-c', 'diff.autoRefreshIndex=false', 'diff', '--numstat', 'HEAD'], cwd)
  } catch (err) {
    // A repository with no commits has no HEAD to diff against. That is an
    // empty tree, not a failure — every other error still propagates.
    if (err instanceof Error && /unknown revision|ambiguous argument/i.test(err.message)) {
      return { added: 0, removed: 0, files: 0 }
    }
    throw err
  }

  let added = 0
  let removed = 0
  let files = 0
  for (const line of out.split('\n')) {
    // <added>\t<removed>\t<path>. Binary files report '-' in both columns;
    // they are a changed file but contribute no line counts.
    const parts = line.split('\t')
    if (parts.length < 3) continue
    files += 1
    const a = Number(parts[0])
    const r = Number(parts[1])
    if (Number.isFinite(a)) added += a
    if (Number.isFinite(r)) removed += r
  }
  return { added, removed, files }
}

/** Whether `dirPath` or a folder above it holds what git's discovery looks for: a `.git`, or the
 * `HEAD` of a bare repository (https://git-scm.com/docs/git#Documentation/git.txt-GITCEILINGDIRECTORIES).
 * Real paths, as git walks them. */
async function hasRepositoryMarker(dirPath: string): Promise<boolean> {
  for (let dir = await realpath(dirPath); ; dir = dirname(dir)) {
    if ((await exists(join(dir, '.git'))) || (await exists(join(dir, 'HEAD')))) return true
    if (dirname(dir) === dir) return false
  }
}

type Level = 'work-tree' | 'bare' | 'none'

/** What git's discovery finds in one folder: a `.git` folder with a HEAD or a `.git` file that
 * points at its repository (a linked worktree), a bare repository, or neither
 * (https://git-scm.com/docs/gitrepository-layout). */
async function repositoryLevel(dir: string): Promise<Level> {
  const dotGit = join(dir, '.git')
  const found = await stat(dotGit).catch(() => null)
  if (found?.isDirectory() && (await stat(join(dotGit, 'HEAD')).catch(() => null))) {
    return 'work-tree'
  }
  if (found?.isFile() && (await readFile(dotGit, 'utf8')).startsWith('gitdir: ')) return 'work-tree'
  const bare = await Promise.all(['HEAD', 'objects', 'refs'].map((name) => stat(join(dir, name))))
    .then(() => true)
    .catch(() => false)
  return bare ? 'bare' : 'none'
}

/** The checkout that holds `dirPath`, read from the folder tree without running git, so a first
 * /usr/bin/git slower than GIT_TIMEOUT cannot fail it (issue #326). Null when git must decide:
 * no checkout above, or a bare repository first. A real path, as `--show-toplevel` gives. */
export async function workTreeRoot(dirPath: string): Promise<string | null> {
  for (let dir = await realpath(dirPath); ; dir = dirname(dir)) {
    const level = await repositoryLevel(dir)
    if (level === 'work-tree') return dir
    if (level === 'bare' || dirname(dir) === dir) return null
  }
}

/** False without running git when no folder up the tree has a repository marker: on macOS the
 * first /usr/bin/git, an xcrun shim, can take longer than GIT_TIMEOUT (issue #326). Otherwise true
 * or false only when git answered; rejects when it did not (timed out, never started, ended by a
 * signal). Git documents a nonzero exit outside a repository but no code or message, so any
 * nonzero answer means no (https://git-scm.com/docs/git-rev-parse). */
export async function isGitRepo(dirPath: string): Promise<boolean> {
  if (!(await hasRepositoryMarker(dirPath))) return false
  const result = await runTextCommand(
    { command: 'git', args: ['rev-parse', '--git-dir'], cwd: dirPath, timeoutMs: GIT_TIMEOUT },
    GIT_ENV
  )
  if (result.timedOut)
    throw new Error(`git rev-parse timed out after ${GIT_TIMEOUT} ms in ${dirPath}`)
  if (result.didNotRun) throw new Error(`git could not run in ${dirPath}: ${result.stderr.trim()}`)
  return result.exitCode === 0
}

export async function getGitRoot(dirPath: string): Promise<string> {
  return git(['rev-parse', '--show-toplevel'], dirPath)
}

/** The folder that holds the repository's shared git data, the same for a checkout and its worktrees. */
export async function getGitCommonDir(dirPath: string): Promise<string> {
  return realpath(resolve(dirPath, await git(['rev-parse', '--git-common-dir'], dirPath)))
}

/** The repository's own folder, from its shared git data: a checkout's .git folder gives the
 * checkout; a bare repository or a submodule's data folder is its own. */
export function repoRootOfCommonDir(commonDir: string): string {
  return basename(commonDir) === '.git' ? dirname(commonDir) : commonDir
}

/** The branch of the worktree at `cwd`, or null when `cwd` is `projectFolder`'s own checkout, is in
 * another repository, is on a detached HEAD, or git cannot say. The project's own checkout is left
 * out because its branch can change, and the project's branch already follows it. */
export async function worktreeBranch(cwd: string, projectFolder: string): Promise<string | null> {
  try {
    const [agentCheckout, projectCheckout, agentRepository, projectRepository] = await Promise.all([
      getGitRoot(cwd),
      getGitRoot(projectFolder),
      getGitCommonDir(cwd),
      getGitCommonDir(projectFolder),
    ])
    if (agentRepository !== projectRepository || agentCheckout === projectCheckout) return null
    const branch = await getCurrentBranch(cwd)
    return branch === 'HEAD' ? null : branch
  } catch {
    return null
  }
}

export async function getCurrentBranch(dirPath: string): Promise<string> {
  const branch = await git(['branch', '--show-current'], dirPath)
  return branch || 'HEAD'
}

/** One line of `git branch --format=%(HEAD)|%(refname)` as a branch, or null for a ref no
 * configured remote owns, a remote's HEAD, or a pull ref. */
function branchFromRef(line: string, remotePrefixes: string[]): Branch | null {
  const [head, ref] = line.split('|')
  if (ref.startsWith('refs/heads/')) {
    return { name: ref.slice('refs/heads/'.length), isCurrent: head === '*', isRemote: false }
  }
  const prefix = remotePrefixes.find((p) => ref.startsWith(p))
  if (prefix === undefined) return null
  const name = ref.slice(prefix.length)
  if (name === 'HEAD' || name.startsWith('pull/')) return null
  return { name, isCurrent: false, isRemote: true }
}

/** Local branches, then each remote branch whose name nothing local or on another remote already
 * carries; git's checkout and worktree add resolve the bare name to it. */
function withoutShadowedRemotes(branches: Branch[]): Branch[] {
  const local = branches.filter((b) => !b.isRemote)
  const seen = new Set(local.map((b) => b.name))
  const remote = branches.filter((b) => {
    if (!b.isRemote || seen.has(b.name)) return false
    seen.add(b.name)
    return true
  })
  return [...local, ...remote]
}

export async function listBranches(dirPath: string): Promise<Branch[]> {
  // Full refnames: `refname:short` prints a remote-tracking branch as
  // `origin/main`, indistinguishable from a local branch with a slash in it.
  const [output, remotes] = await Promise.all([
    git(['branch', '-a', '--sort=-committerdate', '--format=%(HEAD)|%(refname)'], dirPath),
    git(['remote'], dirPath),
  ])
  // Only refs under a configured remote: a repo can carry stray
  // refs/remotes/pull/<n>/head from a one-off fetch, which no remote owns.
  const prefixes = remotes
    .split('\n')
    .filter(Boolean)
    .map((r) => `refs/remotes/${r}/`)
  const branches = output
    .split('\n')
    .filter(Boolean)
    .map((line) => branchFromRef(line, prefixes))
    .filter((branch): branch is Branch => branch !== null)
  return withoutShadowedRemotes(branches)
}

export async function fetchRemotes(dirPath: string): Promise<void> {
  await git(['fetch', '--all', '--prune'], dirPath, { timeoutMs: FETCH_TIMEOUT })
}

export async function checkoutBranch(dirPath: string, branch: string): Promise<void> {
  await git(['checkout', branch], dirPath)
}

export async function createBranch(dirPath: string, branch: string): Promise<void> {
  await git(['checkout', '-b', branch], dirPath)
}

export async function deleteBranch(dirPath: string, branch: string): Promise<void> {
  await git(['branch', '-D', branch], dirPath)
}

export async function listWorktrees(dirPath: string): Promise<WorktreeInfo[]> {
  const output = await git(['worktree', 'list', '--porcelain'], dirPath)
  const worktrees: WorktreeInfo[] = []
  const blocks = output.split('\n\n').filter(Boolean)

  for (let i = 0; i < blocks.length; i++) {
    const lines = blocks[i].split('\n')
    const wtLine = lines.find((l) => l.startsWith('worktree '))
    const headLine = lines.find((l) => l.startsWith('HEAD '))
    const branchLine = lines.find((l) => l.startsWith('branch '))
    if (wtLine) {
      worktrees.push({
        path: wtLine.slice('worktree '.length),
        branch: branchLine ? branchLine.slice('branch refs/heads/'.length) : 'HEAD',
        isMain: i === 0,
        head: headLine ? headLine.slice('HEAD '.length) : '',
        detached: lines.includes('detached'),
        prunable: lines.some((l) => l.startsWith('prunable ')),
        locked: lines.some((l) => l === 'locked' || l.startsWith('locked ')),
      })
    }
  }
  return worktrees
}

/** Returns the default suggested path for a new worktree.
 *  Defaults to <repoRoot>/.worktrees/<safe-branch>; pass baseDir to override. */
export function suggestWorktreePath(repoRoot: string, branch: string, baseDir?: string): string {
  const safeBranch = branch.replace(/[/\\: ]/g, '-')
  const dir = baseDir ?? join(repoRoot, '.worktrees')
  return join(dir, safeBranch)
}

export interface CreateWorktreeRequest {
  repoRoot: string
  worktreePath: string
  branch: string
  /** Create `branch` with the worktree, rather than check out one that exists. */
  isNewBranch: boolean
}

/** Setting up a worktree did not finish, or could not start; `reason` says which. */
export class WorktreeError extends Error {
  constructor(
    message: string,
    readonly reason: WorktreeFailure
  ) {
    super(message)
    this.name = 'WorktreeError'
  }
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false
  )
}

/** Whether git has a worktree at `path`. Git lists real paths, so a path through a symlink
 * (macOS's /var) is matched by its real path too. */
async function isRegisteredWorktree(repoRoot: string, path: string): Promise<boolean> {
  const real = await realpath(path).catch(() => path)
  const worktrees = await listWorktrees(repoRoot)
  return worktrees.some((worktree) => worktree.path === path || worktree.path === real)
}

async function localBranchExists(repoRoot: string, branch: string): Promise<boolean> {
  return git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], repoRoot).then(
    () => true,
    () => false
  )
}

/** The folder `.git/worktrees` that holds git's record of each worktree, as a real path. */
async function worktreeRecords(repoRoot: string): Promise<string> {
  const common = await git(['rev-parse', '--git-common-dir'], repoRoot)
  return join(await realpath(resolve(repoRoot, common)), 'worktrees')
}

/** Whether `folder` is what an unfinished `git worktree add` leaves: not a worktree git lists,
 * but holding git's `.git` file that points at this repository's worktree records. A folder the
 * person made has no such file, so it is never taken for one. */
async function isLeftover(repoRoot: string, folder: string): Promise<boolean> {
  if (await isRegisteredWorktree(repoRoot, folder)) return false
  const pointer = await readFile(join(folder, '.git'), 'utf8').catch(() => '')
  const gitdir = /^gitdir: (.+)$/m.exec(pointer)?.[1]
  if (gitdir === undefined) return false
  return dirname(resolve(folder, gitdir.trim())) === (await worktreeRecords(repoRoot))
}

/** Says which the folder in the way is, and touches nothing. */
async function refuseExistingFolder(repoRoot: string, worktreePath: string): Promise<void> {
  if (!(await exists(worktreePath))) return
  if (await isLeftover(repoRoot, worktreePath)) {
    throw new WorktreeError(`${worktreePath} is left from a setup that did not finish`, 'leftover')
  }
  throw new WorktreeError(`A folder already exists at ${worktreePath}`, 'path-exists')
}

/** Puts back what a worktree add that failed may have left: git's record of this one worktree,
 * its folder, which did not exist before, and the new branch. Each step is tried on its own, so
 * none of them hides the failure that led here. No prune: it would forget other worktrees too. */
async function undoWorktreeAdd(request: CreateWorktreeRequest, branchExisted: boolean) {
  const { repoRoot, worktreePath, branch, isNewBranch } = request
  await git(['worktree', 'remove', '--force', worktreePath], repoRoot).catch(() => {})
  await rm(worktreePath, { recursive: true, force: true }).catch(() => {})
  if (isNewBranch && !branchExisted) await git(['branch', '-D', branch], repoRoot).catch(() => {})
}

const CHECKED_OUT = /is already checked out at|is already used by worktree at/

function worktreeErrorFor(error: unknown): WorktreeError {
  if (!(error instanceof GitCommandError)) {
    return new WorktreeError(error instanceof Error ? error.message : String(error), 'other')
  }
  if (error.kind === 'timeout')
    return new WorktreeError('Setting up the worktree timed out', 'timeout')
  if (error.kind === 'cancelled')
    return new WorktreeError('Setting up the worktree was cancelled', 'cancelled')
  const reason = CHECKED_OUT.test(error.stderr) ? 'checked-out' : 'other'
  const fatal = error.stderr.split('\n').find((line) => line.startsWith('fatal:'))
  return new WorktreeError(fatal ?? error.message, reason)
}

/** Adds a worktree; on failure it leaves no folder or new branch and throws a WorktreeError. A
 * folder already at `worktreePath` is never touched. `signal` stops it as a timeout does.
 * @param timeoutMs @internal only for tests; the app uses WORKTREE_TIMEOUT. */
export async function createWorktree(
  request: CreateWorktreeRequest,
  signal?: AbortSignal,
  timeoutMs = WORKTREE_TIMEOUT
): Promise<void> {
  const { repoRoot, worktreePath, branch, isNewBranch } = request
  await refuseExistingFolder(repoRoot, worktreePath)
  const branchExisted = isNewBranch && (await localBranchExists(repoRoot, branch))
  const args = isNewBranch
    ? ['worktree', 'add', '-b', branch, worktreePath]
    : ['worktree', 'add', worktreePath, branch]
  try {
    await git(args, repoRoot, { timeoutMs, signal })
  } catch (error) {
    await undoWorktreeAdd(request, branchExisted)
    throw worktreeErrorFor(error)
  }
}

/** Deletes the folder an unfinished setup of `branch` left at `.worktrees/<branch>`. Anything
 * else is refused: another path, a folder the person made, a worktree git lists. The branch stays:
 * nothing shows this call made it, and sending again checks it out. */
export async function removeLeftoverWorktree(
  repoRoot: string,
  worktreePath: string,
  branch: string
): Promise<void> {
  const expected = join(await realpath(repoRoot), '.worktrees', branch)
  const actual = await realpath(worktreePath).catch(() => worktreePath)
  if (actual !== expected || !(await isLeftover(repoRoot, worktreePath))) {
    throw new WorktreeError(`${worktreePath} is not a leftover worktree folder`, 'path-exists')
  }
  await rm(worktreePath, { recursive: true, force: true })
}

/** Stops the worktree's environment, then removes the worktree. */
export async function removeWorktree(
  repoRoot: string,
  worktreePath: string,
  beforeRemoval: (worktree: string) => Promise<void> = stopEnvironment
): Promise<void> {
  await beforeRemoval(worktreePath)
  await git(['worktree', 'remove', '--force', worktreePath], repoRoot)
}
