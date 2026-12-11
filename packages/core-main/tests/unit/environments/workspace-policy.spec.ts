import { describe, it, expect } from 'vitest'
import { createWorkspacePolicy } from '../../../src/environments/workspace-policy'
import type { WorkspaceEnvironments } from '../../../../core-shared/src/schemas/environment.schema'

const WORKTREE = '/repo/.claude/worktrees/web'

function rig(initial: WorkspaceEnvironments | undefined, workspaceId: string | null = 'ws-1') {
  const saved: Array<{ id: string; environments: WorkspaceEnvironments }> = []
  const policy = createWorkspacePolicy({
    workspaceIdOf: () => workspaceId,
    read: () => initial,
    save: (id, environments) => void saved.push({ id, environments }),
  })
  return { policy, saved }
}

describe('workspace policy', () => {
  it('reads empty rules for a workspace that has set none', () => {
    expect(rig(undefined).policy.read(WORKTREE)).toEqual({ allowlist: [], secrets: [], mcp: [] })
  })

  it('reads empty rules for a worktree that is in no workspace', () => {
    expect(rig(undefined, null).policy.read(WORKTREE).allowlist).toEqual([])
  })

  it('adds a host to the end of the workspace allowlist and keeps the other rules', () => {
    const secrets = [{ name: 'GITHUB_TOKEN', hosts: ['api.github.com'] }]
    const { policy, saved } = rig({ allowlist: ['a.example.com'], secrets, mcp: [] })
    policy.addHost(WORKTREE, 'b.example.com')
    expect(saved).toEqual([
      {
        id: 'ws-1',
        environments: { allowlist: ['a.example.com', 'b.example.com'], secrets, mcp: [] },
      },
    ])
  })

  it('does not add a host twice', () => {
    const { policy, saved } = rig({ allowlist: ['a.example.com'], secrets: [], mcp: [] })
    policy.addHost(WORKTREE, 'a.example.com')
    expect(saved).toEqual([])
  })

  it('refuses to add a host for a worktree that is in no workspace', () => {
    const { policy, saved } = rig(undefined, null)
    expect(() => policy.addHost(WORKTREE, 'a.example.com')).toThrow('not in a workspace')
    expect(saved).toEqual([])
  })
})
