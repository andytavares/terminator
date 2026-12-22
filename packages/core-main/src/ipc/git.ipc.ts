import { z } from 'zod'
import { defineChannel, type ChannelSpec } from '@terminator/extension-sdk'
import { registerInvokeTable } from './invoke-table.js'
import {
  isGitRepo,
  workTreeRoot,
  getGitRoot,
  getCurrentBranch,
  listBranches,
  fetchRemotes,
  checkoutBranch,
  createBranch,
  deleteBranch,
  suggestWorktreePath,
  createWorktree,
  removeWorktree,
  removeLeftoverWorktree,
  WorktreeError,
  listWorktrees,
  getChangeStats,
} from '../git/git-service.js'
import { excludeBranches } from '../git/branch-exclude.js'
import { branchExcludePatternsFor } from '../git/branch-exclude-settings.js'
import { logger } from '../logger.js'
import { offerEnvironment } from '../environments/offer-environment.js'

const PathSchema = z.object({ path: z.string().min(1) })

/** `work`'s answer; when git cannot give one, its own words go to the log before the caller
 * shows "could not read the repository", so a failure that does not repeat can still be read. */
async function loggedWhenUnanswered<T>(channel: string, path: string, work: () => Promise<T>) {
  try {
    return await work()
  } catch (error) {
    logger.warn(`git could not answer ${channel} for ${path}: ${String(error)}`)
    throw error
  }
}

const PathAndBranchSchema = z.object({ path: z.string().min(1), branch: z.string().min(1) })

const repositoryChannels: ChannelSpec[] = [
  defineChannel({
    channel: 'git:is-repo',
    schema: PathSchema,
    invalid: { isRepo: false },
    run: ({ path }) =>
      loggedWhenUnanswered('git:is-repo', path, async () => {
        const root = await workTreeRoot(path)
        if (root) return { isRepo: true, root }
        if (!(await isGitRepo(path))) return { isRepo: false }
        return { isRepo: true, root: await getGitRoot(path) }
      }),
    onError: (e) => ({ error: String(e) }),
  }),
  defineChannel({
    channel: 'git:change-stats',
    schema: PathSchema,
    invalid: { error: 'VALIDATION_ERROR' },
    run: async ({ path }) => await getChangeStats(path),
    onError: (e) => ({ error: String(e) }),
  }),
]

const branchChannels: ChannelSpec[] = [
  defineChannel({
    channel: 'git:current-branch',
    schema: PathSchema,
    invalid: { error: 'INVALID_PATH' },
    run: ({ path }) =>
      loggedWhenUnanswered('git:current-branch', path, async () => ({
        branch: await getCurrentBranch(path),
      })),
    onError: (e) => ({ error: String(e) }),
  }),
  defineChannel({
    channel: 'git:list-branches',
    schema: PathSchema,
    invalid: { branches: [] },
    run: async ({ path }) => ({
      branches: excludeBranches(await listBranches(path), branchExcludePatternsFor(path)),
    }),
    onError: () => ({ branches: [] }),
  }),
  defineChannel({
    channel: 'git:fetch',
    schema: PathSchema,
    invalid: { error: 'VALIDATION_ERROR' },
    run: async ({ path }) => {
      await fetchRemotes(path)
      return { success: true }
    },
    onError: (e) => ({ error: String(e) }),
  }),
  defineChannel({
    channel: 'git:checkout',
    schema: PathAndBranchSchema,
    invalid: { error: 'VALIDATION_ERROR' },
    run: async ({ path, branch }) => {
      await checkoutBranch(path, branch)
      return { success: true }
    },
    onError: (e) => ({ error: String(e) }),
  }),
  defineChannel({
    channel: 'git:create-branch',
    schema: PathAndBranchSchema,
    invalid: { error: 'VALIDATION_ERROR' },
    run: async ({ path, branch }) => {
      await createBranch(path, branch)
      return { success: true }
    },
    onError: (e) => ({ error: String(e) }),
  }),
  defineChannel({
    channel: 'git:delete-branch',
    schema: PathAndBranchSchema,
    invalid: { error: 'VALIDATION_ERROR' },
    run: async ({ path, branch }) => {
      await deleteBranch(path, branch)
      return { success: true }
    },
    onError: (e) => ({ error: String(e) }),
  }),
]

