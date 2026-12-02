import React, { useState } from 'react'
import { Button, Popover } from '@terminator/extension-ui'
import { useWorkThreads } from './useWorkThreads'
import { toggleArchived } from './thread-actions'
import { toggleDone } from './task-actions'
import { recordUse } from '../../usage/record'
import { isKeptAside } from '../../home/settle'
import type { WorkThread } from '../../home/work-threads'
import './Tasks.css'

function ArchivedRow({ thread }: { thread: WorkThread }): React.JSX.Element {
  const [verb, undo] = thread.archived
    ? ['Restore', () => toggleArchived(thread)]
    : ['Restore', () => void toggleDone(thread)]
  return (
    <li className="archived-tasks__row">
      <span className="archived-tasks__title">{thread.title}</span>
      <Button size="sm" variant="ghost" aria-label={`${verb} ${thread.title}`} onClick={undo}>
        {verb}
      </Button>
    </li>
  )
}

function ArchivedPanel({ kept, onDismiss }: { kept: WorkThread[]; onDismiss: () => void }) {
  return (
    <Popover
      label="Archived tasks"
      onDismiss={onDismiss}
      align="end"
      className="archived-tasks__panel"
    >
      <ul className="archived-tasks__list">
        {kept.map((thread) => (
          <ArchivedRow key={thread.key} thread={thread} />
        ))}
      </ul>
    </Popover>
  )
}

/** The Home footer's "Archived tasks (N)" button and the list it opens. Shown only while it holds
 *  a task, so its list starts closed each time it comes back. */
export function ArchivedTasks(): React.JSX.Element | null {
  const kept = useWorkThreads().threads.filter(isKeptAside)
  return kept.length === 0 ? null : <ArchivedButton kept={kept} />
}

function ArchivedButton({ kept }: { kept: WorkThread[] }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <span className="archived-tasks">
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          if (!open) recordUse('core.home.archived')
          setOpen(!open)
        }}
      >
        {`Archived tasks (${kept.length})`}
      </Button>
      {open && <ArchivedPanel kept={kept} onDismiss={() => setOpen(false)} />}
    </span>
  )
}
