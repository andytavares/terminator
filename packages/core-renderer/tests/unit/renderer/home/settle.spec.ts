import { describe, it, expect } from 'vitest'
import {
  AUTO_ARCHIVE_AFTER_MS,
  AUTO_SETTLE_AFTER_MS,
  isSettled,
  quietTaskIds,
  wokenKeys,
  type WorkMarks,
} from '../../../../src/home/settle'
import type { WorkThread } from '../../../../src/home/work-threads'
import type { TaskState } from '../../../../src/home/task-state'

const NOW = 10 * AUTO_SETTLE_AFTER_MS
const noMarks: WorkMarks = { settled: {}, pinned: {}, snoozed: {}, restored: {} }

function threadOf(key: string, patch: Partial<WorkThread> = {}): WorkThread {
  return { key, state: 'running', lastActivity: NOW, ...patch } as unknown as WorkThread
}

describe('isSettled', () => {
  it('settles a hand-settled thread and a snoozed one until its time', () => {
    expect(isSettled(threadOf('a'), { ...noMarks, settled: { a: 1 } }, NOW)).toBe(true)
    expect(isSettled(threadOf('a'), { ...noMarks, snoozed: { a: NOW + 1 } }, NOW)).toBe(true)
    expect(isSettled(threadOf('a'), { ...noMarks, snoozed: { a: NOW } }, NOW)).toBe(false)
  })

  it('settles a thread quiet for a day, but never a pinned one or an unanswered ask', () => {
    const quiet = { lastActivity: NOW - AUTO_SETTLE_AFTER_MS }
    expect(isSettled(threadOf('a', quiet), noMarks, NOW)).toBe(true)
    expect(isSettled(threadOf('a', quiet), { ...noMarks, pinned: { a: 1 } }, NOW)).toBe(false)
    expect(isSettled(threadOf('a', { ...quiet, state: 'needs-you' }), noMarks, NOW)).toBe(false)
  })
})

describe('isSettled — Restore and finished tasks', () => {
  const quiet = { lastActivity: NOW - 2 * AUTO_SETTLE_AFTER_MS }

  it('keeps a quiet thread out of Settled for a day after Restore, then settles it again', () => {
    const restoredAt = (at: number): WorkMarks => ({ ...noMarks, restored: { a: at } })
    expect(isSettled(threadOf('a', quiet), restoredAt(NOW - 1), NOW)).toBe(false)
    expect(isSettled(threadOf('a', quiet), restoredAt(NOW - AUTO_SETTLE_AFTER_MS), NOW)).toBe(true)
  })

  it('never settles a task marked done or archived work, which Archived tasks holds', () => {
    const doneTask = threadOf('a', { ...quiet, state: 'done', taskId: 't1' })
    const archived = threadOf('b', { ...quiet, archived: true })
    expect(isSettled(doneTask, { ...noMarks, settled: { a: 1 } }, NOW)).toBe(false)
    expect(isSettled(archived, noMarks, NOW)).toBe(false)
  })

  it('settles a quiet finished thread that has no task, which nothing else holds', () => {
    expect(isSettled(threadOf('a', { ...quiet, state: 'done', taskId: null }), noMarks, NOW)).toBe(
      true
    )
  })
})

const DAY = AUTO_SETTLE_AFTER_MS
const LATER = 100 * DAY
const bareTask = (id: string, quietDays: number, patch: Partial<WorkThread> = {}): WorkThread =>
  threadOf(id, {
    taskId: id,
    sessions: [],
    archived: false,
    state: 'quiet',
    lastActivity: LATER - quietDays * DAY,
    ...patch,
  })
const idsOf = (threads: WorkThread[], marks: WorkMarks = noMarks): string[] =>
  quietTaskIds(threads, marks, LATER)

describe('quietTaskIds', () => {
  it('names a settled stored task with no sessions once it has been quiet for 30 days', () => {
    expect(AUTO_ARCHIVE_AFTER_MS).toBe(30 * DAY)
    expect(idsOf([bareTask('old', 31), bareTask('exactly', 30)])).toEqual(['old', 'exactly'])
  })

  it('leaves a task quiet for 29 days', () => {
    expect(idsOf([bareTask('young', 29)])).toEqual([])
  })

  it('leaves a task that has a session, even a closed one', () => {
    const closed = [{ sessionId: 's1', isClosed: true }] as unknown as WorkThread['sessions']
    expect(idsOf([bareTask('with-session', 40, { sessions: closed })])).toEqual([])
  })
})

describe('quietTaskIds — what never archives itself', () => {
  it('leaves a pinned task', () => {
    expect(idsOf([bareTask('pinned', 40)], { ...noMarks, pinned: { pinned: 1 } })).toEqual([])
  })

  it('leaves a task that is already archived or marked done', () => {
    const archived = bareTask('archived', 40, { archived: true })
    const done = bareTask('done', 40, { state: 'done' })
    expect(idsOf([archived, done])).toEqual([])
  })

  it('leaves a thread that has no stored task', () => {
    expect(idsOf([bareTask('loose', 40, { taskId: null })])).toEqual([])
  })

  it('counts the 30 days from the last Restore', () => {
    const restoredTenDaysAgo = { ...noMarks, restored: { restored: LATER - 10 * DAY } }
    expect(idsOf([bareTask('restored', 40)], restoredTenDaysAgo)).toEqual([])
  })
})

describe('wokenKeys', () => {
  it('names threads whose agent ended a turn or started asking', () => {
    const before = new Map<string, TaskState>([
      ['turn-ended', 'running'],
      ['asked', 'quiet'],
      ['still-running', 'running'],
      ['still-asking', 'needs-you'],
    ])
    const threads = [
      threadOf('turn-ended', { state: 'quiet' }),
      threadOf('asked', { state: 'needs-you' }),
      threadOf('still-running', { state: 'running' }),
      threadOf('still-asking', { state: 'needs-you' }),
      threadOf('new', { state: 'needs-you' }),
    ]
    expect(wokenKeys(before, threads)).toEqual(['turn-ended', 'asked'])
  })
})

describe('wokenKeys — facet activity', () => {
  it('does not wake a thread whose lastActivity moved while its state stayed the same', () => {
    const before = new Map<string, TaskState>([['a', 'quiet']])
    expect(wokenKeys(before, [threadOf('a', { state: 'quiet', lastActivity: NOW + 5 })])).toEqual(
      []
    )
  })
})
