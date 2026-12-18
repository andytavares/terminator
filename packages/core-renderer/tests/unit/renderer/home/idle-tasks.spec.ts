// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import {
  AUTO_ARCHIVE_AFTER_MS,
  IDLE_TASKS_KEY,
  dueForArchive,
  useIdleTasks,
} from '../../../../src/home/idle-tasks'

const DAY_MS = 24 * 60 * 60 * 1000
const NOW = 100 * DAY_MS
const stored = (): unknown => JSON.parse(localStorage.getItem(IDLE_TASKS_KEY) ?? 'null')

beforeEach(() => {
  localStorage.clear()
  useIdleTasks.setState({ since: {} })
})

describe('useIdleTasks', () => {
  it('starts the clock for a newly idle task and keeps it in storage', () => {
    useIdleTasks.getState().track(['t1'], NOW)
    expect(useIdleTasks.getState().since).toEqual({ t1: NOW })
    expect(stored()).toEqual({ t1: NOW })
  })

  it('keeps the first time a task was seen idle, however often it is seen again', () => {
    useIdleTasks.getState().track(['t1'], NOW)
    useIdleTasks.getState().track(['t1', 't2'], NOW + DAY_MS)
    expect(useIdleTasks.getState().since).toEqual({ t1: NOW, t2: NOW + DAY_MS })
  })

  it('stops the clock for a task that is no longer idle, so it starts again from zero', () => {
    useIdleTasks.getState().track(['t1'], NOW)
    useIdleTasks.getState().track([], NOW + DAY_MS)
    useIdleTasks.getState().track(['t1'], NOW + 2 * DAY_MS)
    expect(useIdleTasks.getState().since).toEqual({ t1: NOW + 2 * DAY_MS })
  })
})

describe('dueForArchive', () => {
  it('names the tasks idle for 30 days or more', () => {
    const since = { old: NOW - AUTO_ARCHIVE_AFTER_MS, young: NOW - AUTO_ARCHIVE_AFTER_MS + 1 }
    expect(AUTO_ARCHIVE_AFTER_MS).toBe(30 * DAY_MS)
    expect(dueForArchive(since, NOW)).toEqual(['old'])
  })
})
