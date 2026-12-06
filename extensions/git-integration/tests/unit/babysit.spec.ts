import { describe, it, expect } from 'vitest'
import {
  babysitMessage,
  babysitStatus,
  babysitVerdict,
  type BabysitFacts,
  type BabysitState,
} from '../../src/home/babysit'

const STARTED = '2026-12-06T10:00:00Z'
const passed = { name: 'unit', state: 'passed' as const }
const running = { name: 'E2E', state: 'running' as const }
const failed = { name: 'E2E', state: 'failed' as const }
const thread = { path: 'src/login.ts', line: 42, author: 'reviewer', body: 'Handle the redirect.' }

function factsOf(overrides: Partial<BabysitFacts> = {}): BabysitFacts {
  return {
    repo: 'acme/widgets',
    number: 275,
    state: 'open',
    isDraft: false,
    mergeStateStatus: 'clean',
    changesRequested: false,
    checks: [passed],
    threads: [],
    comments: [],
    ...overrides,
  }
}

const fresh: BabysitState = { startedAt: STARTED, rounds: 0 }
const judge = (facts: BabysitFacts | null, state = fresh) =>
  babysitVerdict({ facts, me: 'andrew', state })

describe('babysitVerdict: nothing to babysit', () => {
  it('says no-pr when the branch has no pull request', () => {
    expect(judge(null)).toEqual({ kind: 'no-pr' })
  })

  it.each(['merged', 'closed'] as const)('says ended when the pull request is %s', (state) => {
    expect(judge(factsOf({ state }))).toEqual({ kind: 'ended' })
  })
})

describe('babysitVerdict: waiting and ready', () => {
  it('waits while a check runs and none failed, counting the running ones', () => {
    expect(judge(factsOf({ checks: [passed, running, { ...running, name: 'lint' }] }))).toEqual({
      kind: 'waiting',
      pending: 2,
    })
  })

  it('is ready when every check passed and nothing is left', () => {
    expect(judge(factsOf())).toEqual({ kind: 'ready' })
  })
})

describe('babysitVerdict: act', () => {
  it('lists a failed check even while another still runs', () => {
    expect(judge(factsOf({ checks: [failed, { ...running, name: 'lint' }] }))).toEqual({
      kind: 'act',
      items: [{ kind: 'check-failed', check: failed }],
    })
  })

  it('lists every item in one verdict', () => {
    const facts = factsOf({
      checks: [failed],
      threads: [thread],
      changesRequested: true,
      mergeStateStatus: 'dirty',
      isDraft: true,
    })
    expect(judge(facts)).toEqual({
      kind: 'act',
      items: [
        { kind: 'check-failed', check: failed },
        { kind: 'thread', thread },
        { kind: 'changes-requested' },
        { kind: 'conflict' },
        { kind: 'draft' },
      ],
    })
  })
})

describe('babysitVerdict: act on the merge state', () => {
  it('lists a branch behind its base', () => {
    expect(judge(factsOf({ mergeStateStatus: 'behind' }))).toEqual({
      kind: 'act',
      items: [{ kind: 'behind' }],
    })
  })
})

describe('babysitVerdict: comments', () => {
  const at = (minute: number) => `2026-12-06T10:${String(minute).padStart(2, '0')}:00Z`
  const said = (author: string, minute: number) => ({
    author,
    body: `${author} ${minute}`,
    createdAt: at(minute),
  })

  it('lists a comment by someone else made after babysit started and not answered', () => {
    const theirs = said('reviewer', 5)
    expect(judge(factsOf({ comments: [said('reviewer', 0), theirs] }))).toEqual({
      kind: 'act',
      items: [{ kind: 'comment', comment: theirs }],
    })
  })

  it('leaves out a comment I answered after it', () => {
    expect(judge(factsOf({ comments: [said('reviewer', 5), said('andrew', 6)] }))).toEqual({
      kind: 'ready',
    })
  })
})

describe('babysitVerdict: the round limit', () => {
  it('stops instead of acting after 30 rounds', () => {
    expect(judge(factsOf({ checks: [failed] }), { startedAt: STARTED, rounds: 30 })).toEqual({
      kind: 'stopped',
    })
  })

  it('still acts on round 30', () => {
    expect(judge(factsOf({ checks: [failed] }), { startedAt: STARTED, rounds: 29 }).kind).toBe(
      'act'
    )
  })
})

describe('babysitStatus', () => {
  it.each([
    [{ kind: 'no-pr' as const }, 'No pull request for this branch'],
    [{ kind: 'ended' as const }, null],
    [{ kind: 'waiting' as const, pending: 3 }, 'Waiting on 3 checks'],
    [
      { kind: 'act' as const, items: [{ kind: 'draft' as const }, { kind: 'conflict' as const }] },
      'Working on 2 items',
    ],
    [{ kind: 'stopped' as const }, 'Stopped after 30 rounds — needs you'],
    [{ kind: 'ready' as const }, 'Ready to merge'],
  ])('shows the line for %o', (verdict, status) => {
    expect(babysitStatus(verdict)).toBe(status)
  })
})

const message = babysitMessage({
  number: 275,
  round: 4,
  items: [
    { kind: 'check-failed', check: failed },
    { kind: 'thread', thread },
    {
      kind: 'comment',
      comment: { author: 'reviewer', body: 'Why a redirect?', createdAt: STARTED },
    },
    { kind: 'changes-requested' },
    { kind: 'behind' },
    { kind: 'draft' },
  ],
  logs: { E2E: 'line 1\nAssertionError: expected 1 to be 2' },
})

describe('babysitMessage', () => {
  it('starts with the Terminator header and the round', () => {
    expect(message.split('\n')[0]).toBe('Sent by Terminator · pull request #275 · babysit round 4')
  })
})

describe('babysitMessage: items', () => {
  it('names each item with its detail', () => {
    expect(message).toContain(
      'The check "E2E" failed. End of its log:\nline 1\nAssertionError: expected 1 to be 2'
    )
    expect(message).toContain('src/login.ts:42')
    expect(message).toContain('reviewer wrote:\nHandle the redirect.')
    expect(message).toContain('reviewer wrote:\nWhy a redirect?')
    expect(message).toContain('requested changes')
    expect(message).toContain('behind its base')
    expect(message).toContain('draft')
  })

  it('ends with the babysit rule', () => {
    expect(
      message.endsWith(
        'Babysit mode: fix the cause of each item, push, reply to or resolve each review thread you addressed, and keep going until the pull request is green. Never merge the pull request, and never rerun a check to hide a flaky failure.'
      )
    ).toBe(true)
  })
})
