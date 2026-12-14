import React, { useRef, useState } from 'react'
import { useRecordUsageOnMount, useVaultKeys } from './vault-hooks'
import { Button, Chip, EmptyState, IconButton, Kbd } from '@terminator/extension-ui'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CornerUpLeft,
  NotebookPen,
  Plus,
  X,
} from 'lucide-react'
import type { DailyLog as DailyLogData, IndexedTask } from '../vault/types'
import { SmartTaskInput } from './SmartTaskInput'
import { TaskRow } from './DailyLogTaskRow'
import type { DragHandlers } from './DailyLogTaskRow'
import { GhostAddSubtaskRow, SubtaskRow } from './DailyLogSubtasks'
import { BacklogSection } from './DailyLogBacklog'
import {
  bindId,
  definedFields,
  formatDayHeading,
  invokeVault,
  isStaleSince,
} from './daily-log-format'

interface DailyLogProps {
  log: DailyLogData
  rolledOverTaskIds?: string[]
  selectedContexts?: string[]
  selectedTaskId?: string | null
  onSelectTask?: (taskId: string | null) => void
  onTaskComplete: (taskId: string) => Promise<void>
  onTaskMigrate: (taskId: string, targetDate: string) => Promise<void>
  onRefresh: () => Promise<void>
  onPrevDay?: () => void
  onNextDay?: () => void
  onGoToToday?: () => void
  isToday?: boolean
  somedayTasks?: IndexedTask[]
  /** Opens the inbox — the other place work comes from on an empty day. */
  onOpenInbox?: () => void
  onPickUpToday?: (taskId: string) => Promise<void>
  onDeleteBacklogTask?: (taskId: string) => Promise<void>
  onRefreshBacklog?: () => Promise<void>
  staleDaysThreshold?: number
  /** The view's tools (filter, calendar, data tools), shown at the end of the day header. */
  tools?: React.ReactNode
}

interface AddTaskRowProps {
  onAdd: (text: string) => Promise<void>
  composer: Toggle
  /** "today", or the day on screen in words. */
  dayName: string
}

interface EmptyDayProps {
  onAdd: () => void
  onOpenInbox?: () => void
  dayName: string
}

interface DayProps {
  day: Day
}

interface PartsProps {
  parts: DayParts
  list: ListContext
}

interface TaskItemProps {
  task: IndexedTask
  list: ListContext
  draggable?: boolean
}

interface RolledOverProps {
  tasks: IndexedTask[]
  list: ListContext
  expanded: Toggle
}

interface ListContext {
  day: Day
  drag: TaskDrag
}

type Day = ReturnType<typeof withDefaults>

type DayParts = ReturnType<typeof partitionDay>

type TaskDrag = ReturnType<typeof useTaskDrag>

type Toggle = ReturnType<typeof useToggle>

const TERMINAL_STATUSES = new Set<string>(['done', 'migrated', 'cancelled'])

const DEFAULTS = {
  rolledOverTaskIds: [] as string[],
  selectedContexts: [] as string[],
  selectedTaskId: null as string | null,
  isToday: false,
  somedayTasks: [] as IndexedTask[],
}

/** The props with their defaults filled in. */
function withDefaults(props: DailyLogProps): DailyLogProps & typeof DEFAULTS {
  return { ...DEFAULTS, ...definedFields(props) } as DailyLogProps & typeof DEFAULTS
}

/** The day's tasks in the context filter: rolled over, then today's active before its finished.
 *  One empty state, not three: the day is empty only when it and the backlog under it are. */
function partitionDay(day: Day) {
  const { selectedContexts } = day
  const matchesContext = (t: IndexedTask) =>
    selectedContexts.length === 0 || selectedContexts.includes(t.context ?? '')
  const rolled = new Set(day.rolledOverTaskIds)
  const visible = day.log.tasks.filter(matchesContext)
  const today = visible.filter((t) => !rolled.has(t.id))
  return {
    rolledOver: visible.filter((t) => rolled.has(t.id)),
    active: today.filter((t) => !TERMINAL_STATUSES.has(t.status)),
    terminal: today.filter((t) => TERMINAL_STATUSES.has(t.status)),
    done: visible.filter((t) => t.status === 'done').length,
    total: visible.length,
    states: visible.map(meterState),
    isEmptyDay: visible.length === 0 && day.somedayTasks.length === 0,
  }
}

