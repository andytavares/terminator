import { basename, resolve } from 'node:path'
import { listProjects, listWorkspaces } from '../../storage/workspace-store.js'

/** The name of a folder, and whether it is a workspace's folder or one of its worktrees. */
export function folderPlace(folder: string): { name: string; workspace: boolean } {
  const target = resolve(folder)
  for (const workspace of listWorkspaces()) {
    const folders = [
      workspace.folderPath,
      ...listProjects(workspace.id).flatMap((project) => project.worktreePath ?? []),
    ]
    if (folders.some((candidate) => resolve(candidate) === target)) {
      return { name: workspace.name, workspace: true }
    }
  }
  return { name: basename(folder), workspace: false }
}
