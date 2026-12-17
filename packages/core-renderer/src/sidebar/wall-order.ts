import { byRecentlyOpened, byStarted, type SessionFacts } from './session-facts'
import type { WallPrefs } from './wall-prefs'
import { standingRank } from './view-model'

export interface WallPlacement {
  sessionId: string
  band: 'needs' | 'rest'
  /** CSS `order`. 0 is the Needs you heading and `needsCount + 1` the heading after it. */
  order: number
  span: 1 | 2
}

export interface WallLayout {
  placements: WallPlacement[]
  needsCount: number
  /** One heading per task when the wall is ordered by task; empty for every other order. */
  taskBands: WallTaskBand[]
}

/** The stored task a session's branch belongs to. */
export interface WallTask {
  id: string
  title: string
}

export interface WallTaskBand {
  title: string
  /** CSS `order` of the heading, one before its first tile. */
  order: number
  repoCount: number
  terminalCount: number
}

const NOT_IN_A_TASK = 'Not in a task'

function thenBy(prefs: WallPrefs, tasks: ReadonlyMap<string, WallTask>, asks: Asks) {
  return (a: SessionFacts, b: SessionFacts): number => {
    if (prefs.thenBy === 'task') return byTask(tasks, asks)(a, b)
    if (prefs.thenBy === 'recent') return byRecentlyOpened(a, b)
    if (prefs.thenBy === 'workspace-project') {
      const where = (f: SessionFacts) => `${f.workspaceName ?? ''}/${f.projectName ?? ''}/${f.name}`
      return where(a).localeCompare(where(b)) || byStarted(a, b)
    }
    return standingRank(a.state) - standingRank(b.state) || byStarted(a, b)
  }
}

interface RestOrder {
  orderOf: Map<string, number>
  taskBands: WallTaskBand[]
}

/** The tiles of one band: a task's, or those in no task. */
function bandOf(title: string, order: number, tiles: readonly SessionFacts[]): WallTaskBand {
  const repos = new Set(tiles.map((f) => f.workspaceName ?? ''))
  return { title, order, repoCount: repos.size, terminalCount: tiles.length }
}

/** Which tiles ask, and which tasks hold one. Empty when pinning is off. */
interface Asks {
  tile: (f: SessionFacts) => boolean
  taskIds: ReadonlySet<string | null>
}

function asksOf(
  open: readonly SessionFacts[],
  tasks: ReadonlyMap<string, WallTask>,
  pinNeeds: boolean
): Asks {
  const tile = (f: SessionFacts) => pinNeeds && f.state === 'awaiting-input'
  const taskIds = new Set(open.filter(tile).map((f) => tasks.get(f.sessionId)?.id ?? null))
  return { tile, taskIds }
}

/** Tasks that ask first, then by title, tiles in no task last; in a task, the tiles that ask
 *  first, then each in the order it was started. */
function byTask(tasks: ReadonlyMap<string, WallTask>, asks: Asks) {
  const taskOf = (f: SessionFacts) => tasks.get(f.sessionId) ?? null
  const asking = (f: SessionFacts) => Number(asks.tile(f))
  const taskAsks = (task: WallTask | null) => asks.taskIds.has(task?.id ?? null)
  return (a: SessionFacts, b: SessionFacts): number => {
    const [taskA, taskB] = [taskOf(a), taskOf(b)]
    if (taskA?.id === taskB?.id) return asking(b) - asking(a) || byStarted(a, b)
    if (taskAsks(taskA) !== taskAsks(taskB)) return taskAsks(taskA) ? -1 : 1
    return byTaskTitle(taskA, taskB)
  }
}

/** Two different tasks by title, no task last. */
function byTaskTitle(taskA: WallTask | null, taskB: WallTask | null): number {
  if (taskA === null || taskB === null) return taskA === null ? 1 : -1
  // Two tasks can share a title; the id keeps each one's tiles in one run.
  return taskA.title.localeCompare(taskB.title) || taskA.id.localeCompare(taskB.id)
}

interface TaskRun {
  taskId: string | null
  title: string
  tiles: SessionFacts[]
}

