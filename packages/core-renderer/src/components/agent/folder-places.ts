import type { Project, Workspace } from '../../../../core-shared/src/types/index'
import type { ChatRoot } from '../../stores/chat-context.store'

/** What names a folder: the open workspaces, every branch card, and the home folder when known. */
export interface FolderPlaces {
  workspaces: Workspace[]
  projects: Project[]
  homeDir?: string
}

/** A chat's own empty folder, <temp>/terminator-chats/<id>. */
const CHAT_FOLDER = /\/terminator-chats\/[^/]+\/?$/

const lastSegment = (path: string): string => path.split('/').filter(Boolean).pop() ?? path

const withoutTrailingSlash = (path: string): string => path.replace(/\/+$/, '')

export const isChatFolder = (path: string): boolean => CHAT_FOLDER.test(path)

export function rootName(root: ChatRoot, workspaces: Workspace[]): string {
  if (root.kind === 'folder') return lastSegment(root.path)
  return workspaces.find((w) => w.id === root.workspaceId)?.name ?? root.workspaceId
}

/** The workspace a folder belongs to, and the branch card of it: a worktree's own, else the
 *  workspace's checkout. Both are undefined for a plain folder. */
export function folderOwner(folder: string, { workspaces, projects }: FolderPlaces) {
  const worktree = projects.find((p) => p.worktreePath === folder)
  const workspace = workspaces.find(
    (w) => w.id === worktree?.workspaceId || w.folderPath === folder
  )
  const project = worktree ?? projects.find((p) => p.workspaceId === workspace?.id && !p.isWorktree)
  return { workspace, project }
}

/** "api-gateway on feat/limits" for a checkout or worktree of a workspace; a plain folder by its
 *  last segment. The home folder and a chat's own empty folder are said as they are. */
export function folderName(folder: string, places: FolderPlaces): string {
  if (isChatFolder(folder)) return 'No folder'
  if (
    places.homeDir !== undefined &&
    withoutTrailingSlash(places.homeDir) === withoutTrailingSlash(folder)
  )
    return 'Home folder'
  const { workspace, project } = folderOwner(folder, places)
  if (workspace === undefined) return lastSegment(folder)
  return project?.gitBranch ? `${workspace.name} on ${project.gitBranch}` : workspace.name
}
