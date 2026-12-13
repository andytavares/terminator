import { useMemo, useRef, useState } from 'react'
import type React from 'react'
import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'
import { useHandoffsStore } from '../../stores/handoffs.store'
import { groupBySession, orderHandoffs, unfinishedAfter } from './handoff-order'
import { copyNextCommand, markHandoffDone } from './handoff-actions'

// The Handoffs screen's queue: which handoffs show, in what order, which one is selected, and
// what each key does to it.

export type View = 'open' | 'done'
export type Layout = 'order' | 'session'

const DAY_MS = 86_400_000

function doneNewestFirst(handoffs: Handoff[]): Handoff[] {
  const done = handoffs.filter((h) => h.status === 'done')
  return done.sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''))
}

/** The handoffs in the order the queue draws them: By session draws each group together. */
function inDrawnOrder(handoffs: Handoff[], layout: Layout, filter: string): Handoff[] {
  const needle = filter.trim().toLowerCase()
  const matching = handoffs.filter((h) => h.title.toLowerCase().includes(needle))
  return layout === 'order' ? matching : groupBySession(matching).flatMap((g) => g.handoffs)
}

/** How many of the done handoffs were done in the last 30 days. */
export function doneInLastMonth(done: Handoff[], now: number): number {
  return done.filter((h) => h.doneAt !== null && now - Date.parse(h.doneAt) <= 30 * DAY_MS).length
}

/** The queue number of the open handoff this one waits on, or null when it waits on none. */
export function blockerNumberOf(handoff: Handoff, all: Handoff[], open: Handoff[]): number | null {
  if (handoff.status === 'done') return null
  const [blocker] = unfinishedAfter(handoff, all)
  return blocker === undefined ? null : open.indexOf(blocker) + 1
}

/** The lists the screen draws from, and the selection: the focused handoff, else the first. */
export function useHandoffQueue() {
  const all = useHandoffsStore((s) => s.handoffs)
  const focusedId = useHandoffsStore((s) => s.focusedId)
  const [view, setView] = useState<View>('open')
  const [layout, setLayout] = useState<Layout>('order')
  const [filter, setFilter] = useState('')
  const open = useMemo(() => orderHandoffs(all), [all])
  const done = useMemo(() => doneNewestFirst(all), [all])
  const listed = view === 'open' ? open : done
  const shown = inDrawnOrder(listed, layout, filter)
  const selected = shown.find((h) => h.id === focusedId) ?? shown[0]
  return {
    all,
    open,
    done,
    listed,
    shown,
    selected,
    view,
    setView,
    layout,
    setLayout,
    filter,
    setFilter,
  }
}

export type HandoffQueue = ReturnType<typeof useHandoffQueue>

function select(handoff: Handoff | undefined): void {
  if (handoff !== undefined) useHandoffsStore.getState().focus(handoff.id)
}

/** The handoff `step` rows from the selected one, stopping at either end. */
function rowFrom(queue: HandoffQueue, step: 1 | -1): Handoff | undefined {
  const at = queue.selected === undefined ? -1 : queue.shown.indexOf(queue.selected)
  return queue.shown[Math.min(Math.max(at + step, 0), queue.shown.length - 1)]
}

/** Marks the handoff done and moves the selection to the row after it, or else before it. */
function markDoneAndMoveOn(queue: HandoffQueue, handoff: Handoff): boolean {
  if (handoff.status === 'done' || unfinishedAfter(handoff, queue.all).length > 0) return false
  const at = queue.shown.indexOf(handoff)
  select(queue.shown[at + 1] ?? queue.shown[at - 1])
  markHandoffDone(handoff)
  return true
}

export type HandoffKey = 'down' | 'up' | 'done' | 'open' | 'copy' | 'reopen' | 'filter' | 'undo'

const KEYS: Record<string, HandoffKey> = {
  j: 'down',
  ArrowDown: 'down',
  k: 'up',
  ArrowUp: 'up',
  e: 'done',
  o: 'open',
  c: 'copy',
  r: 'reopen',
  '/': 'filter',
  z: 'undo',
}

/** A field the operator types in. A step's checkbox is not one, so keys still work from it. */
function isTextField(target: EventTarget): boolean {
  return (
    target instanceof Element &&
    target.closest('input:not([type="checkbox"]), textarea, select, [contenteditable]') !== null
  )
}

export interface HandoffKeyActions {
  queue: HandoffQueue
  openSessionOf: (handoff: Handoff) => void
  focusFilter: () => void
}

/** What the screen does for the selected handoff, and the last one marked done for Z. */
export function useHandoffActions({ queue, openSessionOf, focusFilter }: HandoffKeyActions) {
  const lastDone = useRef<Handoff | null>(null)
  const markDone = (handoff: Handoff): void => {
    if (markDoneAndMoveOn(queue, handoff)) lastDone.current = handoff
  }
  const { reopen } = useHandoffsStore.getState()
  const onSelected = (act: (handoff: Handoff) => void) => () => {
    if (queue.selected !== undefined) act(queue.selected)
  }
  const markSelectedDone = (): void => {
    if (queue.selected !== undefined) markDone(queue.selected)
  }
  const run: Record<HandoffKey, () => void> = {
    down: () => select(rowFrom(queue, 1)),
    up: () => select(rowFrom(queue, -1)),
    done: markSelectedDone,
    open: onSelected(openSessionOf),
    copy: onSelected(copyNextCommand),
    reopen: onSelected((h) => h.status === 'done' && void reopen(h.id)),
    filter: focusFilter,
    undo: () => lastDone.current !== null && void reopen(lastDone.current.id),
  }
  return { markDone, run }
}

/** The keydown handler for the queue and the reader: keys act unless the operator is typing. */
export function onHandoffKeyDown(run: Record<HandoffKey, () => void>) {
  return (event: React.KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey || event.altKey || isTextField(event.target)) return
    const key = KEYS[event.key]
    if (key === undefined) return
    event.preventDefault()
    run[key]()
  }
}