const SEGMENT_NAMES = { done: 'Done', blocked: 'Blocked', open: 'Open' } as const

/** The state a task's meter segment shows. */
function meterState(task: IndexedTask): 'done' | 'blocked' | 'open' {
  if (task.status === 'done') return 'done'
  if (task.status === 'blocked') return 'blocked'
  return 'open'
}

/** The ids with the source moved to the target's place, or null if either is not listed. */
function reorderedIds(tasks: IndexedTask[], sourceId: string, targetId: string): string[] | null {
  const from = tasks.findIndex((t) => t.id === sourceId)
  const to = tasks.findIndex((t) => t.id === targetId)
  if (from === -1 || to === -1) return null
  const ids = tasks.map((t) => t.id)
  const [moved] = ids.splice(from, 1)
  ids.splice(to, 0, moved)
  return ids
}

/** Saves a dragged task's new place; a drop on itself, or off the list, saves nothing. */
async function persistMove(
  tasks: IndexedTask[],
  move: { from: string | null; to: string },
  onRefresh: () => Promise<void>
): Promise<void> {
  if (!move.from || move.from === move.to) return
  const orderedIds = reorderedIds(tasks, move.from, move.to)
  if (!orderedIds) return
  await invokeVault('task-vault:vault:reorder-tasks', { orderedIds })
  await onRefresh()
}

/** Drag-and-drop reordering of the day's active tasks. */
function useTaskDrag(active: IndexedTask[], onRefresh: () => Promise<void>) {
  const draggingId = useRef<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)
  async function drop(e: React.DragEvent, targetId: string) {
    e.preventDefault()
    setDragOverId(null)
    const move = { from: draggingId.current, to: targetId }
    draggingId.current = null
    await persistMove(active, move, onRefresh)
  }
  const dragHandlersFor = (taskId: string): DragHandlers => ({
    onDragStart: (e) => {
      e.dataTransfer.effectAllowed = 'move'
      draggingId.current = taskId
    },
    onDragEnd: () => {
      draggingId.current = null
      setDragOverId(null)
    },
    onDragOver: (e) => {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setDragOverId(taskId)
    },
    onDrop: (e) => void drop(e, taskId),
  })
  return { dragOverId, handlersFor: dragHandlersFor }
}

function useAddTask(onAdd: AddTaskRowProps['onAdd'], composer: Toggle) {
  const [text, setText] = useState('')
  const [adding, setAdding] = useState(false)
  async function submitNewTask() {
    if (!text.trim()) return
    setAdding(true)
    try {
      await onAdd(text.trim())
      setText('')
      composer.set(false)
    } finally {
      setAdding(false)
    }
  }
  return { text, setText, adding, submit: submitNewTask }
}

function ComposerOpener({ onOpen, dayName }: { onOpen: () => void; dayName: string }) {
  return (
    <button className="daily-log__composer" aria-label={`Add to ${dayName}`} onClick={onOpen}>
      <Plus className="tm-icon" aria-hidden="true" />
      <span className="daily-log__composer-placeholder">Add to {dayName}</span>
      <span className="daily-log__composer-hint">@project +context #area due:</span>
      <Kbd>N</Kbd>
    </button>
  )
}

function AddTaskRow(props: AddTaskRowProps): React.JSX.Element {
  const { composer } = props
  const add = useAddTask(props.onAdd, composer)
  if (!composer.on) {
    return <ComposerOpener onOpen={() => composer.set(true)} dayName={props.dayName} />
  }
  return (
    <div className="daily-log__add-row">
      <SmartTaskInput
        autoFocus
        value={add.text}
        onChange={add.setText}
        onSubmit={add.submit}
        onCancel={() => composer.set(false)}
        disabled={add.adding}
      />
      <Button
        variant="primary"
        size="sm"
        onClick={() => void add.submit()}
        disabled={add.adding || !add.text.trim()}
      >
        Add
      </Button>
      <IconButton icon={X} label="Cancel" size="sm" onClick={() => composer.set(false)} />
    </div>
  )
}

