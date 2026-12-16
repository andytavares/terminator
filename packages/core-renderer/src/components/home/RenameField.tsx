import React from 'react'
import type { WorkThread } from '../../home/work-threads'

interface RenameFieldProps {
  thread: WorkThread
  onRename: (text: string) => void
  onCancelRename: () => void
}

export function RenameField({
  thread,
  onRename,
  onCancelRename,
}: RenameFieldProps): React.JSX.Element {
  return (
    <input
      className="desk-tr__rename"
      aria-label="Rename work"
      defaultValue={thread.title}
      autoFocus
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onRename(e.currentTarget.value)
        if (e.key === 'Escape') onCancelRename()
      }}
    />
  )
}
