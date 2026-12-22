import React, { useId, useState } from 'react'
import { CalendarClock, Ellipsis } from 'lucide-react'
import {
  Button,
  Chip,
  ConfirmDialog,
  DataTable,
  EmptyState,
  IconButton,
  Menu,
  MenuItem,
  type DataTableColumn,
} from '@terminator/extension-ui'
import { useWorkspaceStore } from '../../stores/workspace.store'
import { agentLabel, useAgentChoices } from './agent-choices'
import { useRunAsOptions, useStartWorkStore } from './start-work'
import { runLabel } from './WhenChoices'
import {
  groupRuns,
  nextRunOf,
  scheduledRunCount,
  soonestRun,
  useSavedRuns,
  whenOf,
} from './scheduled-runs'
import type { Schedule } from '../../../../core-shared/src/schemas/schedules.schema'
import type { AgentState } from '../../../../core-shared/src/types/index'
import { useSessionStore } from '../../stores/session.store'
import { revealSession } from '../../terminal/navigate-to-session'
import { useScheduledRunSessions } from './scheduled-run-sessions'
import { SESSION_DRAG_TYPE } from '../agent/session-drag'
import { HomeSkeleton } from './HomeSkeleton'
import './ScheduledView.css'

type SavedRuns = ReturnType<typeof useSavedRuns>

const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS
/** Runs closer than this share one mark, so a run every minute stays 96 marks, not 1440. */
const MARK_GAP_MS = 15 * MINUTE_MS
const QUARTER_LABELS = ['now', '+6h', '+12h', '+18h', '+24h']

