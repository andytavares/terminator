import { Pencil, SquareArrowOutUpRight, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Workspace } from '../../../../core-shared/src/types/index'
import type { ContextMenuItem } from '../ContextMenu'
import { openFolderInEditor } from './branch-actions'
import { afterClosing } from './row-events'
import type { SidebarDialog } from './SidebarDialogs'

/** What a workspace's menu can do; an action left out leaves its item out. */
export interface WorkspaceMenuHandlers {
  /** Opens the workspace's folder in the user's editor. */
  onOpenInEditor?: () => void
  editorName?: string
  onEdit?: () => void
  onRemove?: () => void
}

/** What a workspace's New branch, Edit, Remove and Open in editor do, for the tree and the Inbox. */
export function workspaceDialogActions(
  workspace: Workspace,
  openDialog: (dialog: SidebarDialog) => void
) {
  return {
    onAddBranch: () => openDialog({ kind: 'create-branch', workspaceId: workspace.id }),
    onEdit: () => openDialog({ kind: 'edit-workspace', workspace }),
    onRemove: () => openDialog({ kind: 'remove-workspace', workspace }),
    onOpenInEditor: () => openFolderInEditor(workspace.folderPath),
  }
}

/** The menu items every workspace row shares, in two groups so each list can put its own items
 * between them. */
export function workspaceMenuItems(
  { onOpenInEditor, editorName, onEdit, onRemove }: WorkspaceMenuHandlers,
  closeMenu: () => void
): { open: ContextMenuItem[]; manage: ContextMenuItem[] } {
  const open: ContextMenuItem[] = []
  const manage: ContextMenuItem[] = []
  if (onOpenInEditor) {
    const label = editorName ? `Open in ${editorName}` : 'Open in editor'
    open.push({
      label,
      icon: SquareArrowOutUpRight,
      onSelect: afterClosing(closeMenu, onOpenInEditor),
    })
  }
  if (onEdit) manage.push({ label: 'Edit workspace', icon: Pencil, onSelect: onEdit })
  if (onRemove)
    manage.push({ label: 'Remove workspace', icon: Trash2, danger: true, onSelect: onRemove })
  return { open, manage }
}

/** The editor this machine will use, so a menu can name it. */
export function useEditorName(): string | undefined {
  const [editorName, setEditorName] = useState<string | undefined>(undefined)
  useEffect(() => {
    void window.electronAPI?.editor
      ?.detect?.()
      .then((r) => setEditorName(r.editor?.name))
      .catch(() => setEditorName(undefined))
  }, [])
  return editorName
}