function isTaskStale(task: IndexedTask, day: Day): boolean {
  return day.isToday && isStaleSince(task.todaySince, day.staleDaysThreshold)
}

function Subtasks({ task, list }: TaskItemProps): React.JSX.Element {
  const { onRefresh } = list.day
  const canAddSubtask = task.status === 'open' || task.status === 'blocked'
  return (
    <div className="daily-log__subtasks">
      {(task.subtasks ?? []).map((st) => (
        <SubtaskRow key={st.id} subtask={st} onRefresh={onRefresh} />
      ))}
      {canAddSubtask && <GhostAddSubtaskRow taskId={task.id} onRefresh={onRefresh} />}
    </div>
  )
}

function TaskWithSubtasks(props: TaskItemProps): React.JSX.Element {
  const { task, list } = props
  const { day, drag } = list
  const hasSubtasks = (task.subtasks ?? []).length > 0
  return (
    <div>
      <TaskRow
        task={task}
        isSelected={day.selectedTaskId === task.id}
        onSelect={bindId(day.onSelectTask, task.id)}
        onComplete={day.onTaskComplete}
        onMigrate={day.onTaskMigrate}
        onRefresh={day.onRefresh}
        drag={props.draggable ? drag.handlersFor(task.id) : undefined}
        isDragOver={drag.dragOverId === task.id}
        hasSubtasks={hasSubtasks}
        isStale={isTaskStale(task, day)}
      />
      {hasSubtasks && <Subtasks task={task} list={list} />}
    </div>
  )
}

function DayTitle({ day }: DayProps): React.JSX.Element {
  return (
    <>
      <h1 className="daily-log__date-title">{formatDayHeading(day.log.date)}</h1>
      {day.isToday && <Chip>Today</Chip>}
    </>
  )
}

function BackToToday({ onGoToToday }: { onGoToToday: () => void }): React.JSX.Element {
  return (
    <Button
      size="sm"
      icon={CornerUpLeft}
      onClick={onGoToToday}
      title="Back to today"
      aria-label="Back to today"
    >
      Today
    </Button>
  )
}

function DayNav({ day }: DayProps): React.JSX.Element {
  return (
    <span className="daily-log__date-nav">
      <IconButton
        icon={ChevronLeft}
        label="Previous day"
        size="sm"
        onClick={() => day.onPrevDay?.()}
        disabled={!day.onPrevDay}
      />
      <IconButton
        icon={ChevronRight}
        label="Next day"
        size="sm"
        onClick={() => day.onNextDay?.()}
        disabled={!day.onNextDay}
      />
    </span>
  )
}

function DayHeader({ day }: DayProps): React.JSX.Element {
  return (
    <header className="daily-log__date">
      <div className="daily-log__date-text">
        <DayTitle day={day} />
        <DayNav day={day} />
        {!day.isToday && day.onGoToToday && <BackToToday onGoToToday={day.onGoToToday} />}
      </div>
      {day.tools && <div className="daily-log__tools">{day.tools}</div>}
    </header>
  )
}

function DayMeter({ parts }: { parts: DayParts }): React.JSX.Element | null {
  const { done, total, states } = parts
  if (total === 0) return null
  const label = `${done} of ${total} done`
  return (
    <div
      className="daily-log__meter"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
    >
      <span className="daily-log__meter-segments">
        {states.map((state, i) => (
          <i
            key={i}
            role="img"
            aria-label={SEGMENT_NAMES[state]}
            className={`daily-log__meter-segment daily-log__meter-segment--${state}`}
          />
        ))}
      </span>
      <span className="daily-log__meter-label">{label}</span>
    </div>
  )
}

/** An open-or-closed flag, open to start. Kept by the log so a section keeps it across remounts. */
function useToggle(start = true) {
  const [on, setOn] = useState(start)
  return { on, set: setOn, toggle: () => setOn((v) => !v) }
}

