import { folderHolds } from '../../../core-shared/src/folder-holds.js'

export interface WorkspaceCards {
  folderPath: string
  projects: { id: string; worktreePath?: string }[]
}

/** The card whose folder holds `dir` most closely: its worktree, else its workspace's folder. */
export function projectIdHolding(workspaces: WorkspaceCards[], dir: string): string | undefined {
  const cards = workspaces.flatMap((workspace) =>
    workspace.projects.map((project) => ({
      id: project.id,
      folder: project.worktreePath ?? workspace.folderPath,
    }))
  )
  return cards
    .filter(({ folder }) => folderHolds(folder, dir))
    .sort((a, b) => b.folder.length - a.folder.length)[0]?.id
}
