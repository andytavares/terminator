// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'

const DAY = 24 * 60 * 60 * 1000
const KEY = 'terminator.home.dismissals'

async function freshStore() {
  vi.resetModules()
  return (await import('../../../../src/home/dismissals')).useDismissalsStore
}

beforeEach(() => {
  localStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('dismissals store', () => {
  it('persists a settled ask, with its signature, across a reload', async () => {
    const store = await freshStore()
    store.getState().settle('core:answer:s1:1', 'sig')
    const reloaded = await freshStore()
    expect(reloaded.getState().entries['core:answer:s1:1']).toMatchObject({
      kind: 'done',
      signature: 'sig',
    })
  })

  it('keeps a snooze with the signature it was made against', async () => {
    const store = await freshStore()
    store.getState().snooze('a', 5000, 'sig')
    expect(store.getState().entries.a).toMatchObject({
      kind: 'snoozed',
      until: 5000,
      signature: 'sig',
    })
  })
})

describe('dismissals store: storage', () => {
  it('forgets entries after seven days', async () => {
    const old = Date.now() - 8 * DAY
    localStorage.setItem(KEY, JSON.stringify({ stale: { kind: 'done', at: old } }))
    const store = await freshStore()
    expect(store.getState().entries).toEqual({})
  })
})

describe('dismissals store: settled asks', () => {
  it('keeps a signed settled ask older than seven days across a reload', async () => {
    const old = Date.now() - 30 * DAY
    localStorage.setItem(KEY, JSON.stringify({ kept: { kind: 'done', at: old, signature: 's' } }))
    const store = await freshStore()
    expect(store.getState().entries.kept).toMatchObject({ kind: 'done', signature: 's' })
  })

  it('keeps only the 500 newest entries when a new one is remembered', async () => {
    const now = Date.now()
    const stored = Object.fromEntries(
      Array.from({ length: 600 }, (_, i) => [
        `ask-${i}`,
        { kind: 'done', at: now - 1000 - i, signature: 's' },
      ])
    )
    localStorage.setItem(KEY, JSON.stringify(stored))
    const store = await freshStore()
    store.getState().settle('fresh', 's')
    const ids = Object.keys(store.getState().entries)
    expect(ids).toHaveLength(500)
    expect(ids).toContain('fresh')
    expect(ids).toContain('ask-0')
    expect(ids).not.toContain('ask-599')
  })
})

describe('dismissals store: failing storage', () => {
  it('does not crash when storage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    const store = await freshStore()
    expect(() => store.getState().settle('a', 'sig')).not.toThrow()
    expect(store.getState().entries.a).toMatchObject({ kind: 'done' })
  })

  it('starts empty when the stored value is corrupt', async () => {
    localStorage.setItem(KEY, '{not json')
    const store = await freshStore()
    expect(store.getState().entries).toEqual({})
  })
})