/** "Next run in 12 minutes.", in hours past an hour, and as a time past a day. */
function nextRunSentence(at: Date | null, now: Date): string {
  if (at === null) return 'No run is due.'
  const minutes = Math.max(1, Math.round((at.getTime() - now.getTime()) / MINUTE_MS))
  if (minutes < 60) return `Next run in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `Next run in ${hours} ${hours === 1 ? 'hour' : 'hours'}.`
  return `Next run ${runLabel(at)}.`
}

/** The page's status as one sentence: when the next run starts. */
function NextRunHeadline({ runs }: { runs: Schedule[] }): React.JSX.Element {
  const now = new Date()
  return (
    <h1 className="scheduled__headline">
      {nextRunSentence(soonestRun(runs, now)?.at ?? null, now)}
    </h1>
  )
}

/** "5 scheduled runs · they run while Terminator is open". */
function SummaryLine({ runs }: { runs: Schedule[] }): React.JSX.Element {
  return (
    <p className="scheduled__summary">
      <b>{scheduledRunCount(runs.length)}</b> · they run while Terminator is open
    </p>
  )
}

interface DueRun {
  schedule: Schedule
  at: Date
}

/** Every run due in the 24 hours after `now`, soonest first. */
function runsInNextDay(runs: readonly Schedule[], now: Date): DueRun[] {
  const end = now.getTime() + DAY_MS
  const due: DueRun[] = []
  for (const schedule of runs) {
    let at = nextRunOf(schedule, now)
    while (at !== null && at.getTime() <= end) {
      due.push({ schedule, at })
      at = nextRunOf(schedule, new Date(at.getTime() + MARK_GAP_MS - 1))
    }
  }
  return due.sort((a, b) => a.at.getTime() - b.at.getTime())
}

/** A bar from now to 24 hours on, with a mark where each run is due. */
function NextDayStrip({ runs }: { runs: Schedule[] }): React.JSX.Element {
  const titleId = useId()
  const now = new Date()
  return (
    <section className="scheduled__day">
      <h2 id={titleId} className="scheduled__day-title">
        The next 24 hours
      </h2>
      <ol className="scheduled__day-bar" aria-labelledby={titleId}>
        {runsInNextDay(runs, now).map(({ schedule, at }) => (
          <li
            key={`${schedule.id}-${at.getTime()}`}
            className="scheduled__day-mark"
            style={{ left: `${((at.getTime() - now.getTime()) / DAY_MS) * 100}%` }}
            aria-label={`${runLabel(at)}, ${schedule.prompt}`}
            title={`${runLabel(at)}, ${schedule.prompt}`}
          />
        ))}
      </ol>
      <div className="scheduled__day-scale" aria-hidden="true">
        {QUARTER_LABELS.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
    </section>
  )
}

function RowMenu(props: RowMenuProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const label = `Actions for ${props.schedule.prompt}`
  return (
    // The row opens edit on a click or Enter; the menu's own presses stay in the menu.
    <div
      className="scheduled__menu"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <IconButton icon={Ellipsis} size="sm" label={label} onClick={() => setOpen((v) => !v)} />
      {open && (
        <Menu label={label} align="end" onDismiss={() => setOpen(false)}>
          <RowMenuItems {...props} close={() => setOpen(false)} />
        </Menu>
      )}
    </div>
  )
}

function RowMenuItems(props: RowMenuProps & { close: () => void }) {
  const { schedule, saved } = props
  const pick = (action: () => void) => () => {
    props.close()
    action()
  }
  return (
    <>
      <p className="scheduled__menu-note" role="none">
        Runs as {props.runAs}
      </p>
      <MenuItem onSelect={pick(() => void saved.setPaused(schedule, !schedule.paused))}>
        {schedule.paused ? 'Resume' : 'Pause'}
      </MenuItem>
      <MenuItem onSelect={pick(() => saved.edit(schedule))}>Edit…</MenuItem>
      <MenuItem danger onSelect={pick(() => props.onRemove(schedule))}>
        Remove…
      </MenuItem>
    </>
  )
}

interface RowMenuProps {
  schedule: Schedule
  saved: SavedRuns
  /** How the run starts, as Start work names it. */
  runAs: string
  onRemove: (schedule: Schedule) => void
}

/** Starts the run now; a press on the row edits it, so the press stays on the button. */
function RunNowButton({ schedule, saved }: Omit<RowMenuProps, 'runAs' | 'onRemove'>) {
  return (
    <Button
      size="sm"
      variant="secondary"
      onClick={(e) => {
        e.stopPropagation()
        void saved.runNow(schedule)
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      Run now
    </Button>
  )
}

/** The run-as labels Start work shows, by value. */
function useRunAsLabels(): Map<string, string> {
  const options = useRunAsOptions(agentLabel(useAgentChoices(), null))
  return new Map(options.map((o) => [o.value, o.label]))
}

function useColumns(
  saved: SavedRuns,
  onRemove: RowMenuProps['onRemove'],
  workspaceNames: Map<string, string>
) {
  const runAs = useRunAsLabels()
  const columns: DataTableColumn<Schedule>[] = [
    { id: 'prompt', header: 'Prompt', render: promptCell },
    {
      id: 'workspace',
      header: 'Workspace',
      render: (s) => <Chip>{workspaceNames.get(s.id)}</Chip>,
    },
    { id: 'repeats', header: 'Repeats', render: whenOf },
    { id: 'next', header: 'Next run', render: nextRunCell },
    { id: 'last', header: 'Last run', render: (s) => <LastRunCell schedule={s} /> },
    { id: 'state', header: 'State', render: stateCell },
    ...actionColumns(saved, runAs, onRemove),
  ]
  return columns
}

/** Run now, then the row menu. */
function actionColumns(
  saved: SavedRuns,
  runAs: Map<string, string>,
  onRemove: RowMenuProps['onRemove']
): DataTableColumn<Schedule>[] {
  const menu = (s: Schedule) => (
    <RowMenu schedule={s} saved={saved} runAs={runAs.get(s.runAs) ?? s.runAs} onRemove={onRemove} />
  )
  return [
    { id: 'run-now', header: '', render: (s) => <RunNowButton schedule={s} saved={saved} /> },
    { id: 'actions', header: '', render: menu },
  ]
}

const LIVE_STATES: Partial<Record<AgentState, string>> = {
  working: 'Running',
  'awaiting-input': 'Needs you',
}

/** Puts the run's open session on the drag, for an agent tab to attach. The row has drag
 *  handlers of its own, so the drag stops here. */
function carryRunSession(e: React.DragEvent, sessionId: string): void {
  e.stopPropagation()
  e.dataTransfer.setData(SESSION_DRAG_TYPE, sessionId)
  e.dataTransfer.effectAllowed = 'copy'
}

/** When it last ran; while the session it opened is still open, how it is going and a way to it. */
function LastRunCell({ schedule }: { schedule: Schedule }): React.JSX.Element {
  const sessionId = useScheduledRunSessions((s) => s.sessions.get(schedule.id))
  const session = useSessionStore((s) => (sessionId ? s.sessions.get(sessionId) : undefined))
  const when = schedule.lastRunAt === null ? 'Never' : runLabel(new Date(schedule.lastRunAt))
  if (session === undefined || session.status === 'closed') return <>{when}</>
  const live = LIVE_STATES[session.agentState]
  return (
    <span
      className="scheduled__last-run"
      draggable
      onDragStart={(e) => carryRunSession(e, session.id)}
    >
      {live ? <Chip>{live}</Chip> : when}
      <Button
        size="sm"
        variant="ghost"
        onClick={(e) => {
          // A press on the row edits the run; View only opens its session.
          e.stopPropagation()
          revealSession(session.id)
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        View
      </Button>
    </span>
  )
}

const promptCell = (schedule: Schedule): React.ReactNode => (
  <span className="scheduled__prompt" title={schedule.prompt}>
    {schedule.prompt}
  </span>
)

const stateCell = (schedule: Schedule): React.ReactNode =>
  schedule.paused ? <Chip tone="waiting">Paused</Chip> : <Chip tone="good">On</Chip>

function nextRunCell(schedule: Schedule): React.ReactNode {
  const at = nextRunOf(schedule, new Date())
  return at === null ? 'None' : runLabel(at)
}

/** A greyed example run, then the one way to save a real one. The top bar holds the primary. */
function NoRuns(): React.JSX.Element {
  return (
    <>
      <div className="scheduled__example" aria-hidden="true">
        <b>Summarise yesterday’s merged pull requests</b>
        <span>No workspace</span>
        <span>Weekdays 09:00</span>
      </div>
      <EmptyState
        icon={CalendarClock}
        heading="No scheduled runs"
        description="Type a prompt in Start work and set When to Once or Repeat to save one."
        actions={[
          {
            label: 'New scheduled run',
            onSelect: () => useStartWorkStore.getState().openScheduledRun(),
          },
        ]}
      />
    </>
  )
}

/** The runs Global first, then by workspace, each with the name of the workspace it runs in. */
function useRunsByWorkspace(runs: readonly Schedule[]): [Schedule[], Map<string, string>] {
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const groups = groupRuns(runs, workspaces)
  const names = groups.flatMap((group) =>
    group.runs.map((run): [string, string] => [run.id, group.global ? 'No workspace' : group.name])
  )
  return [groups.flatMap((group) => group.runs), new Map(names)]
}

/** Asks before a run goes: its prompt is what will be removed. */
function RemoveDialog({ schedule, saved, onClose }: RemoveDialogProps): React.JSX.Element {
  return (
    <ConfirmDialog
      title="Remove this scheduled run?"
      description={schedule.prompt}
      confirmLabel="Remove"
      danger
      onClose={onClose}
      onConfirm={() => {
        onClose()
        void saved.remove(schedule)
      }}
    />
  )
}

interface RemoveDialogProps {
  schedule: Schedule
  saved: SavedRuns
  onClose: () => void
}

/** Home's Scheduled view: every saved prompt in one table, Global first, then by workspace. */
export function ScheduledView(): React.JSX.Element | null {
  const saved = useSavedRuns()
  const [rows, workspaceNames] = useRunsByWorkspace(saved.runs ?? [])
  const [removing, setRemoving] = useState<Schedule | null>(null)
  const columns = useColumns(saved, setRemoving, workspaceNames)
  if (saved.runs === null) return <HomeSkeleton />
  return (
    <div className="scheduled">
      {saved.runs.length === 0 ? (
        <NoRuns />
      ) : (
        <>
          <SummaryLine runs={saved.runs} />
          <NextRunHeadline runs={saved.runs} />
          <NextDayStrip runs={saved.runs} />
          <DataTable
            label="Scheduled runs"
            columns={columns}
            groups={[{ id: 'runs', rows }]}
            rowKey={(s) => s.id}
            onRowClick={saved.edit}
          />
        </>
      )}
      {removing !== null && (
        <RemoveDialog schedule={removing} saved={saved} onClose={() => setRemoving(null)} />
      )}
    </div>
  )
}