/** The tiles split into runs of one task each, or of tiles in no task. */
function runsByTask(rest: readonly SessionFacts[], tasks: ReadonlyMap<string, WallTask>) {
  const runs: TaskRun[] = []
  for (const f of rest) {
    const task = tasks.get(f.sessionId)
    const last = runs[runs.length - 1]
    if (last !== undefined && last.taskId === (task?.id ?? null)) last.tiles.push(f)
    else runs.push({ taskId: task?.id ?? null, title: task?.title ?? NOT_IN_A_TASK, tiles: [f] })
  }
  return runs
}

/** Gives each tile a slot from `first` on, and each run of a task's tiles a heading slot before it. */
function orderByTask(
  rest: readonly SessionFacts[],
  first: number,
  tasks: ReadonlyMap<string, WallTask>
): RestOrder {
  const orderOf = new Map<string, number>()
  const taskBands: WallTaskBand[] = []
  let slot = first
  for (const run of runsByTask(rest, tasks)) {
    taskBands.push(bandOf(run.title, slot++, run.tiles))
    for (const f of run.tiles) orderOf.set(f.sessionId, slot++)
  }
  return { orderOf, taskBands: taskBands.some((b) => b.title !== NOT_IN_A_TASK) ? taskBands : [] }
}

/** Slots in the order the tiles sort, from `first` on. */
function orderPlain(rest: readonly SessionFacts[], first: number): RestOrder {
  return { orderOf: new Map(rest.map((f, i) => [f.sessionId, first + i])), taskBands: [] }
}

/**
 * Where each live tile goes.
 *
 * The placements are emitted in session id order whatever the arrangement, and
 * position is carried by `order` and `span` alone. `mountPreview` moves a
 * session's one live terminal into its tile, so a tile that React reordered or
 * re-parented would lose its preview mid-move; with a stable emission order a
 * state change rewrites two style properties and nothing else (ADR 036, 054).
 */
export function placeWall(
  facts: readonly SessionFacts[],
  prefs: WallPrefs,
  tasks: ReadonlyMap<string, WallTask> = new Map()
): WallLayout {
  const open = facts.filter((f) => !f.isClosed)
  const byTaskBands = prefs.thenBy === 'task'
  const asks = asksOf(open, tasks, prefs.pinNeeds)
  // By task, a tile that asks leads its own task's band instead of a Needs you band.
  const needs = byTaskBands ? [] : open.filter(asks.tile).sort(byStarted)
  const needsIds = new Set(needs.map((f) => f.sessionId))
  const rest = open.filter((f) => !needsIds.has(f.sessionId)).sort(thenBy(prefs, tasks, asks))

  const first = needs.length + 2
  const placed = byTaskBands ? orderByTask(rest, first, tasks) : orderPlain(rest, first)
  const orderOf = new Map(placed.orderOf)
  needs.forEach((f, i) => orderOf.set(f.sessionId, i + 1))

  const placements = [...open]
    .sort((a, b) => a.sessionId.localeCompare(b.sessionId))
    .map((f): WallPlacement => {
      const pinned = asks.tile(f)
      return {
        sessionId: f.sessionId,
        band: pinned ? 'needs' : 'rest',
        order: orderOf.get(f.sessionId)!,
        span: pinned ? 2 : 1,
      }
    })

  return { placements, needsCount: needs.length, taskBands: placed.taskBands }
}

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

/** The Wall's headline: how many terminals, the tasks they span, and how many ask. */
export function wallHeadline(
  open: readonly SessionFacts[],
  tasks: ReadonlyMap<string, WallTask>
): string {
  const taskCount = new Set(open.flatMap((f) => tasks.get(f.sessionId)?.id ?? [])).size
  const asking = open.filter((f) => f.state === 'awaiting-input').length
  const inTasks = taskCount === 0 ? '' : ` in ${plural(taskCount, 'task')}`
  const asks = asking === 0 ? '' : ` ${asking} ${asking === 1 ? 'asks' : 'ask'} you.`
  return `${plural(open.length, 'terminal')}${inTasks}.${asks}`
}
