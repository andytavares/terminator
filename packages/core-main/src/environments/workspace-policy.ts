import {
  WorkspaceEnvironmentsSchema,
  type WorkspaceEnvironments,
} from '../../../core-shared/src/schemas/environment.schema.js'
import type { EnvironmentWorkspace } from './environment-service.js'

// A worktree's extra egress rules live in the settings of the workspace it belongs to.

export interface WorkspacePolicyDeps {
  workspaceIdOf: (worktree: string) => string | null
  read: (workspaceId: string) => WorkspaceEnvironments | undefined
  save: (workspaceId: string, environments: WorkspaceEnvironments) => void
}

export function createWorkspacePolicy(deps: WorkspacePolicyDeps): EnvironmentWorkspace {
  const rulesOf = (worktree: string): [string | null, WorkspaceEnvironments] => {
    const id = deps.workspaceIdOf(worktree)
    return [id, (id && deps.read(id)) || WorkspaceEnvironmentsSchema.parse({})]
  }
  return {
    idOf: deps.workspaceIdOf,
    read: (worktree) => rulesOf(worktree)[1],
    addHost(worktree, host) {
      const [id, rules] = rulesOf(worktree)
      if (id === null)
        throw new Error('This worktree is not in a workspace, so a host cannot be saved.')
      if (rules.allowlist.includes(host)) return
      deps.save(id, { ...rules, allowlist: [...rules.allowlist, host] })
    },
  }
}
