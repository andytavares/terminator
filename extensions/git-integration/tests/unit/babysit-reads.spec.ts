import { describe, it, expect, vi } from 'vitest'
import type { GithubApiRequest } from '@terminator/extension-sdk'
import { babysitReads } from '../../src/ipc/github/babysit-reads'
import type { GithubContext } from '../../src/ipc/github/context'
import { bindShellToAnswers } from './support/shell'

const CWD = '/work/widgets-login'

const author = (login: string) => ({ author: { login } })
const PR_NODE = {
  number: 275,
  state: 'OPEN',
  isDraft: true,
  mergeStateStatus: 'BEHIND',
  reviewDecision: 'CHANGES_REQUESTED',
  repository: { nameWithOwner: 'acme/widgets' },
  latestChecks: {
    nodes: [
      {
        commit: {
          statusCheckRollup: {
            contexts: {
              nodes: [
                { __typename: 'CheckRun', name: 'E2E', status: 'COMPLETED', conclusion: 'FAILURE' },
              ],
            },
          },
        },
      },
    ],
  },
  reviewThreads: {
    nodes: [
      { isResolved: true, path: 'src/a.ts', line: 1, comments: { nodes: [] } },
      {
        isResolved: false,
        path: 'src/login.ts',
        line: 42,
        comments: { nodes: [{ ...author('reviewer'), body: 'Handle the redirect.' }] },
      },
    ],
  },
  comments: { nodes: [{ ...author('reviewer'), body: 'Why?', createdAt: '2026-12-06T10:05:00Z' }] },
  reviews: {
    nodes: [
      { ...author('reviewer'), body: '', submittedAt: '2026-12-06T10:06:00Z' },
      { ...author('lead'), body: 'Split this.', submittedAt: '2026-12-06T10:07:00Z' },
    ],
  },
}

function contextAnswering(nodes: unknown[]) {
  const api = vi.fn(async (_root: string, _request: GithubApiRequest) =>
    JSON.stringify({ data: { repository: { pullRequests: { nodes } } } })
  )
  const ctx = {
    noCheckoutCwd: '/storage',
    api,
    ownerAndName: async () => ({ owner: 'acme', repo: 'widgets' }),
    viewer: async () => 'andrew',
  } as unknown as GithubContext
  return { ctx, api }
}

describe('babysitReads.pullRequestIn', () => {
  it('asks for the pull request of the checked-out branch', async () => {
    bindShellToAnswers(() => 'feat/login\n')
    const { ctx, api } = contextAnswering([PR_NODE])
    await babysitReads(ctx).pullRequestIn(CWD)
    expect(api.mock.calls[0][1].fields).toMatchObject({ o: 'acme', r: 'widgets', b: 'feat/login' })
  })
})

describe('babysitReads.pullRequestIn: the facts', () => {
  it('reads what blocks the merge, leaving out resolved threads and empty reviews', async () => {
    bindShellToAnswers(() => 'feat/login\n')
    const { ctx } = contextAnswering([PR_NODE])
    expect(await babysitReads(ctx).pullRequestIn(CWD)).toEqual({
      repo: 'acme/widgets',
      number: 275,
      state: 'open',
      isDraft: true,
      mergeStateStatus: 'behind',
      changesRequested: true,
      checks: [{ name: 'E2E', state: 'failed' }],
      threads: [
        { path: 'src/login.ts', line: 42, author: 'reviewer', body: 'Handle the redirect.' },
      ],
      comments: [
        { author: 'reviewer', body: 'Why?', createdAt: '2026-12-06T10:05:00Z' },
        { author: 'lead', body: 'Split this.', createdAt: '2026-12-06T10:07:00Z' },
      ],
    })
  })
})

describe('babysitReads.pullRequestIn: no pull request', () => {
  it('is null when the branch has no pull request', async () => {
    bindShellToAnswers(() => 'feat/login\n')
    const { ctx } = contextAnswering([])
    expect(await babysitReads(ctx).pullRequestIn(CWD)).toBeNull()
  })

  it('is null on a detached HEAD, without asking GitHub', async () => {
    bindShellToAnswers(() => '\n')
    const { ctx, api } = contextAnswering([PR_NODE])
    expect(await babysitReads(ctx).pullRequestIn(CWD)).toBeNull()
    expect(api).not.toHaveBeenCalled()
  })
})

describe('babysitReads.failedLog', () => {
  const failedCheck = (detailsUrl: string | undefined) =>
    ({ name: 'E2E', state: 'failed', detailsUrl }) as Parameters<
      ReturnType<typeof babysitReads>['failedLog']
    >[1]

  it("reads the log of the check's job in the session's folder", async () => {
    const { ctx, api } = contextAnswering([])
    api.mockResolvedValueOnce('AssertionError: expected 1 to be 2')
    const url = 'https://github.com/acme/widgets/actions/runs/9/job/4242'
    expect(await babysitReads(ctx).failedLog(CWD, failedCheck(url))).toBe(
      'AssertionError: expected 1 to be 2'
    )
    expect(api).toHaveBeenCalledWith(CWD, {
      path: 'repos/{owner}/{repo}/actions/jobs/4242/logs',
    })
  })

  it('is empty, without asking GitHub, when the check links to no job', async () => {
    const { ctx, api } = contextAnswering([])
    expect(await babysitReads(ctx).failedLog(CWD, failedCheck(undefined))).toBe('')
    expect(api).not.toHaveBeenCalled()
  })

  it('is empty when GitHub refuses the log', async () => {
    const { ctx, api } = contextAnswering([])
    api.mockRejectedValueOnce(new Error('HTTP 410: logs expired'))
    const url = 'https://github.com/acme/widgets/actions/runs/9/job/4242'
    expect(await babysitReads(ctx).failedLog(CWD, failedCheck(url))).toBe('')
  })
})
