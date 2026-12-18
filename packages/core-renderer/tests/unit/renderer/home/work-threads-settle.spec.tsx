// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import {
  shownThreads,
  useWakeOnActivity,
  useWorkThreads,
} from '../../../../src/components/home/useWorkThreads'
import { useTaskStore } from '../../../../src/stores/task.store'
import { useWorkMarks } from '../../../../src/home/work-marks'
import { AUTO_SETTLE_AFTER_MS } from '../../../../src/home/settle'
import type { WorkThread, WorkThreadInput } from '../../../../src/home/work-threads'
import { fact } from '../sidebar/fixtures/facts'

vi.mock('../../../../src/components/session/useSessionFacts', () => ({
  useSessionFacts: () => [],
}))

const NOW = Date.parse('2026-10-18T12:00:00.000Z')
const input = (facts: unknown[]): WorkThreadInput =>
  ({
    facts,
    facets: [],
    issues: [],
    changeStats: new Map(),
    tasks: [],
    repoRoots: new Map([['p1', '/repos/terminator']]),
    repos: new Map(),
    now: NOW,
  }) as unknown as WorkThreadInput

const sessionOn = (branch: string, ageMs: number) =>
  fact({ sessionId: branch, state: 'working', branch, lastActivityAt: NOW - ageMs })

beforeEach(() => {
  useWorkMarks.setState({ settled: {}, pinned: {}, snoozed: {}, restored: {} })
})

describe('shownThreads', () => {
  const facts = [
    sessionOn('fresh', 1000),
    sessionOn('by-hand', 1000),
    sessionOn('quiet', AUTO_SETTLE_AFTER_MS + 1000),
    sessionOn('pinned-quiet', AUTO_SETTLE_AFTER_MS + 1000),
  ]

  it('moves hand-settled and day-quiet threads to settledThreads and keeps a pinned quiet one', () => {
    const keyOf = (branch: string): string => `/repos/terminator#${branch}`
    const marks = {
      settled: { [keyOf('by-hand')]: 1 },
      pinned: { [keyOf('pinned-quiet')]: 1 },
      snoozed: {},
      restored: {},
    }
    const { threads, settledThreads } = shownThreads(input(facts), [], marks)
    expect(settledThreads.map((t) => t.key).sort()).toEqual([keyOf('by-hand'), keyOf('quiet')])
    expect(threads.map((t) => t.key).sort()).toEqual([keyOf('fresh'), keyOf('pinned-quiet')])
  })
})

describe('useWakeOnActivity', () => {
  const threadOf = (state: string) => [{ key: 'a', state }] as unknown as WorkThread[]

  it('wakes a settled thread when its state leaves running', () => {
    useWorkMarks.setState({ settled: { a: 1 } })
    const { rerender } = renderHook(({ t }) => useWakeOnActivity(t), {
      initialProps: { t: threadOf('running') },
    })
    expect(useWorkMarks.getState().settled).toEqual({ a: 1 })
    rerender({ t: threadOf('quiet') })
    expect(useWorkMarks.getState().settled).toEqual({})
  })

  it('wakes a settled thread when it starts asking', () => {
    useWorkMarks.setState({ settled: { a: 1 } })
    const { rerender } = renderHook(({ t }) => useWakeOnActivity(t), {
      initialProps: { t: threadOf('quiet') },
    })
    rerender({ t: threadOf('needs-you') })
    expect(useWorkMarks.getState().settled).toEqual({})
  })
})

describe('useWorkThreads — a quiet stored task', () => {
  const DAY_MS = AUTO_SETTLE_AFTER_MS
  const taskMadeDaysAgo = (id: string, days: number) => ({
    id,
    title: id,
    lanes: [],
    ticket: null,
    focus: false,
    doneAt: null,
    createdAt: new Date(Date.now() - days * DAY_MS).toISOString(),
    archivedAt: null,
  })

  it('archives a task with no sessions after 40 quiet days, and leaves a 5-day-old one', async () => {
    const archive = vi.fn(async ({ id }: { id: string }) => ({
      data: { ...taskMadeDaysAgo(id, 40), archivedAt: new Date().toISOString() },
    }))
    vi.stubGlobal('electronAPI', { tasks: { archive } })
    useTaskStore.setState({
      tasks: [taskMadeDaysAgo('old-task', 40), taskMadeDaysAgo('new-task', 5)],
    })
    renderHook(() => useWorkThreads())
    await waitFor(() => expect(archive).toHaveBeenCalledWith({ id: 'old-task', archived: true }))
    expect(archive).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })
})
