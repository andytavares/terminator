import React from 'react'
import { Layers, SquareArrowOutUpRight } from 'lucide-react'
import { IconButton } from '@terminator/extension-ui'
import { StateChip } from '../session/StateChip'
import { LivePreview } from '../session/LivePreview'
import { WorkItemCell } from '../session/WorkItemCell'
import { ResumeButton } from '../session/ResumeButton'
import { CloseSessionButton } from '../session/CloseSessionButton'
import { useIssue } from '../session/useSessionFacts'
import { ContextMenu } from '../ContextMenu'
import { afterClosing, useRowMenu } from '../sidebar/row-events'
import { laneOfBranch, openAddToTask } from '../tasks/add-to-task'
import { recordUse } from '../../usage/record'
import { formatRelativeTime } from '../../sidebar/relative-time'
import type { SessionActions, SessionFacts } from '../../sidebar/session-facts'
import type { WallPlacement } from '../../sidebar/wall-order'
import type { ProcessMetrics } from '../../../../core-shared/src/types/index'
import type { TaskLane } from '../../../../core-shared/src/schemas/tasks.schema'
import './WallTile.css'

interface Props extends SessionActions {
  facts: SessionFacts
  placement: WallPlacement
  metrics: ProcessMetrics | null
  now: number
  /** The task the terminal's branch belongs to, drawn as the tile's title. */
  taskTitle?: string | null
  /** Buttons answering a waiting prompt, drawn in the footer. */
  answers?: React.ReactNode
}

function formatRss(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`
  return `${(bytes / 1024).toFixed(0)} KB`
}

function locationOf(facts: SessionFacts): string {
  const parts = [facts.workspaceName, facts.projectName, facts.branch].filter(
    (p): p is string => p !== null
  )
  return parts.length === 0 ? 'No branch' : parts.join(' / ')
}

/**
 * One live terminal on the wall.
 *
 * Its position is `order` and `grid-column` only. The wall never reorders or
 * re-parents a tile, because the live preview inside it is the session's one
 * xterm element and would be torn out.
 */
const countingOpen =
  (open: Props['onOpen']): Props['onOpen'] =>
  (sessionId) => {
    recordUse('core.overview.open-tile')
    open(sessionId)
  }

export function WallTile(props: Props): React.JSX.Element {
  const { facts, placement } = props
  const onOpen = countingOpen(props.onOpen)
  const location = locationOf(facts)
  const { menu, lane, openTileMenu, closeMenu } = useTileMenu(facts.projectId)
  return (
    <article
      className={`wall-tile${facts.state === 'awaiting-input' ? ' wall-tile--needs' : ''}`}
      data-band={placement.band}
      aria-label={`${location}, ${facts.name}`}
      tabIndex={0}
      style={{
        order: placement.order,
        gridColumn: `span ${placement.span}`,
        ...(facts.workspaceColor ? { ['--rail' as string]: facts.workspaceColor } : {}),
      }}
      onClick={() => onOpen(facts.sessionId)}
      onContextMenu={openTileMenu}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(facts.sessionId)
      }}
    >
      <TileCap {...props} onOpen={onOpen} />
      <LivePreview sessionId={facts.sessionId} className="wall-tile__preview" />
      <TileFoot {...props} />
      {menu && lane && <TileMenu at={menu} lane={lane} onClose={closeMenu} />}
    </article>
  )
}

/** The tile's menu, opened only on a branch. The branch is looked up on a right click, not on
 *  every render: a tile redraws with each metrics tick. */
function useTileMenu(projectId: string | null) {
  const { menu, openMenu, closeMenu } = useRowMenu()
  const openTileMenu = (event: React.MouseEvent): void => {
    if (laneOfBranch(projectId)) openMenu(event)
  }
  return { menu, lane: menu ? laneOfBranch(projectId) : null, openTileMenu, closeMenu }
}

interface TileMenuProps {
  at: { x: number; y: number }
  lane: TaskLane
  onClose: () => void
}

/** The tile's right-click menu: Add to task… for the branch its terminal is on. */
function TileMenu({ at, lane, onClose }: TileMenuProps): React.JSX.Element {
  const addToTask = {
    label: 'Add to task…',
    icon: Layers,
    onSelect: afterClosing(onClose, () => openAddToTask(lane)),
  }
  return (
    <ContextMenu x={at.x} y={at.y} onDismiss={onClose} items={[addToTask]} title={lane.branch} />
  )
}

function branchOf(facts: SessionFacts): string {
  const parts = [facts.projectName, facts.branch].filter((p): p is string => p !== null)
  return [...parts, facts.name].join(' · ')
}

/** State, the task, where the session lives and its name, its age, then Open and Close. */
function TileCap({ facts, now, taskTitle, onOpen, onCloseSession, onForgetSession }: Props) {
  return (
    <div className="wall-tile__cap">
      <StateChip state={facts.state} compact />
      {taskTitle && <span className="wall-tile__task">{taskTitle}</span>}
      <span className="wall-tile__where">{branchOf(facts)}</span>
      <span className="wall-tile__age">{formatRelativeTime(facts.lastActivityAt, now)}</span>
      <OpenButton name={facts.name} onOpen={() => onOpen(facts.sessionId)} />
      {onCloseSession && (
        <CloseSessionButton facts={facts} onClose={onCloseSession} onForget={onForgetSession} />
      )}
    </div>
  )
}

function OpenButton({ name, onOpen }: { name: string; onOpen: () => void }): React.JSX.Element {
  return (
    <IconButton
      icon={SquareArrowOutUpRight}
      size="sm"
      label={`Open ${name}`}
      onClick={(e) => {
        e.stopPropagation()
        onOpen()
      }}
    />
  )
}

/** What the session is for, Resume, any answers, and its process load; clicks stay here. */
function TileFoot({ facts, metrics, onSaveDescription, onLink, onResume, answers }: Props) {
  const issue = useIssue(facts.workItem?.ref)
  return (
    <div className="wall-tile__foot" onClick={(e) => e.stopPropagation()}>
      <WorkItemCell
        workItem={facts.workItem}
        issue={issue}
        description={facts.description}
        onSaveDescription={(text) => onSaveDescription(facts, text)}
        onLink={onLink ? () => onLink(facts) : undefined}
      />
      {onResume && <ResumeButton facts={facts} onResume={onResume} />}
      {answers}
      {metrics && (
        <span className="wall-tile__metrics">
          {metrics.cpuPercent.toFixed(1)}% {formatRss(metrics.rssBytes)}
        </span>
      )}
    </div>
  )
}
