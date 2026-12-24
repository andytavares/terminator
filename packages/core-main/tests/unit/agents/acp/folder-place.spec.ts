import { describe, it, expect, vi } from 'vitest'

const store = vi.hoisted(() => ({
  workspaces: [{ id: 'w1', name: 'Shop', folderPath: '/code/shop' }],
  projects: [{ id: 'p1', workspaceId: 'w1', worktreePath: '/code/shop-wt/fix' }],
}))
vi.mock('../../../../src/storage/workspace-store', () => ({
  listWorkspaces: () => store.workspaces,
  listProjects: (workspaceId: string) =>
    store.projects.filter((project) => project.workspaceId === workspaceId),
}))

import { folderPlace } from '../../../../src/agents/acp/folder-place'

describe('folderPlace', () => {
  it('names the workspace for its folder', () => {
    expect(folderPlace('/code/shop')).toEqual({ name: 'Shop', workspace: true })
  })

  it('names the workspace for one of its worktrees', () => {
    expect(folderPlace('/code/shop-wt/fix/')).toEqual({ name: 'Shop', workspace: true })
  })

  it('names any other folder by its last segment, and it is no workspace', () => {
    expect(folderPlace('/code/docs')).toEqual({ name: 'docs', workspace: false })
  })
})
