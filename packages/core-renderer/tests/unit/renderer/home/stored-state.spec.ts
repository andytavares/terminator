// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { PARKED_THREADS_KEY } from '../../../../src/components/home/parked-threads'

const DAY = 24 * 60 * 60 * 1000

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
})

async function loadParkedThreads() {
  return (await import('../../../../src/components/home/parked-threads')).useParkedThreads
}

describe('parked threads', () => {
  it('still reads the keys-only list the first version stored', async () => {
    localStorage.setItem(PARKED_THREADS_KEY, '["linear:TAV-20"]')
    expect((await loadParkedThreads()).getState().keys).toEqual(['linear:TAV-20'])
  })

  it('forgets a key parked over 30 days ago whose thread is gone, and keeps the rest', async () => {
    const now = Date.now()
    localStorage.setItem(
      PARKED_THREADS_KEY,
      JSON.stringify({ old: now - 31 * DAY, oldButLive: now - 31 * DAY, recent: now - 2 * DAY })
    )
    const store = await loadParkedThreads()
    store.getState().forgetGone(new Set(['oldButLive']), now)
    expect(store.getState().keys).toEqual(['oldButLive', 'recent'])
    expect(JSON.parse(localStorage.getItem(PARKED_THREADS_KEY) as string)).toEqual({
      oldButLive: now - 31 * DAY,
      recent: now - 2 * DAY,
    })
  })
})
