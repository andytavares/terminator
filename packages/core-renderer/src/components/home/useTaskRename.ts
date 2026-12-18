import { useState } from 'react'
import { renameThread } from './task-actions'
import type { WorkThread } from '../../home/work-threads'

export interface TaskRename {
  renaming: boolean
  begin: () => void
  finish: (text: string) => void
  cancel: () => void
}

/** The rename mode of a row or card: on, off without saving, and off saving the typed title. */
export function useTaskRename(thread: WorkThread): TaskRename {
  const [renaming, setRenaming] = useState(false)
  return {
    renaming,
    begin: () => setRenaming(true),
    cancel: () => setRenaming(false),
    finish: (text) => {
      setRenaming(false)
      renameThread(thread, text)
    },
  }
}
