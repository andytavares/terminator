import React, { useState } from 'react'
import { Check } from 'lucide-react'
import { useWorkspaceStore } from '../../stores/workspace.store'
import type { Workspace } from '../../../../core-shared/src/types/index'
import { GLOBAL_CHOICE, holdsText } from './start-work-model'

export interface WorkspacePanelProps {
  current: Workspace | null
  /** True when No workspace is chosen: the work belongs to no workspace. */
  global: boolean
  /** No workspace is offered for a typed prompt only. */
  offerGlobal: boolean
  onPick: (id: string) => void
}

const NO_WORKSPACE = 'No workspace'

export const Swatch = ({ color }: { color: string }): React.JSX.Element => (
  <span className="workspace-picker__swatch" style={{ background: color }} aria-hidden="true" />
)

/** The choice of no workspace, in place of a workspace's colour. */
export const Ring = (): React.JSX.Element => (
  <span className="workspace-picker__swatch workspace-picker__ring" aria-hidden="true" />
)

/** The branch a workspace's own checkout is on; empty until a branch card exists. */
function useCurrentBranch(workspaceId: string): string {
  const projects = useWorkspaceStore((s) => s.projectsByWorkspaceId.get(workspaceId))
  return (projects?.find((p) => !p.isWorktree) ?? projects?.[0])?.gitBranch ?? ''
}

/** Arrow keys and Enter; Escape is left to the launcher. */
interface ChoiceKeys {
  ids: string[]
  at: number
  setCursor: (index: number) => void
  pick: (id: string) => void
}

function choiceKeyHandler({ ids, at, setCursor, pick }: ChoiceKeys) {
  return (e: React.KeyboardEvent): void => {
    const moves: Record<string, () => void> = {
      ArrowDown: () => setCursor(Math.min(at + 1, ids.length - 1)),
      ArrowUp: () => setCursor(Math.max(at - 1, 0)),
      Enter: () => ids[at] !== undefined && pick(ids[at]),
    }
    const run = moves[e.key]
    if (run === undefined) return
    e.preventDefault()
    e.stopPropagation()
    run()
  }
}

/** The workspace choices inside the launcher: a filter, each workspace with its branch, then
 * No workspace on its own at the end. */
export function WorkspacePanel(props: WorkspacePanelProps): React.JSX.Element {
  const { offerGlobal, onPick } = props
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const [filter, setFilter] = useState('')
  const [cursor, setCursor] = useState(0)
  const matches = holdsText(filter)
  const shown = workspaces.filter((w) => matches(w.name))
  const showGlobal = offerGlobal && matches(NO_WORKSPACE)
  const ids = [...shown.map((w) => w.id), ...(showGlobal ? [GLOBAL_CHOICE] : [])]
  const at = Math.min(cursor, ids.length - 1)
  const keys = choiceKeyHandler({ ids, at, setCursor, pick: onPick })
  return (
    <div className="workspace-picker__panel" onKeyDown={keys}>
      <input
        autoFocus
        className="workspace-picker__filter"
        value={filter}
        placeholder="Filter workspaces"
        aria-label="Filter workspaces"
        onChange={(e) => (setFilter(e.target.value), setCursor(0))}
      />
      <WorkspaceList {...props} shown={shown} showGlobal={showGlobal} at={at} />
    </div>
  )
}

type WorkspaceListProps = WorkspacePanelProps & {
  shown: Workspace[]
  showGlobal: boolean
  at: number
}

function WorkspaceList({ shown, showGlobal, at, current, global, onPick }: WorkspaceListProps) {
  return (
    <div role="listbox" aria-label="Workspace" className="workspace-picker__list">
      {shown.map((w, i) => (
        <WorkspaceItem
          key={w.id}
          workspace={w}
          active={i === at}
          current={w.id === current?.id && !global}
          onPick={onPick}
        />
      ))}
      {showGlobal && (
        <NoWorkspaceItem active={at === shown.length} selected={global} onPick={onPick} />
      )}
    </div>
  )
}

interface WorkspaceItemProps {
  workspace: Workspace
  active: boolean
  current: boolean
  onPick: (id: string) => void
}

function WorkspaceItem({ workspace, active, current, onPick }: WorkspaceItemProps) {
  const branch = useCurrentBranch(workspace.id)
  return (
    <div
      role="option"
      aria-selected={current}
      data-active={active}
      className="workspace-picker__item"
      onClick={() => onPick(workspace.id)}
    >
      <Swatch color={workspace.color} />
      <span className="workspace-picker__name">{workspace.name}</span>
      <span className="workspace-picker__branch">{branch}</span>
      {current ? (
        <>
          <span className="workspace-picker__note">Current</span>
          <Check aria-hidden="true" />
        </>
      ) : null}
    </div>
  )
}

type NoWorkspaceItemProps = { active: boolean; selected: boolean; onPick: (id: string) => void }

function NoWorkspaceItem({ active, selected, onPick }: NoWorkspaceItemProps) {
  return (
    <div
      role="option"
      aria-selected={selected}
      data-active={active}
      className="workspace-picker__item workspace-picker__global"
      onClick={() => onPick(GLOBAL_CHOICE)}
    >
      <Ring />
      <span className="workspace-picker__name">{NO_WORKSPACE}</span>
      <span className="workspace-picker__branch">A scratch terminal in your home folder</span>
    </div>
  )
}
