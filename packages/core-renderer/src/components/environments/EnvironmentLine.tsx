import React from 'react'
import { TriangleAlert } from 'lucide-react'
import { folderOfProject, useWorkspaceStore } from '../../stores/workspace.store'
import { environmentForWorktree, useEnvironmentsStore } from '../../stores/environments.store'
import { openLinkExternally } from '../home/thread-actions'
import { environmentLineOf } from './environment-line'
import type { Environment } from '../../../../core-shared/src/schemas/environment.schema'
import type { WorkThread } from '../../home/work-threads'
import './EnvironmentLine.css'

/** The folder of the first session of the thread that has one. */
function folderOfThread(
  state: Parameters<typeof folderOfProject>[0],
  thread: WorkThread
): string | null {
  for (const session of thread.sessions) {
    if (session.projectId === null) continue
    const folder = folderOfProject(state, session.projectId)
    if (folder !== undefined) return folder
  }
  return null
}

/** The environment line of the worktree a thread works in; nothing when it has none. */
export function ThreadEnvironmentLine({
  thread,
}: {
  thread: WorkThread
}): React.JSX.Element | null {
  const worktree = useWorkspaceStore((s) => folderOfThread(s, thread))
  const env = useEnvironmentsStore((s) => environmentForWorktree(s.environments, worktree))
  return env && <EnvironmentLineView env={env} />
}

/** The line under a card's terminal line: the state opens the panel, the URL opens the app. */
function EnvironmentLineView({ env }: { env: Environment }): React.JSX.Element | null {
  const line = environmentLineOf(env)
  if (line === null) return null
  return (
    <div className="inbox-card__env">
      <button
        type="button"
        className="inbox-card__env-state"
        onClick={() => useEnvironmentsStore.getState().openPanel(env.worktree)}
      >
        {line.text}
      </button>
      {line.url && <EnvironmentLink url={line.url} />}
      {line.blocked > 0 && <span className="inbox-card__env-blocked">{line.blocked} blocked</span>}
      {line.proxyOnly && (
        <span title="Egress is proxy-only" className="inbox-card__env-warning">
          <TriangleAlert aria-label="Egress is proxy-only" />
        </span>
      )}
    </div>
  )
}

/** An environment's preview address, opened in the browser rather than in the app. */
export function EnvironmentLink({
  url,
  className = 'inbox-card__env-url',
}: {
  url: string
  className?: string
}): React.JSX.Element {
  return (
    <a
      href={url}
      className={className}
      onClick={(event) => {
        event.preventDefault()
        openLinkExternally(url)
      }}
    >
      {url}
    </a>
  )
}
