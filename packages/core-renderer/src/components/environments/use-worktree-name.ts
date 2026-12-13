import type { Workspace } from '../../../../core-shared/src/types/index'
import { useWorkspaceStore } from '../../stores/workspace.store'

/** The branch the worktree has, or else the folder's own name. */
export function useWorktreeName(worktree: string): string {
  const projects = useWorkspaceStore((s) => s.projectsByWorkspaceId)
  const project = [...projects.values()].flat().find((p) => p.worktreePath === worktree)
  return project?.gitBranch ?? worktree.split('/').filter(Boolean).pop() ?? worktree
}

/** The workspace whose project has this worktree, or null when no project has it. */
export function useWorktreeWorkspace(worktree: string): Workspace | null {
  const projects = useWorkspaceStore((s) => s.projectsByWorkspaceId)
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const project = [...projects.values()].flat().find((p) => p.worktreePath === worktree)
  return workspaces.find((w) => w.id === project?.workspaceId) ?? null
}
