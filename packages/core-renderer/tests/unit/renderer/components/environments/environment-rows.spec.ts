import { describe, it, expect } from 'vitest'
import { environmentRows } from '../../../../../src/components/environments/environment-rows'
import type { SessionFacts } from '../../../../../src/sidebar/session-facts'
import type { Environment } from '../../../../../../core-shared/src/schemas/environment.schema'
import type { Project, Workspace } from '../../../../../../core-shared/src/types/index'

function environment(over: Partial<Environment> = {}): Environment {
  return {
    id: 'env-coupon',
    worktree: '/wt/coupon',
    backend: 'apple-container',
    state: 'up',
    ip: '192.168.64.7',
    url: 'http://localhost:30001',
    ports: [30001],
    egress: 'firewall',
    blocked: 2,
    reason: null,
    startedAt: '2026-12-12T09:00:00.000Z',
    ...over,
  }
}

function facts(over: Partial<SessionFacts>): SessionFacts {
  return {
    sessionId: 's-coupon',
    name: 'coupon agent',
    state: 'working',
    isClosed: false,
    projectId: 'p-coupon',
    workspaceName: 'shop',
    workspaceColor: '#0a0',
    branch: 'feat/coupon',
    agent: null,
    resumable: false,
    snapshot: { projectId: 'p-coupon' },
    ...over,
  } as SessionFacts
}

const shop = { id: 'ws-shop', name: 'shop', color: '#0a0', folderPath: '/repos/shop' } as Workspace
const couponCard = {
  id: 'p-coupon',
  workspaceId: 'ws-shop',
  worktreePath: '/wt/coupon',
  gitBranch: 'feat/coupon',
} as Project
const cartCard = {
  id: 'p-cart',
  workspaceId: 'ws-shop',
  worktreePath: '/wt/cart',
  gitBranch: 'feat/cart',
} as Project
const folders = new Map([
  ['p-coupon', '/wt/coupon'],
  ['p-cart', '/wt/cart'],
])
const folderOf = (projectId: string) => folders.get(projectId)

const base = { folderOf, projects: [couponCard, cartCard], workspaces: [shop] }

const cartSession = facts({
  sessionId: 's-cart',
  name: 'cart shell',
  projectId: 'p-cart',
  branch: 'feat/cart',
  state: 'awaiting-input',
  agent: { agentId: 'claude' } as SessionFacts['agent'],
  resumable: true,
  snapshot: { projectId: 'p-cart' } as SessionFacts['snapshot'],
})
const twoWorktrees = [environment(), environment({ id: 'env-cart', worktree: '/wt/cart' })]

describe('environmentRows — the environment', () => {
  it('reports the environment with the sessions of the worktree its project runs in', () => {
    const [coupon] = environmentRows({
      ...base,
      environments: twoWorktrees,
      facts: [facts({}), cartSession],
    })
    expect(coupon).toEqual({
      worktree: '/wt/coupon',
      branch: 'feat/coupon',
      workspaceName: 'shop',
      workspaceColor: '#0a0',
      state: 'up',
      startedAt: '2026-12-12T09:00:00.000Z',
      url: 'http://localhost:30001',
      blocked: 2,
      reason: null,
      repoRoot: null,
      sessions: [
        {
          sessionId: 's-coupon',
          name: 'coupon agent',
          agent: null,
          state: 'working',
          resumable: false,
        },
      ],
    })
  })
})

describe('environmentRows — sessions', () => {
  it('reports a waiting claude session in the other worktree as needing you', () => {
    const [, cart] = environmentRows({
      ...base,
      environments: twoWorktrees,
      facts: [facts({}), cartSession],
    })
    expect(cart).toMatchObject({ worktree: '/wt/cart', branch: 'feat/cart' })
    expect(cart.sessions).toEqual([
      {
        sessionId: 's-cart',
        name: 'cart shell',
        agent: 'claude',
        state: 'needs-you',
        resumable: true,
      },
    ])
  })
})

describe('environmentRows — session states', () => {
  it('reports a closed session, matched by its record project, as closed', () => {
    const [row] = environmentRows({
      ...base,
      environments: [environment()],
      facts: [facts({ state: 'exited', isClosed: true, projectId: null })],
    })
    expect(row.sessions).toEqual([
      expect.objectContaining({ sessionId: 's-coupon', state: 'closed' }),
    ])
  })

  it('reports an idle open session as at the prompt', () => {
    const [row] = environmentRows({
      ...base,
      environments: [environment()],
      facts: [facts({ state: 'idle' })],
    })
    expect(row.sessions[0].state).toBe('at-prompt')
  })
})

describe('environmentRows — branch and workspace with no session', () => {
  it('takes them from the project whose worktree it is', () => {
    const [row] = environmentRows({ ...base, environments: [environment()], facts: [] })
    expect(row).toMatchObject({
      branch: 'feat/coupon',
      workspaceName: 'shop',
      workspaceColor: '#0a0',
    })
  })

  it('falls back to the worktree folder name for the branch when no project matches', () => {
    const [row] = environmentRows({
      ...base,
      environments: [environment({ worktree: '/wt/orphan' })],
      facts: [],
    })
    expect(row).toMatchObject({ branch: 'orphan', workspaceName: null, workspaceColor: null })
  })
})

describe('environmentRows — workspace by folder', () => {
  const cliFlow = {
    id: 'ws-cli-flow',
    name: 'cli-flow',
    color: '#c60',
    folderPath: '/repos/cli-flow',
  } as Workspace
  const byFolder = { ...base, workspaces: [shop, cliFlow], facts: [] }

  it('takes the workspace whose folder holds a worktree no project has', () => {
    const [row] = environmentRows({
      ...byFolder,
      environments: [environment({ worktree: '/repos/cli-flow/.claude/worktrees/fix-flag' })],
    })
    expect(row).toMatchObject({
      branch: 'fix-flag',
      workspaceName: 'cli-flow',
      workspaceColor: '#c60',
    })
  })

  it('does not take a workspace whose folder only shares a prefix with the worktree', () => {
    const [row] = environmentRows({
      ...byFolder,
      environments: [environment({ worktree: '/repos/cli-flow-old' })],
    })
    expect(row).toMatchObject({ workspaceName: null, workspaceColor: null })
  })
})

describe('environmentRows — repo root', () => {
  it('carries the repo root the environment reports', () => {
    const [row] = environmentRows({
      ...base,
      environments: [environment({ repoRoot: '/repos/shop' })],
      facts: [],
    })
    expect(row.repoRoot).toBe('/repos/shop')
  })

  it('has no repo root when the environment reports none', () => {
    const [row] = environmentRows({ ...base, environments: [environment()], facts: [] })
    expect(row.repoRoot).toBeNull()
  })
})

describe('environmentRows — stopped environments', () => {
  const environments = [
    environment(),
    environment({ id: 'env-cart', worktree: '/wt/cart', state: 'down' }),
  ]

  it('leaves out a down environment', () => {
    const rows = environmentRows({ ...base, environments, facts: [] })
    expect(rows.map((r) => r.worktree)).toEqual(['/wt/coupon'])
  })

  it('includes a down environment when all is set', () => {
    const rows = environmentRows({ ...base, environments, facts: [], all: true })
    expect(rows.map((r) => r.worktree)).toEqual(['/wt/coupon', '/wt/cart'])
  })
})