function RolledOver({ tasks, list, expanded: toggle }: RolledOverProps): React.JSX.Element {
  const expanded = toggle.on
  return (
    <>
      <button className="daily-log__rollover-header" onClick={toggle.toggle}>
        <span className="daily-log__rollover-header-label">
          ↩ From previous days ({tasks.length})
        </span>
        {expanded ? (
          <ChevronDown className="tm-icon-sm" />
        ) : (
          <ChevronRight className="tm-icon-sm" />
        )}
      </button>
      {expanded && tasks.map((task) => <TaskWithSubtasks key={task.id} task={task} list={list} />)}
      <div className="daily-log__rollover-divider" />
      <div className="daily-log__today-label">Today</div>
    </>
  )
}

function DoneGroup({ parts, list, expanded }: PartsProps & { expanded: Toggle }) {
  const count = parts.terminal.length
  if (count === 0) return null
  const Chevron = expanded.on ? ChevronDown : ChevronRight
  return (
    <>
      <button
        className="daily-log__group"
        aria-expanded={expanded.on}
        aria-label={`Done (${count})`}
        onClick={expanded.toggle}
      >
        <Chevron className="tm-icon-sm" aria-hidden="true" />
        <span>Done</span>
        <em className="daily-log__group-count">{count}</em>
      </button>
      {expanded.on &&
        parts.terminal.map((task) => <TaskWithSubtasks key={task.id} task={task} list={list} />)}
    </>
  )
}

function TodayTasks({ parts, list }: PartsProps): React.JSX.Element {
  return (
    <>
      {parts.active.map((task) => (
        <TaskWithSubtasks key={task.id} task={task} list={list} draggable />
      ))}
    </>
  )
}

function EmptyDay(props: EmptyDayProps): React.JSX.Element {
  return (
    <EmptyState
      icon={NotebookPen}
      heading={props.dayName === 'today' ? "Today's page is empty" : `${props.dayName} is empty`}
      description="Write what you plan to work on, or pull something across from the inbox."
      actions={[
        { label: 'Add task', tone: 'primary', shortcut: 'N', onSelect: props.onAdd },
        { label: 'Open inbox', onSelect: () => props.onOpenInbox?.() },
      ]}
    />
  )
}

async function addDayTask(day: Day, text: string): Promise<void> {
  await invokeVault('task-vault:vault:add-task', { filePath: day.log.filePath, text })
  await day.onRefresh()
}

function backlogActionsOf(day: Day) {
  return {
    onPickUpToday: day.onPickUpToday,
    onDelete: day.onDeleteBacklogTask,
    onRefreshBacklog: day.onRefreshBacklog,
    onSelect: day.onSelectTask,
  }
}

/** The composer, today's tasks or the empty state, and the Done group. */
function DayTasks({ parts, list }: PartsProps): React.JSX.Element {
  const { day } = list
  const composer = useToggle(false)
  const doneExpanded = useToggle()
  useVaultKeys({ n: () => composer.set(true) })
  const dayName = day.isToday ? 'today' : formatDayHeading(day.log.date)
  return (
    <>
      <AddTaskRow onAdd={(text) => addDayTask(day, text)} composer={composer} dayName={dayName} />
      {parts.isEmptyDay && !composer.on && (
        <EmptyDay
          onAdd={() => composer.set(true)}
          onOpenInbox={day.onOpenInbox}
          dayName={dayName}
        />
      )}
      <div className="daily-log__list">
        <TodayTasks parts={parts} list={list} />
      </div>
      <DoneGroup parts={parts} list={list} expanded={doneExpanded} />
    </>
  )
}

export function DailyLog(props: DailyLogProps): React.JSX.Element {
  useRecordUsageOnMount('view-daily-log')
  const day = withDefaults(props)
  const parts = partitionDay(day)
  const list = { day, drag: useTaskDrag(parts.active, day.onRefresh) }
  const rolloverExpanded = useToggle()
  return (
    <div className="daily-log">
      <DayHeader day={day} />
      <DayMeter parts={parts} />
      <section className="daily-log__tasks">
        {parts.rolledOver.length > 0 && (
          <RolledOver tasks={parts.rolledOver} list={list} expanded={rolloverExpanded} />
        )}
        <DayTasks parts={parts} list={list} />
        <BacklogSection
          tasks={day.somedayTasks}
          isEmptyDay={parts.isEmptyDay}
          actions={backlogActionsOf(day)}
        />
      </section>
    </div>
  )
}
