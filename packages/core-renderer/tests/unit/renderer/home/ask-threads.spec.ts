import { describe, it, expect } from 'vitest'
import { askingLaneOf, threadOfAsk } from '../../../../src/home/ask-threads'
import type { DeskAsk } from '../../../../src/home/core-asks'
import type { WorkThread } from '../../../../src/home/work-threads'
import type { TaskState } from '../../../../src/home/task-state'
import { fact } from '../sidebar/fixtures/facts'

interface LaneFixture {
  branch: string
  state?: TaskState
  sessionIds?: string[]
}

interface ThreadFixture {
  ticketKey?: string
  lanes?: LaneFixture[]
  sessions?: string[]
  facetWorkKeys?: object[]
}

function threadOf(key: string, fixture: ThreadFixture = {}): WorkThread {
  const lanes = (fixture.lanes ?? [{ branch: key }]).map((lane) => ({
    repoRoot: '/repos/api',
    repoName: 'api',
    repoColor: null,
    state: 'running',
    sessionIds: [],
    ...lane,
  }))
  return {
    key,
    ticketKey: fixture.ticketKey,
    lanes,
    sessions: (fixture.sessions ?? []).map((sessionId) => fact({ sessionId })),
    facets: (fixture.facetWorkKeys ?? []).map((workKey) => ({ workKey })),
  } as unknown as WorkThread
}

function askOf(patch: Partial<DeskAsk>): DeskAsk {
  return { id: 'a1', workKey: null, ...patch } as unknown as DeskAsk
}

describe('threadOfAsk', () => {
  it('finds the work item holding the ask session', () => {
    const threads = [threadOf('t1', { sessions: ['s1'] }), threadOf('t2', { sessions: ['s2'] })]
    expect(threadOfAsk(askOf({ sessionId: 's2' }), threads)).toBe(threads[1])
  })

  it('prefers the session over the work key', () => {
    const threads = [
      threadOf('t1', { ticketKey: 'linear:TAV-1' }),
      threadOf('t2', { sessions: ['s2'] }),
    ]
    const ask = askOf({ sessionId: 's2', workKey: { tracker: 'linear', key: 'TAV-1' } })
    expect(threadOfAsk(ask, threads)).toBe(threads[1])
  })

  it('finds the work item by one of its lanes', () => {
    const match = threadOf('task:3', { lanes: [{ branch: 'a' }, { branch: 'b' }] })
    const ask = askOf({ workKey: { repoRoot: '/repos/api', branch: 'b' } })
    expect(threadOfAsk(ask, [threadOf('other'), match])).toBe(match)
  })

  it('returns undefined when nothing matches', () => {
    const ask = askOf({ sessionId: 'nobody', workKey: { tracker: 'linear', key: 'TAV-9' } })
    expect(threadOfAsk(ask, [threadOf('t1', { sessions: ['s1'] })])).toBeUndefined()
  })
})

describe('threadOfAsk: by work key', () => {
  it.each([
    ['the thread key', threadOf('linear:TAV-2')],
    ['the ticket key', threadOf('task:1', { ticketKey: 'linear:TAV-2' })],
    [
      'a facet work key',
      threadOf('task:2', { facetWorkKeys: [{ tracker: 'linear', key: 'TAV-2' }] }),
    ],
  ])('finds the work item by %s', (_name, match) => {
    const threads = [threadOf('other'), match]
    const ask = askOf({ workKey: { tracker: 'linear', key: 'TAV-2' } })
    expect(threadOfAsk(ask, threads)).toBe(match)
  })
})

describe('askingLaneOf', () => {
  it('takes the second of three lanes when it is the one that asks', () => {
    const thread = threadOf('task:1', {
      lanes: [{ branch: 'a' }, { branch: 'b', state: 'needs-you' }, { branch: 'c' }],
    })
    expect(askingLaneOf(thread)).toBe(thread.lanes[1])
  })

  it('takes the lane of the lead session when no lane needs you', () => {
    const thread = threadOf('task:1', {
      lanes: [
        { branch: 'a', sessionIds: ['old'] },
        { branch: 'b', sessionIds: ['new'] },
      ],
    })
    thread.sessions = [
      fact({ sessionId: 'old', lastActivityAt: 1 }),
      fact({ sessionId: 'new', lastActivityAt: 2 }),
    ]
    expect(askingLaneOf(thread)).toBe(thread.lanes[1])
  })

  it('takes the first lane when no lane asks and no session is open', () => {
    const thread = threadOf('task:1', { lanes: [{ branch: 'a' }, { branch: 'b' }] })
    expect(askingLaneOf(thread)).toBe(thread.lanes[0])
  })

  it('returns undefined for a work item with no lane', () => {
    expect(askingLaneOf(threadOf('task:1', { lanes: [] }))).toBeUndefined()
  })
})

describe("askingLaneOf — the ask's own lane", () => {
  it("takes the lane of the ask's own session when two lanes ask", () => {
    const thread = threadOf('task:1', {
      lanes: [
        { branch: 'a', state: 'needs-you', sessionIds: ['s1'] },
        { branch: 'b', state: 'needs-you', sessionIds: ['s2'] },
      ],
      sessions: ['s1', 's2'],
    })
    expect(askingLaneOf(thread, askOf({ sessionId: 's2' }))).toBe(thread.lanes[1])
  })

  it("takes the lane of the ask's branch when the ask has no session", () => {
    const thread = threadOf('task:1', {
      lanes: [{ branch: 'a', state: 'needs-you' }, { branch: 'b' }],
    })
    const ask = askOf({ workKey: { repoRoot: '/repos/api', branch: 'b' } })
    expect(askingLaneOf(thread, ask)).toBe(thread.lanes[1])
  })
})
