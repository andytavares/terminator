import { useWorkspaceStore } from '../../stores/workspace.store'

/** The branch the worktree has, or else the folder's own name. */
export function useWorktreeName(worktree: string): string {
  const projects = useWorkspaceStore((s) => s.projectsByWorkspaceId)
  const project = [...projects.values()].flat().find((p) => p.worktreePath === worktree)
  return project?.gitBranch ?? worktree.split('/').filter(Boolean).pop() ?? worktree
}
