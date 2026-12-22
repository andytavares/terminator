import React, { useState } from 'react'
import { Button, Popover } from '@terminator/extension-ui'
import { useWorkThreads } from './useWorkThreads'
import { deleteForGood, hasWorktree, toggleArchived } from './thread-actions'
import { toggleDone } from './task-actions'
import { recordUse } from '../../usage/record'
import { isKeptAside } from '../../home/settle'
import type { WorkThread } from '../../home/work-threads'
import './Tasks.css'

const CLOSE_TERMINAL_FIRST = 'Close its terminal first'

function ArchivedRow({ thread }: { thread: WorkThread }): React.JSX.Element {
  const [confirming, setConfirming] = useState(false)
  if (confirming) {
    return <ConfirmDelete thread={thread} onCancel={() => setConfirming(false)} />
  }
  const [verb, undo] = thread.archived
    ? ['Restore', () => toggleArchived(thread)]
    : ['Restore', () => void toggleDone(thread)]
  const isOpen = thread.sessions.some((s) => !s.isClosed)
  return (
    <li className="archived-tasks__row">
      <span className="archived-tasks__title">{thread.title}</span>
      <span className="archived-tasks__actions">
        <Button size="sm" variant="ghost" aria-label={`${verb} ${thread.title}`} onClick={undo}>
          {verb}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Delete ${thread.title}`}
          disabled={isOpen}
          title={isOpen ? CLOSE_TERMINAL_FIRST : undefined}
          onClick={() => setConfirming(true)}
        >
          Delete
        </Button>
      </span>
    </li>
  )
}

/** The row, swapped in place for the question; a click on Delete cannot be taken back. */
function ConfirmDelete({
  thread,
  onCancel,
}: {
  thread: WorkThread
  onCancel: () => void
}): React.JSX.Element {
  return (
    <li className="archived-tasks__row archived-tasks__row--confirm">
      <span className="archived-tasks__title">{`Delete for good? ${thread.title}`}</span>
      <span className="archived-tasks__warning">
        {hasWorktree(thread)
          ? 'Its worktrees and their branches are deleted too, with uncommitted changes and unpushed commits.'
          : 'Only the task and its closed sessions go. Its branches stay.'}
      </span>
      <span className="archived-tasks__actions">
        <Button size="sm" variant="danger" onClick={() => void deleteForGood(thread)}>
          Delete
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </span>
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
