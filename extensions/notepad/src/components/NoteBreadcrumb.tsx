import React from 'react'
import { useNotesStore } from '../stores/notes.store'

interface NoteBreadcrumbProps {
  /** A note's or a diagram's id. */
  noteId: string
  /** Shown in place of the stored title, such as a diagram's click-to-rename title. */
  title?: React.ReactNode
}

/** Where the open note lives: its folder, or "Notes" at the root, then its title. */
export function NoteBreadcrumb({ noteId, title }: NoteBreadcrumbProps): React.JSX.Element {
  const { notes, diagrams, folders } = useNotesStore()
  const item = notes.find((n) => n.id === noteId) ?? diagrams.find((d) => d.id === noteId)
  const folder = folders.find((f) => f.id === item?.folderId)
  return (
    <nav className="notepad-view__crumb" aria-label="Breadcrumb">
      <span>{folder?.name ?? 'Notes'}</span>
      <span className="notepad-view__crumb-separator" aria-hidden="true">
        /
      </span>
      {title ?? <span className="notepad-view__crumb-title">{item?.title ?? ''}</span>}
    </nav>
  )
}