/** The worktree adds running, by worktree path, so 'git:cancel-worktree' can stop one. */
const addsRunning = new Map<string, AbortController>()

async function createWorktreeCancellably(request: Parameters<typeof createWorktree>[0]) {
  const controller = new AbortController()
  addsRunning.set(request.worktreePath, controller)
  try {
    await createWorktree(request, controller.signal)
    void offerEnvironment(request.worktreePath)
  } finally {
    if (addsRunning.get(request.worktreePath) === controller) {
      addsRunning.delete(request.worktreePath)
    }
  }
}

const worktreeChannels: ChannelSpec[] = [
  defineChannel({
    channel: 'git:suggest-worktree-path',
    schema: z.object({
      repoRoot: z.string().min(1),
      branch: z.string().min(1),
      baseDir: z.string().optional(),
    }),
    invalid: { path: '' },
    run: ({ repoRoot, branch, baseDir }) => ({
      path: suggestWorktreePath(repoRoot, branch, baseDir),
    }),
  }),
  defineChannel({
    channel: 'git:create-worktree',
    schema: z.object({
      repoRoot: z.string().min(1),
      worktreePath: z.string().min(1),
      branch: z.string().min(1),
      isNewBranch: z.boolean(),
    }),
    invalid: { error: 'VALIDATION_ERROR' },
    run: async (request) => {
      await createWorktreeCancellably(request)
      return { success: true }
    },
    // A WorktreeError's message is git's own words; String(e) would add its class name.
    onError: (e) =>
      e instanceof WorktreeError
        ? { error: e.message, reason: e.reason }
        : { error: String(e), reason: 'other' },
  }),
  defineChannel({
    channel: 'git:cancel-worktree',
    schema: z.object({ worktreePath: z.string().min(1) }),
    invalid: { cancelled: false },
    run: ({ worktreePath }) => {
      const running = addsRunning.get(worktreePath)
      running?.abort()
      return { cancelled: running !== undefined }
    },
  }),
  defineChannel({
    channel: 'git:remove-leftover-worktree',
    schema: z.object({
      repoRoot: z.string().min(1),
      worktreePath: z.string().min(1),
      branch: z.string().min(1),
    }),
    invalid: { error: 'VALIDATION_ERROR' },
    run: async ({ repoRoot, worktreePath, branch }) => {
      await removeLeftoverWorktree(repoRoot, worktreePath, branch)
      return { success: true }
    },
    onError: (e) => ({ error: String(e) }),
  }),
  defineChannel({
    channel: 'git:remove-worktree',
    schema: z.object({ repoRoot: z.string().min(1), worktreePath: z.string().min(1) }),
    invalid: { error: 'VALIDATION_ERROR' },
    run: async ({ repoRoot, worktreePath }) => {
      await removeWorktree(repoRoot, worktreePath)
      return { success: true }
    },
    onError: (e) => ({ error: String(e) }),
  }),
  defineChannel({
    channel: 'git:list-worktrees',
    schema: PathSchema,
    invalid: { worktrees: [] },
    run: async ({ path }) => ({ worktrees: await listWorktrees(path) }),
    onError: () => ({ worktrees: [] }),
  }),
]

export function registerGitHandlers(): void {
  registerInvokeTable([...repositoryChannels, ...branchChannels, ...worktreeChannels])
}
// git:status, git:diff-file, git:stage, git:unstage, git:commit, git:pr-status, git:pr-create
// are registered by the git-integration extension via api.ipc.registerHandler()
