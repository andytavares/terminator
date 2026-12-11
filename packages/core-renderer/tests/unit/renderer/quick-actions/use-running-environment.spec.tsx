import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useRunningEnvironment } from '../../../../src/quick-actions/use-running-environment'
import { useEnvironmentsStore } from '../../../../src/stores/environments.store'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import type { Environment } from '../../../../../core-shared/src/schemas/environment.schema'

const up: Environment = {
  id: 'env-1',
  worktree: '/repos/storefront',
  backend: 'apple-container',
  state: 'up',
  ip: '192.168.64.7',
  url: 'http://192.168.64.7:3000',
  ports: [3000],
  egress: 'firewall',
  blocked: 0,
  reason: null,
  startedAt: null,
}

function onScreen(worktreePath: string | null): void {
  useWorkspaceStore.setState({
    activeWorkspaceId: 'ws',
    activeProjectId: 'p1',
    workspaces: [{ id: 'ws', folderPath: '/repos/storefront' }] as never,
    projectsByWorkspaceId: new Map([
      ['ws', [{ id: 'p1', workspaceId: 'ws', worktreePath }]],
    ]) as never,
  })
}

beforeEach(() => {
  useEnvironmentsStore.setState({ environments: [up], panelWorktree: null })
})

describe('useRunningEnvironment', () => {
  it('finds the environment of the workspace folder on the main checkout', () => {
    onScreen(null)
    expect(renderHook(() => useRunningEnvironment()).result.current?.url).toBe(up.url)
  })

  it('finds nothing for a worktree that has no environment', () => {
    onScreen('/repos/storefront/.worktrees/other')
    expect(renderHook(() => useRunningEnvironment()).result.current).toBeNull()
  })
})
